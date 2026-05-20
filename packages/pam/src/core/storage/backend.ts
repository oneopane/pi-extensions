import type { MeshEvent, MeshState, AttentionItem, MeshRun, MeshTask, AgentInvocation, BackgroundInvocation } from "../../types";

export interface MeshEventFilter {
  eventType?: string;
  limit?: number;
}

export interface StatusSnapshot {
  runs: Record<string, number>;
  tasks: Record<string, number>;
  invocations: Record<string, number>;
  backgroundInvocations: Record<string, number>;
  attentionOpen: number;
  updatedAt: string;
}

export interface CompletionRefOptions {
  limit?: number;
}

export interface CompletionRef {
  id: string;
  type: string;
  label: string;
}

export interface PamStoreBackendCapabilities {
  transactional: boolean;
  projectionTables: boolean;
  staleLockRecovery: boolean;
}

export interface PamStoreBackendHealth {
  backend: "json" | "sqlite";
  initialized: boolean;
  schemaVersion?: string;
  lockPath?: string;
  statePath?: string;
  sqlitePath?: string;
  walEnabled?: boolean;
  busyTimeoutMs?: number;
  runtimeCounts?: Record<string, number>;
  error?: string;
}

export interface PamStoreBackend {
  readonly kind: "json" | "sqlite";
  readonly capabilities?: PamStoreBackendCapabilities;
  init(): Promise<void>;
  loadState(): Promise<MeshState>;
  saveState(state: MeshState): Promise<void>;
  updateState<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T>;
  appendMeshEvent(event: MeshEvent): Promise<void>;
  readMeshEvents(filter?: MeshEventFilter): Promise<MeshEvent[]>;
  getStatusSnapshot(): Promise<StatusSnapshot>;
  listAttentionItems(options?: { includeResolved?: boolean; limit?: number }): Promise<AttentionItem[]>;
  listCompletionRefs(options?: CompletionRefOptions): Promise<CompletionRef[]>;
  getHealth?(): Promise<PamStoreBackendHealth>;
  /**
   * Row-oriented upsert methods: optional, for efficient single-entity updates.
   * If not implemented, backends fall back to full state.updateState().
   */
  upsertRun?(run: MeshRun): Promise<void>;
  upsertTask?(task: MeshTask): Promise<void>;
  upsertInvocation?(invocation: AgentInvocation): Promise<void>;
  upsertBackgroundInvocation?(bg: BackgroundInvocation): Promise<void>;
}
