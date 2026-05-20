import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { appendJsonl, createStoreEvent, readJsonl } from "../../storage/events";
import { buildPiSessionIndexAliases, queryPiSessionIndexState, resolvePiSessionIndexStateRef } from "./query";
import { resolvePiSessionIndexDir } from "./roots";
import { readPiSessionIndexRecord, scanPiSessionRoots } from "./scan";
import type { IndexedPiSessionMetadata, PiSessionAnnotateInput, PiSessionIndexEvent, PiSessionIndexRecord, PiSessionIndexState, PiSessionIndexStore, PiSessionIndexStoreOptions, PiSessionLink, PiSessionLinkInput, PiSessionQuery, PiSessionRebuildOptions, PiSessionRef, PiSessionRegisterInput } from "./types";

function nowIso(): string {
  return new Date().toISOString();
}

export function emptyPiSessionIndexState(): PiSessionIndexState {
  return {
    schemaVersion: 1,
    recordsByRealPath: {},
    aliases: buildPiSessionIndexAliases({}),
    updatedAt: nowIso(),
    warnings: [],
  };
}

export function repairPiSessionIndexState(value: Partial<PiSessionIndexState> | undefined): PiSessionIndexState {
  const recordsByRealPath: Record<string, PiSessionIndexRecord> = {};
  for (const record of Object.values(value?.recordsByRealPath ?? {})) {
    if (!record?.realSessionFile) continue;
    recordsByRealPath[record.realSessionFile] = {
      ...record,
      labels: cleanLabels(record.labels),
      links: dedupeLinks(record.links ?? []),
      warnings: Array.isArray(record.warnings) ? record.warnings.map(String) : [],
    };
  }
  return {
    schemaVersion: 1,
    recordsByRealPath,
    aliases: buildPiSessionIndexAliases(recordsByRealPath),
    updatedAt: typeof value?.updatedAt === "string" ? value.updatedAt : nowIso(),
    warnings: Array.isArray(value?.warnings) ? value.warnings.map(String) : [],
  };
}

function cleanLabels(labels: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!labels) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(labels)) {
    if (typeof key === "string" && key && typeof value === "string") out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

function linkKey(link: PiSessionLink): string {
  return `${link.relation}\u0000${link.target}\u0000${JSON.stringify(link.metadata ?? {})}`;
}

function dedupeLinks(links: PiSessionLink[]): PiSessionLink[] | undefined {
  const seen = new Set<string>();
  const out: PiSessionLink[] = [];
  for (const link of links) {
    if (!link?.relation || !link?.target) continue;
    const key = linkKey(link);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(link);
  }
  return out.length ? out : undefined;
}

function sidecar(record: PiSessionIndexRecord | undefined): IndexedPiSessionMetadata {
  return {
    namespace: record?.namespace,
    ownerKind: record?.ownerKind,
    ownerId: record?.ownerId,
    purpose: record?.purpose,
    labels: record?.labels,
    links: record?.links,
  };
}

function mergeMetadata(record: PiSessionIndexRecord, metadata: IndexedPiSessionMetadata | undefined, options: { replaceLabels?: boolean } = {}): PiSessionIndexRecord {
  const labels = cleanLabels(options.replaceLabels ? metadata?.labels : { ...(record.labels ?? {}), ...(metadata?.labels ?? {}) });
  const links = dedupeLinks([...(record.links ?? []), ...(metadata?.links ?? [])]);
  return {
    ...record,
    namespace: metadata?.namespace ?? record.namespace,
    ownerKind: metadata?.ownerKind ?? record.ownerKind,
    ownerId: metadata?.ownerId ?? record.ownerId,
    purpose: metadata?.purpose ?? record.purpose,
    labels,
    links,
  };
}

function mergeRecord(record: PiSessionIndexRecord, previous: PiSessionIndexRecord | undefined, metadata: IndexedPiSessionMetadata | undefined): PiSessionIndexRecord {
  return mergeMetadata(mergeMetadata(record, sidecar(previous)), metadata);
}

function findExistingRecord(state: PiSessionIndexState, record: PiSessionIndexRecord): PiSessionIndexRecord | undefined {
  return state.recordsByRealPath[record.realSessionFile]
    ?? Object.values(state.recordsByRealPath).find(existing => existing.sessionFile === record.sessionFile || (record.sessionId && existing.sessionId === record.sessionId));
}

function projectIndexEvent(state: PiSessionIndexState, event: PiSessionIndexEvent<any>): PiSessionIndexState {
  const payload = event.payload ?? {};
  if (event.type === "pi_session.reindexed" && payload.state) return repairPiSessionIndexState(payload.state);
  const record = payload.record as PiSessionIndexRecord | undefined;
  if (record?.realSessionFile) state.recordsByRealPath[record.realSessionFile] = record;
  state.updatedAt = event.timestamp ?? state.updatedAt;
  return repairPiSessionIndexState(state);
}

function replayIndexEvents(events: PiSessionIndexEvent[]): PiSessionIndexState {
  let state = emptyPiSessionIndexState();
  for (const event of events) state = projectIndexEvent(state, event);
  return repairPiSessionIndexState(state);
}

async function readIndexFile(path: string): Promise<PiSessionIndexState | undefined> {
  try {
    return repairPiSessionIndexState(JSON.parse(await readFile(path, "utf8")));
  } catch (error: any) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

async function atomicWriteJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, path);
}

