export type PamObjectType =
  | "run"
  | "task"
  | "invocation"
  | "manifest"
  | "agent"
  | "revision"
  | "policy"
  | "artifact"
  | "flowGraph"
  | "attentionItem"
  | "program"
  | "programRun"
  | "nodeRun"
  | "checkpoint"
  | "budgetLedger"
  | "contextHandle"
  | "observation"
  | "agentSessionBinding"
  | "loopRun"
  | "recursiveWorkspace";

export type PamObjectRef =
  | { type: "run"; id: string }
  | { type: "task"; id: string }
  | { type: "invocation"; id: string }
  | { type: "manifest"; id: string }
  | { type: "agent"; id: string }
  | { type: "revision"; id: string }
  | { type: "policy"; id: string }
  | { type: "artifact"; id: string }
  | { type: "flowGraph"; id: string }
  | { type: "attentionItem"; id: string }
  | { type: "program"; id: string }
  | { type: "programRun"; id: string }
  | { type: "nodeRun"; id: string }
  | { type: "checkpoint"; id: string }
  | { type: "budgetLedger"; id: string }
  | { type: "contextHandle"; id: string }
  | { type: "observation"; id: string }
  | { type: "agentSessionBinding"; id: string }
  | { type: "loopRun"; id: string }
  | { type: "recursiveWorkspace"; id: string };

export type PamRelationKind =
  | "contains"
  | "produced"
  | "consumed"
  | "caused"
  | "derived-from"
  | "retry-of"
  | "rerun-of"
  | "shadow-of"
  | "fork-of"
  | "approved-by"
  | "blocked-by"
  | "governed-by"
  | "rendered-from"
  | "replayed-from";

export interface PamRelationEdge {
  edgeId: string;
  from: PamObjectRef;
  to: PamObjectRef;
  relation: PamRelationKind;
  createdAt: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  label: string;
  eventType?: string;
  severity?: "info" | "warn" | "error" | "critical";
  refs?: PamObjectRef[];
  details?: Record<string, unknown>;
}

export type PamObjectActionKind =
  | "inspect"
  | "rerun"
  | "retry"
  | "replay"
  | "approve"
  | "audit"
  | "diff"
  | "run-agent"
  | "run-program"
  | "resume-ref"
  | "monitor-ref"
  | "show-revisions"
  | "open-source"
  | "validate-schema"
  | "open-related-run"
  | "open-failed-node"
  | "inspect-affected-object"
  | "explain-policy"
  | "open-manifest"
  | "open-topology"
  | "open-timeline"
  | "open-lineage"
  | "open-artifact"
  | "open-session"
  | "switch-session"
  | "fork-session"
  | "new-session-from-invocation"
  | "acknowledge"
  | "resolve-attention"
  | "checkpoint-program-run"
  | "pause-program-run"
  | "resume-program-run"
  | "cancel-program-run"
  | "cancel-node-run";

export interface PamObjectAction {
  actionId: string;
  label: string;
  kind: PamObjectActionKind;
  target: PamObjectRef;
  enabled: boolean;
  reasonDisabled?: string;
  risk?: "safe" | "review" | "dangerous";
  requiresConfirmation?: boolean;
  metadata?: Record<string, unknown>;
}

export interface PamObjectProjection {
  ref: PamObjectRef;

  title: string;
  subtitle?: string;

  status?: string;
  severity?: "info" | "warn" | "error" | "critical";

  summary?: string;

  provenance: PamObjectRef[];

  relations: Array<{
    label: string;
    ref: PamObjectRef;
    relation?: PamRelationKind;
  }>;

  timeline: TimelineEvent[];

  actions: PamObjectAction[];

  sections?: Array<{
    title: string;
    kind: "text" | "json" | "markdown" | "table" | "list";
    content: unknown;
  }>;

  raw?: unknown;
}
