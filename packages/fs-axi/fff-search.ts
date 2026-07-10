import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";

export type FffResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Structural native seam: tests do not load the FFF binary. */
export interface FffFinder {
  readonly isDestroyed: boolean;
  destroy(): void;
  waitForIndexReady(timeoutMs?: number): Promise<FffResult<boolean>>;
  grep(query: string, options: FffGrepOptions): FffResult<FffNativeGrepPage>;
}

export interface FffFinderFactory {
  create(options: { basePath: string; aiMode: true; enableFsRootScanning: false; enableHomeDirScanning: false; followSymlinks: false }): FffResult<FffFinder>;
}

export interface FffGrepOptions {
  mode: "plain" | "regex";
  smartCase: boolean;
  beforeContext: number;
  afterContext: number;
  pageSize: number;
  cursor?: unknown | null;
}

export interface FffNativeGrepMatch {
  relativePath: string;
  lineNumber: number;
  lineContent: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface FffNativeGrepPage {
  items: FffNativeGrepMatch[];
  nextCursor: unknown | null;
}

export interface FffManagedSearchRequest {
  root: string;
  fingerprint: string;
  query: string;
  options: Omit<FffGrepOptions, "cursor">;
  cursor?: string;
}

export interface FffManagedPage {
  items: FffNativeGrepMatch[];
  hasMore: boolean;
  nextCursor?: string;
}

export class FffSearchError extends Error {
  constructor(readonly code: "aborted" | "initialization-failed" | "readiness-timeout" | "invalid-cursor" | "stale-cursor" | "native-search-failed", message: string) {
    super(message);
  }
}

type StoredCursor = {
  root: string;
  fingerprint: string;
  pending: FffNativeGrepMatch[];
  nativeCursor: unknown | null;
  createdAt: number;
};

export interface FffSearchManagerOptions {
  readinessTimeoutMs?: number;
  maxCursors?: number;
  now?: () => number;
  token?: () => string;
}

function canonicalRoot(root: string): string {
  try {
    return realpathSync(root);
  } catch {
    return resolve(root);
  }
}

function aborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new FffSearchError("aborted", "FFF content search was cancelled before it started.");
}

/**
 * One session-scoped FFF finder plus bounded, root/query-bound continuation
 * state. It intentionally owns no Pi lifecycle hooks; the extension wires
 * warm() and destroy() to session events.
 */
export class FffSearchManager {
  private finder?: FffFinder;
  private root?: string;
  private initializing?: { root: string; promise: Promise<FffFinder> };
  private readonly cursors = new Map<string, StoredCursor>();
  private generation = 0;
  private readonly readinessTimeoutMs: number;
  private readonly maxCursors: number;
  private readonly now: () => number;
  private readonly token: () => string;

  constructor(private readonly factory: FffFinderFactory, options: FffSearchManagerOptions = {}) {
    this.readinessTimeoutMs = options.readinessTimeoutMs ?? 2_000;
    this.maxCursors = options.maxCursors ?? 200;
    this.now = options.now ?? Date.now;
    this.token = options.token ?? randomUUID;
  }

  /** Starts native creation without waiting for scanning/index readiness. */
  async warm(root: string): Promise<void> {
    try {
      const finder = await this.ensure(root);
      void finder.waitForIndexReady(this.readinessTimeoutMs).catch(() => undefined);
    } catch {
      // Warm-up is opportunistic. search() reports a categorized failure/fallback.
    }
  }

  async search(request: FffManagedSearchRequest, signal?: AbortSignal): Promise<FffManagedPage> {
    aborted(signal);
    const root = canonicalRoot(request.root);
    const limit = request.options.pageSize;
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("FFF pageSize must be a positive safe integer.");

    if (request.cursor) return this.continue(root, request, limit, signal);

    const finder = await this.ready(root, signal);
    aborted(signal);
    const native = finder.grep(request.query, { ...request.options, cursor: null });
    if (!native.ok) throw new FffSearchError("native-search-failed", native.error);
    return this.page(root, request.fingerprint, native.value.items, native.value.nextCursor, limit);
  }