export class JsonPiSessionIndexStore implements PiSessionIndexStore {
  readonly indexPath: string;
  readonly eventsPath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(public readonly indexDir = resolvePiSessionIndexDir()) {
    this.indexPath = join(indexDir, "index.json");
    this.eventsPath = join(indexDir, "events.jsonl");
  }

  async load(): Promise<PiSessionIndexState> {
    const persisted = await readIndexFile(this.indexPath);
    const events = await readJsonl<PiSessionIndexEvent>(this.eventsPath);
    if (events.length > 0) {
      const replayed = replayIndexEvents(events);
      if (persisted && Date.parse(persisted.updatedAt) > Date.parse(replayed.updatedAt)) return persisted;
      return replayed;
    }
    return persisted ?? emptyPiSessionIndexState();
  }

  async save(state: PiSessionIndexState): Promise<void> {
    await atomicWriteJson(this.indexPath, repairPiSessionIndexState({ ...state, updatedAt: state.updatedAt ?? nowIso() }));
  }

  async register(input: PiSessionRegisterInput): Promise<PiSessionIndexRecord> {
    return this.mutate(async state => {
      const parsed = await readPiSessionIndexRecord(input.sessionFile, { cwd: undefined });
      const parsedWithFallback = {
        ...parsed,
        sessionId: parsed.sessionId ?? input.sessionId,
        cwd: parsed.cwd ?? input.cwd,
        parentSession: parsed.parentSession ?? input.parentSession,
        createdAt: parsed.createdAt ?? input.createdAt,
      };
      const previous = findExistingRecord(state, parsedWithFallback);
      const record = mergeRecord(parsedWithFallback, previous, input);
      if (previous?.realSessionFile && previous.realSessionFile !== record.realSessionFile) delete state.recordsByRealPath[previous.realSessionFile];
      state.recordsByRealPath[record.realSessionFile] = record;
      state.updatedAt = nowIso();
      const eventType = record.status === "missing" ? "pi_session.missing" : "pi_session.registered";
      return { result: record, event: createStoreEvent(eventType, { input, record }) as PiSessionIndexEvent };
    });
  }

  async annotate(input: PiSessionAnnotateInput): Promise<PiSessionIndexRecord> {
    return this.mutate(async state => {
      const existing = resolvePiSessionIndexStateRef(state, input.ref);
      if (!existing) throw new Error(`Pi session not found for annotation ref: ${typeof input.ref === "string" ? input.ref : JSON.stringify(input.ref)}`);
      const record = mergeMetadata(existing, input, { replaceLabels: input.replaceLabels });
      state.recordsByRealPath[record.realSessionFile] = record;
      state.updatedAt = nowIso();
      return { result: record, event: createStoreEvent("pi_session.annotated", { input, record }) as PiSessionIndexEvent };
    });
  }

