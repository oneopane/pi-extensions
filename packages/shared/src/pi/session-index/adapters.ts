import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createPiSessionIndexStore } from "./store";
import { scanPiSessionRoots } from "./scan";
import type { IndexedPiSessionMetadata, PiSessionIndexRecord, PiSessionIndexStoreOptions, PiSessionRootSpec, PiSessionScanOptions } from "./types";

export interface SessionManagerLike {
  getSessionFile?: () => string | undefined;
  getSessionId?: () => string | undefined;
  getSessionDir?: () => string | undefined;
  getCwd?: () => string | undefined;
}

export interface RegisterJsonModeSessionInput {
  stdout?: string;
  sessionId?: string;
  sessionDir?: string;
  roots?: PiSessionRootSpec[];
  metadata?: IndexedPiSessionMetadata;
  index?: PiSessionIndexStoreOptions;
  scan?: Omit<PiSessionScanOptions, "roots">;
}

function valueFromMethodOrProp(source: unknown, method: keyof SessionManagerLike, prop: string): string | undefined {
  const object = source && typeof source === "object" ? source as Record<string, unknown> : {};
  const maybeMethod = object[method];
  if (typeof maybeMethod === "function") return maybeMethod.call(source) as string | undefined;
  const value = object[prop];
  return typeof value === "string" ? value : undefined;
}

function sessionFileFrom(source: unknown): string | undefined {
  return valueFromMethodOrProp(source, "getSessionFile", "sessionFile");
}

function derivedLabels(source: unknown): Record<string, string> {
  const labels: Record<string, string> = {};
  const sessionId = valueFromMethodOrProp(source, "getSessionId", "sessionId");
  const sessionDir = valueFromMethodOrProp(source, "getSessionDir", "sessionDir");
  const cwd = valueFromMethodOrProp(source, "getCwd", "cwd");
  if (sessionId) labels.sdkSessionId = sessionId;
  if (sessionDir) labels.sessionDir = sessionDir;
  if (cwd) labels.cwd = cwd;
  return labels;
}

export async function registerSessionManager(
  sessionManager: unknown,
  metadata: IndexedPiSessionMetadata = {},
  options?: PiSessionIndexStoreOptions,
): Promise<PiSessionIndexRecord | undefined> {
  const sessionFile = sessionFileFrom(sessionManager);
  if (!sessionFile) return undefined;
  return createPiSessionIndexStore(options).register({
    sessionFile,
    sessionId: valueFromMethodOrProp(sessionManager, "getSessionId", "sessionId"),
    cwd: valueFromMethodOrProp(sessionManager, "getCwd", "cwd"),
    ...metadata,
    labels: { ...derivedLabels(sessionManager), ...(metadata.labels ?? {}) },
  });
}

type PiSdkSessionManager = ReturnType<typeof SessionManager.create>;

export function createIndexedPiSessionManager(input: {
  cwd: string;
  sessionDir?: string;
  metadata?: IndexedPiSessionMetadata;
  index?: PiSessionIndexStoreOptions;
}): PiSdkSessionManager {
  const manager = SessionManager.create(input.cwd, input.sessionDir);
  void registerSessionManager(manager, input.metadata, input.index).catch(() => undefined);
  return manager;
}

export async function createAndRegisterIndexedPiSessionManager(input: {
  cwd: string;
  sessionDir?: string;
  metadata?: IndexedPiSessionMetadata;
  index?: PiSessionIndexStoreOptions;
}): Promise<{ sessionManager: PiSdkSessionManager; record?: PiSessionIndexRecord }> {
  const sessionManager = SessionManager.create(input.cwd, input.sessionDir);
  const record = await registerSessionManager(sessionManager, input.metadata, input.index);
  return { sessionManager, record };
}

export async function openAndRegisterIndexedPiSessionManager(input: {
  sessionFile: string;
  sessionDir?: string;
  cwdOverride?: string;
  metadata?: IndexedPiSessionMetadata;
  index?: PiSessionIndexStoreOptions;
}): Promise<{ sessionManager: PiSdkSessionManager; record?: PiSessionIndexRecord }> {
  const sessionManager = SessionManager.open(input.sessionFile, input.sessionDir, input.cwdOverride);
  const record = await registerSessionManager(sessionManager, input.metadata, input.index);
  return { sessionManager, record };
}

export function extractPiJsonSessionHeader(stdout: string): { sessionId?: string; cwd?: string; timestamp?: string; parentSession?: string } | undefined {
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const event = JSON.parse(trimmed) as Record<string, unknown>;
      if (event.type === "session") {
        return {
          sessionId: typeof event.id === "string" ? event.id : undefined,
          cwd: typeof event.cwd === "string" ? event.cwd : undefined,
          timestamp: typeof event.timestamp === "string" ? event.timestamp : undefined,
          parentSession: typeof event.parentSession === "string" ? event.parentSession : undefined,
        };
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

export async function findPiSessionBySessionId(input: {
  sessionId: string;
  roots?: PiSessionRootSpec[];
  sessionDir?: string;
  scan?: Omit<PiSessionScanOptions, "roots">;
}): Promise<PiSessionIndexRecord | undefined> {
  const roots = input.roots ?? (input.sessionDir ? [{ root: input.sessionDir, label: "session-dir", allowMissing: false }] : undefined);
  const scan = await scanPiSessionRoots({
    includeDefaultPiRoot: roots ? false : undefined,
    includeProjectRoots: roots ? false : undefined,
    maxFiles: 200,
    ...input.scan,
    roots,
  });
  return scan.records
    .filter(record => record.sessionId === input.sessionId)
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))[0];
}

export async function registerJsonModeSession(input: RegisterJsonModeSessionInput): Promise<PiSessionIndexRecord | undefined> {
  const sessionId = input.sessionId ?? (input.stdout ? extractPiJsonSessionHeader(input.stdout)?.sessionId : undefined);
  if (!sessionId) return undefined;
  const matched = await findPiSessionBySessionId({ sessionId, roots: input.roots, sessionDir: input.sessionDir, scan: input.scan });
  if (!matched) return undefined;
  return createPiSessionIndexStore(input.index).register({ sessionFile: matched.sessionFile, ...(input.metadata ?? {}) });
}

export function sessionFileFromRpcGetState(response: unknown): string | undefined {
  const value = response && typeof response === "object" && !Array.isArray(response) ? response as Record<string, unknown> : {};
  const data = value.data && typeof value.data === "object" && !Array.isArray(value.data) ? value.data as Record<string, unknown> : value;
  return typeof data.sessionFile === "string" ? data.sessionFile : undefined;
}

export async function registerRpcSessionState(
  responseOrState: unknown,
  metadata?: IndexedPiSessionMetadata,
  options?: PiSessionIndexStoreOptions,
): Promise<PiSessionIndexRecord | undefined> {
  const sessionFile = sessionFileFromRpcGetState(responseOrState);
  if (!sessionFile) return undefined;
  return createPiSessionIndexStore(options).register({ sessionFile, ...(metadata ?? {}) });
}

