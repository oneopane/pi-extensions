import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import type { MeshEvent, MeshState } from "./types";
import { DEFAULT_STORE_DIR, redactJson, sha256Text } from "./core/storage/storeCore";
import { createMeshEvent } from "./core/storage/eventLog";
import type { PamStoreBackend } from "./core/storage/backend";
import { emptyMeshState, JsonMeshStoreBackend } from "./core/storage/jsonBackend";
import { SqliteMeshStoreBackend } from "./core/storage/sqliteBackend";
export { DEFAULT_STORE_DIR, SCHEMA_VERSION, id, inferMimeType, now, parseStoredState, redactJson, sha256File, sha256Text } from "./core/storage/storeCore";
export type { CompletionRef, CompletionRefOptions, MeshEventFilter, PamStoreBackend, StatusSnapshot, PamStoreBackendCapabilities, PamStoreBackendHealth } from "./core/storage/backend";
export { JsonMeshStoreBackend, emptyMeshState } from "./core/storage/jsonBackend";
export { SqliteMeshStoreBackend, DEFAULT_SQLITE_PATH } from "./core/storage/sqliteBackend";

function configuredSqlitePath(root: string, cwd: string): string {
  const configured = process.env.PAM_SQLITE_PATH;
  if (configured) return configured.startsWith("~") ? join(homedir(), configured.slice(1)) : isAbsolute(configured) ? configured : join(cwd, configured);
  const dir = isAbsolute(root) ? root : join(cwd, root);
  return join(dir, "pam.sqlite");
}

function defaultBackend(root: string, cwd: string): PamStoreBackend {
  const mode = process.env.PAM_STORE_BACKEND;
  
  // Explicit json mode
  if (mode === "json") return new JsonMeshStoreBackend(root, cwd);
  
  // Explicit sqlite mode
  if (mode === "sqlite") return new SqliteMeshStoreBackend(root, cwd);

  if (mode && mode !== "auto") {
    console.warn(`[PAM] Unknown PAM_STORE_BACKEND=${mode}; using auto detection`);
  }
  
  // Auto/default mode: smart detection
  const dir = isAbsolute(root) ? root : join(cwd, root);
  const statePath = join(dir, "state.json");
  const sqlitePath = configuredSqlitePath(root, cwd);
  
  // For EXISTING stores (state.json present): auto-detect
  // Prefer SQLite if it exists (including an explicit PAM_SQLITE_PATH), otherwise use JSON
  if (existsSync(statePath)) {
    if (existsSync(sqlitePath)) return new SqliteMeshStoreBackend(root, cwd);
    return new JsonMeshStoreBackend(root, cwd);
  }
  
  // For NEW stores (no state.json): default to SQLite
  // Users can override with PAM_STORE_BACKEND=json if needed
  return new SqliteMeshStoreBackend(root, cwd);
}

export class MeshStore {
  private backend: PamStoreBackend;

  constructor(public root: string = DEFAULT_STORE_DIR, public cwd: string = process.cwd(), backend?: PamStoreBackend) {
    this.backend = backend ?? defaultBackend(root, cwd);
  }

  get dir(): string { return isAbsolute(this.root) ? this.root : join(this.cwd, this.root); }
  get eventsPath(): string { return join(this.dir, "events.jsonl"); }
  get statePath(): string { return join(this.dir, "state.json"); }
  get attachmentsDir(): string { return join(this.dir, "attachments"); }
  get promptSnapshotsDir(): string { return join(this.dir, "prompt-snapshots"); }
  get agentsDir(): string { return join(this.dir, "agents"); }
  get agentRevisionsDir(): string { return join(this.dir, "agent-revisions"); }
  get runsDir(): string { return join(this.dir, "runs"); }
  get messagesDir(): string { return join(this.dir, "messages"); }
  get invocationsDir(): string { return join(this.dir, "invocations"); }
  get invocationManifestsDir(): string { return join(this.invocationsDir, "manifests"); }
  agentDir(agentId: string): string { return join(this.agentsDir, agentId); }
  async init(): Promise<void> { await this.backend.init(); }
  emptyState(): MeshState { return emptyMeshState(); }
  async load(): Promise<MeshState> { return this.backend.loadState(); }
  async save(state: MeshState): Promise<void> { return this.backend.saveState(state); }
  async update<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T> { return this.backend.updateState(label, fn); }
  async appendEvent(event: MeshEvent): Promise<void> { return this.backend.appendMeshEvent(event); }
  async record(eventType: string, outputs: unknown[], extra: Partial<MeshEvent> = {}): Promise<MeshEvent> { const redactedFields: string[] = []; const safeOutputs = redactJson(outputs, redactedFields) as MeshEvent["outputs"]; const safeInputs = redactJson(extra.inputs ?? [], redactedFields) as MeshEvent["inputs"]; const ev = createMeshEvent(this.cwd, eventType, { ...extra, inputs: safeInputs, outputs: safeOutputs, redaction: { policyId: "PAM-REDACTION-0", applied: redactedFields.length > 0, redactedFields } }); await this.appendEvent(ev); return ev; }
  async writePromptSnapshot(kind: "agent-system" | "task", ownerId: string, value: string): Promise<{ path: string; sha256: string }> { await mkdir(this.promptSnapshotsDir, { recursive: true }); const sha256 = sha256Text(value); const path = join(this.promptSnapshotsDir, `${kind}-${ownerId}-${sha256.slice(0, 16)}.txt`); await writeFile(path, value, { mode: 0o600 }); return { path, sha256 }; }
  readPromptSnapshot(ref: unknown): string | undefined { return this.backend instanceof JsonMeshStoreBackend ? this.backend.readPromptSnapshot(ref) : undefined; }
  async replay(): Promise<MeshState> { return this.backend instanceof JsonMeshStoreBackend ? this.backend.replay() : this.backend.loadState(); }
  readEvents(filter?: Parameters<PamStoreBackend["readMeshEvents"]>[0]): Promise<MeshEvent[]> { return this.backend.readMeshEvents(filter); }
  getStatusSnapshot(): ReturnType<PamStoreBackend["getStatusSnapshot"]> { return this.backend.getStatusSnapshot(); }
  listAttentionItems(options?: Parameters<PamStoreBackend["listAttentionItems"]>[0]): ReturnType<PamStoreBackend["listAttentionItems"]> { return this.backend.listAttentionItems(options); }
  listCompletionRefs(options?: Parameters<PamStoreBackend["listCompletionRefs"]>[0]): ReturnType<PamStoreBackend["listCompletionRefs"]> { return this.backend.listCompletionRefs(options); }
  getBackendKind(): "json" | "sqlite" { return this.backend.kind; }
  getBackendCapabilities(): import("./core/storage/backend").PamStoreBackendCapabilities | undefined { return this.backend.capabilities; }
  getHealth(): ReturnType<Exclude<PamStoreBackend["getHealth"], undefined>> { return this.backend.getHealth?.() ?? Promise.resolve({ backend: this.backend.kind, initialized: false, error: "getHealth not implemented" }); }
}