  destroy(): void {
    this.generation++;
    this.cursors.clear();
    this.initializing = undefined;
    const finder = this.finder;
    this.finder = undefined;
    this.root = undefined;
    if (finder && !finder.isDestroyed) finder.destroy();
  }

  private async continue(root: string, request: FffManagedSearchRequest, limit: number, signal?: AbortSignal): Promise<FffManagedPage> {
    const stored = this.cursors.get(request.cursor!);
    if (!stored) throw new FffSearchError("invalid-cursor", "The FFF continuation cursor is unknown or has expired.");
    if (stored.root !== root || stored.fingerprint !== request.fingerprint) throw new FffSearchError("stale-cursor", "The FFF continuation cursor belongs to a different root or query.");
    aborted(signal);
    this.cursors.delete(request.cursor!);

    if (stored.pending.length > 0) return this.page(root, request.fingerprint, stored.pending, stored.nativeCursor, limit);
    if (!stored.nativeCursor) return { items: [], hasMore: false };

    const finder = await this.ready(root, signal);
    aborted(signal);
    const native = finder.grep(request.query, { ...request.options, cursor: stored.nativeCursor });
    if (!native.ok) throw new FffSearchError("native-search-failed", native.error);
    return this.page(root, request.fingerprint, native.value.items, native.value.nextCursor, limit);
  }

  private async ready(root: string, signal?: AbortSignal): Promise<FffFinder> {
    aborted(signal);
    const finder = await this.ensure(root);
    aborted(signal);
    const ready = await finder.waitForIndexReady(this.readinessTimeoutMs);
    aborted(signal);
    if (!ready.ok) throw new FffSearchError("initialization-failed", ready.error);
    if (!ready.value) throw new FffSearchError("readiness-timeout", `FFF index was not ready within ${this.readinessTimeoutMs}ms.`);
    return finder;
  }

  private async ensure(rootInput: string): Promise<FffFinder> {
    const root = canonicalRoot(rootInput);
    if (this.finder && !this.finder.isDestroyed && this.root === root) return this.finder;
    if (this.initializing?.root === root) return this.initializing.promise;
    if (this.initializing) {
      try { await this.initializing.promise; } catch {}
      return this.ensure(root);
    }

    this.destroy();
    const generation = this.generation;
    const promise = Promise.resolve().then(() => {
      const created = this.factory.create({ basePath: root, aiMode: true, enableFsRootScanning: false, enableHomeDirScanning: false, followSymlinks: false });
      if (!created.ok) throw new FffSearchError("initialization-failed", created.error);
      if (generation !== this.generation) {
        if (!created.value.isDestroyed) created.value.destroy();
        throw new FffSearchError("initialization-failed", "FFF initialization was invalidated by shutdown.");
      }
      this.finder = created.value;
      this.root = root;
      return created.value;
    }).finally(() => {
      if (this.initializing?.root === root) this.initializing = undefined;
    });
    this.initializing = { root, promise };
    return promise;
  }

  private page(root: string, fingerprint: string, items: FffNativeGrepMatch[], nativeCursor: unknown | null, limit: number): FffManagedPage {
    const pageItems = items.slice(0, limit);
    const pending = items.slice(limit);
    const hasMore = pending.length > 0 || nativeCursor !== null;
    if (!hasMore) return { items: pageItems, hasMore: false };
    const nextCursor = this.storeCursor({ root, fingerprint, pending, nativeCursor, createdAt: this.now() });
    return { items: pageItems, hasMore: true, nextCursor };
  }

  private storeCursor(cursor: StoredCursor): string {
    while (this.cursors.size >= this.maxCursors) this.cursors.delete(this.cursors.keys().next().value!);
    const token = `${createHash("sha256").update(cursor.root).digest("hex").slice(0, 8)}_${this.token()}`;
    this.cursors.set(token, cursor);
    return token;
  }
}
