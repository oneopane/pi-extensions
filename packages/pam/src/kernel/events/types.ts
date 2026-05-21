import type { Json } from "../../types";

export const PAM_EXECUTION_EVENT_SCHEMA_VERSION = "pam.execution.event.v1" as const;

export const PAM_EXECUTION_EVENT_TYPES = [
  "pam.program_run.started",
  "pam.program_run.completed",
  "pam.program_run.failed",
  "pam.program_run.paused",
  "pam.program_run.resumed",
  "pam.program_run.cancelled",
  "pam.flow.node_started",
  "pam.flow.node_completed",
  "pam.flow.node_failed",
  "pam.branch.evaluated",
  "pam.loop.iteration_started",
  "pam.loop.iteration_completed",
  "pam.worklist.created",
  "pam.worklist.item_enqueued",
  "pam.worklist.item_started",
  "pam.worklist.item_completed",
  "pam.worklist.item_failed",
  "pam.worklist.item_skipped",
  "pam.checkpoint.created",
  "pam.budget.consumed",
  "pam.context_handle.created",
  "pam.context_handle.searched",
  "pam.context_handle.sliced",
  "pam.context_handle.chunked",
  "pam.context_handle.peeked",
  "pam.observation.created",
  "pam.agent_session.selected",
  "pam.relation.recorded",
  "pam.attention.created",
  "pam.attention.acknowledged",
  "pam.attention.resolved",
  "pam.action.requested",
  "pam.action.completed",
  "pam.action.failed"
] as const;

export type PamExecutionEventType = typeof PAM_EXECUTION_EVENT_TYPES[number] | (string & { readonly __pamEventType?: never });

export interface PamExecutionEntryRef {
  backend: "pi-session" | "memory" | "mesh-store" | "dual" | (string & {});
  entryId: string;
  parentEntryId?: string | null;
  sessionId?: string;
  sessionFile?: string;
  branchLeafId?: string | null;
  customType?: string;
}

export interface PamExecutionCausality {
  programRunId?: string;
  nodeRunId?: string;
  parentProgramRunId?: string;
  parentNodeRunId?: string;
  checkpointId?: string;
  invocationId?: string;
  runId?: string;
  taskId?: string;
  parentEventId?: string;
}

export interface PamExecutionEvent<TPayload extends Json = Json> {
  schemaVersion: typeof PAM_EXECUTION_EVENT_SCHEMA_VERSION;
  eventId: string;
  eventType: PamExecutionEventType;
  timestamp: string;
  payload: TPayload;
  causality?: PamExecutionCausality;
  entryRef?: PamExecutionEntryRef;
  eventSchemaVersion?: number;
}

export interface PamExecutionEventInput<TPayload extends Json = Json> {
  eventId?: string;
  timestamp?: string;
  causality?: PamExecutionCausality;
  entryRef?: PamExecutionEntryRef;
  eventSchemaVersion?: number;
  payload?: TPayload;
}

export type PamBranchReadMode = "active" | "all";

export interface PamExecutionEventFilter {
  eventTypes?: string[];
  eventTypePrefix?: string;
  eventIds?: string[];
  programRunId?: string;
  nodeRunId?: string;
  branch?: PamBranchReadMode;
  activeEntryIds?: Iterable<string>;
}

export interface PamExecutionLogAppendOptions<TPayload extends Json = Json> extends PamExecutionEventInput<TPayload> {}