  async link(input: PiSessionLinkInput): Promise<PiSessionIndexRecord> {
    return this.mutate(async state => {
      const existing = resolvePiSessionIndexStateRef(state, input.ref);
      if (!existing) throw new Error(`Pi session not found for link ref: ${typeof input.ref === "string" ? input.ref : JSON.stringify(input.ref)}`);
      const record = mergeMetadata(existing, { links: [input.link] });
      state.recordsByRealPath[record.realSessionFile] = record;
      state.updatedAt = nowIso();
      return { result: record, event: createStoreEvent("pi_session.linked", { input, record }) as PiSessionIndexEvent };
    });
  }

  async query(query: PiSessionQuery): Promise<PiSessionIndexRecord[]> {
    return queryPiSessionIndexState(await this.load(), query);
  }

  async resolve(ref: PiSessionRef): Promise<PiSessionIndexRecord | undefined> {
    return resolvePiSessionIndexStateRef(await this.load(), ref);
  }

  async rebuild(options: PiSessionRebuildOptions = {}): Promise<PiSessionIndexState> {
    return this.mutate(async previousState => {
      const scan = await scanPiSessionRoots(options);
      const preserveAnnotations = options.preserveAnnotations !== false;
      const markMissing = options.markMissing !== false;
      const recordsByRealPath: Record<string, PiSessionIndexRecord> = {};

      for (const scanned of scan.records) {
        const previous = preserveAnnotations ? findExistingRecord(previousState, scanned) : undefined;
        const record = preserveAnnotations ? mergeRecord(scanned, previous, undefined) : scanned;
        recordsByRealPath[record.realSessionFile] = record;
      }

      for (const previous of Object.values(previousState.recordsByRealPath)) {
        if (recordsByRealPath[previous.realSessionFile]) continue;
        if (!markMissing) {
          recordsByRealPath[previous.realSessionFile] = previous;
          continue;
        }
        const refreshed = await readPiSessionIndexRecord(previous.sessionFile, { maxBytesPerFile: options.maxBytesPerFile });
        if (refreshed.status === "missing") {
          recordsByRealPath[previous.realSessionFile] = mergeRecord({ ...refreshed, warnings: [...refreshed.warnings, "Previously indexed session was not found during rebuild"] }, previous, undefined);
        } else {
          recordsByRealPath[previous.realSessionFile] = { ...previous, warnings: [...previous.warnings, "Record was preserved but not refreshed by rebuild scan roots"] };
        }
      }

      const state = repairPiSessionIndexState({
        schemaVersion: 1,
        recordsByRealPath,
        updatedAt: nowIso(),
        warnings: scan.warnings,
      });
      Object.assign(previousState, state);
      return { result: state, event: createStoreEvent("pi_session.reindexed", { state, scanned: scan.scanned, roots: scan.roots, warnings: scan.warnings }) as PiSessionIndexEvent };
    });
  }

  private async mutate<T>(fn: (state: PiSessionIndexState) => Promise<{ result: T; event?: PiSessionIndexEvent }> | { result: T; event?: PiSessionIndexEvent }): Promise<T> {
    return this.enqueue(async () => {
      const state = await this.load();
      const { result, event } = await fn(state);
      const repaired = repairPiSessionIndexState({ ...state, updatedAt: state.updatedAt ?? nowIso() });
      if (event) await appendJsonl(this.eventsPath, event);
      await this.save(repaired);
      return result;
    });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

export function createPiSessionIndexStore(options: PiSessionIndexStoreOptions = {}): PiSessionIndexStore {
  return new JsonPiSessionIndexStore(resolvePiSessionIndexDir(options));
}

const runtimeStores = new Map<string, PiSessionIndexStore>();

export function getPiSessionIndexStore(options: PiSessionIndexStoreOptions = {}): PiSessionIndexStore {
  const dir = resolvePiSessionIndexDir(options);
  let store = runtimeStores.get(dir);
  if (!store) {
    store = new JsonPiSessionIndexStore(dir);
    runtimeStores.set(dir, store);
  }
  return store;
}
