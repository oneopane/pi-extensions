import type { Json } from "../../types";
import type { PamExecutionEvent } from "../events";

export type DurableRunStatus = "queued" | "running" | "succeeded" | "failed" | "paused" | "cancelled" | "exhausted" | "output_invalid";
export type DurableNodeStatus = "running" | "succeeded" | "failed" | "cancelled";
export type WorklistItemProjectionStatus = "pending" | "running" | "completed" | "failed" | "skipped" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";

export interface WorklistProjection {
  worklistId: string;
  programRunId: string;
  label?: string;
  strategy?: string;
  profile?: string;
  status?: string;
  createdAt: string;
  updatedAt: string;
  rootItemIds: string[];
  itemIds: string[];
  frontierItemIds: string[];
  runningItemIds: string[];
  completedItemIds: string[];
  failedItemIds: string[];
  skippedItemIds: string[];
  metadata?: Json;
  lastEventId: string;
}

export interface WorklistItemProjection {
  worklistId: string;
  itemId: string;
  programRunId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: WorklistItemProjectionStatus;
  summary?: string;
  payload?: Json;
  priority?: number;
  nodeRunId?: string;
  profileNodeRunId?: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  childItemIds: string[];
  refs: string[];
  artifactRefs: string[];
  contextRefs: string[];
  rawOutputRefs: string[];
  error?: string;
  enqueuedAt: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
  metadata?: Json;
  lastEventId: string;
}

export interface ProgramRunProjection {
  programRunId: string;
  programId?: string;
  status: DurableRunStatus;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  parentProgramRunId?: string;
  rootNodeRunIds: string[];
  nodeRunIds: string[];
  checkpointIds: string[];
  contextHandleIds: string[];
  observationIds: string[];
  sessionBindingIds: string[];
  budgetLedgerId?: string;
  input?: Json;
  output?: Json;
  error?: string;
  lastEventId: string;
}

export interface NodeRunProjection {
  nodeRunId: string;
  programRunId: string;
  nodeId?: string;
  nodeType?: string;
  parentNodeRunId?: string;
  status: DurableNodeStatus;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  childNodeRunIds: string[];
  invocationId?: string;
  manifestId?: string;
  input?: Json;
  output?: Json;
  error?: string;
  lastEventId: string;
}

export interface CheckpointProjection {
  checkpointId: string;
  programRunId?: string;
  nodeRunId?: string;
  label?: string;
  createdAt: string;
  stateRef?: string;
  metadata?: Json;
  eventId: string;
}

export type BudgetLedgerStatus = "ok" | "near_exhausted" | "exhausted";

export interface BudgetLedgerProjection {
  ledgerId: string;
  programRunId?: string;
  nodeRunId?: string;
  parentLedgerId?: string;
  scopeRef?: string;
  max?: Record<string, number>;
  used: Record<string, number>;
  remaining?: Record<string, number>;
  percentUsed?: Record<string, number>;
  status?: BudgetLedgerStatus;
  threshold?: number;
  exhaustedKeys?: string[];
  nearExhaustedKeys?: string[];
  eventIds: string[];
  updatedAt: string;
  metadata?: Json;
}

export type ContextHandleOperationType = "pam.context_handle.searched" | "pam.context_handle.sliced" | "pam.context_handle.chunked" | "pam.context_handle.peeked" | string;

export interface ContextHandleOperationProjection {
  eventId: string;
  eventType: ContextHandleOperationType;
  timestamp: string;
  as?: string;
  query?: string;
  range?: Json;
  chunkId?: string;
  resultRef?: string;
  resultRefs?: string[];
  bytesRead?: number;
  metadata?: Json;
}

export interface ContextHandleProjection {
  handleId: string;
  programRunId?: string;
  nodeRunId?: string;
  kind?: string;
  sourceRef?: string;
  createdAt: string;
  updatedAt: string;
  operations: ContextHandleOperationProjection[];
  metadata?: Json;
}

export interface ObservationEnvelopeProjection {
  observationId: string;
  programRunId?: string;
  nodeRunId?: string;
  status: "ok" | "failed" | "partial" | string;
  summary?: string;
  modelVisibleSummary?: string;
  refs: string[];
  artifactRefs: string[];
  contextRefs: string[];
  rawOutputRefs: string[];
  childInvocationIds: string[];
  omittedBytes: number;
  costDelta?: number;
  confidence?: number;
  createdAt: string;
  eventId: string;
  metadata?: Json;
}

export interface AgentSessionBindingProjection {
  bindingId: string;
  programRunId?: string;
  nodeRunId?: string;
  agentId?: string;
  mode: "fresh" | "continue" | "fork" | "auto" | string;
  sessionId?: string;
  sessionFile?: string;
  forkedFromSessionId?: string;
  selectedAt: string;
  eventId: string;
  metadata?: Json;
}

export interface DurableTimelineEvent {
  id: string;
  timestamp: string;
  eventType: string;
  refs: string[];
  payload?: Json;
}

export interface DurableExecutionIndex {
  events: PamExecutionEvent[];
  programRunsById: Map<string, ProgramRunProjection>;
  nodeRunsById: Map<string, NodeRunProjection>;
  nodeRunsByProgramRun: Map<string, NodeRunProjection[]>;
  checkpointsByRun: Map<string, CheckpointProjection[]>;
  contextHandlesByRun: Map<string, ContextHandleProjection[]>;
  sessionBindingsByRun: Map<string, AgentSessionBindingProjection[]>;
  budgetLedgersById: Map<string, BudgetLedgerProjection>;
  budgetBySubtree: Map<string, BudgetLedgerProjection>;
  observationsById: Map<string, ObservationEnvelopeProjection>;
  worklistsById: Map<string, WorklistProjection>;
  worklistItemsById: Map<string, WorklistItemProjection>;
  worklistItemsByRun: Map<string, WorklistItemProjection[]>;
  objectsByRef: Map<string, unknown>;
  timelineByRef: Map<string, DurableTimelineEvent[]>;
}
