import type { MeshEvent, MeshState, AttentionItem } from "../../types";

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

export interface PamStoreBackend {
  init(): Promise<void>;
  loadState(): Promise<MeshState>;
  saveState(state: MeshState): Promise<void>;
  updateState<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T>;
  appendMeshEvent(event: MeshEvent): Promise<void>;
  readMeshEvents(filter?: MeshEventFilter): Promise<MeshEvent[]>;
  getStatusSnapshot(): Promise<StatusSnapshot>;
  listAttentionItems(options?: { includeResolved?: boolean; limit?: number }): Promise<AttentionItem[]>;
  listCompletionRefs(options?: CompletionRefOptions): Promise<CompletionRef[]>;
}
