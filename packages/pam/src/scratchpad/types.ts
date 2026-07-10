import type { FlowCallBuilder, FlowCallResult, ParallelMode } from "../flow";
import type { ObservationEnvelopeInput } from "../kernel";
import type { Json, JsonSchema } from "../types";

export const PAM_SCRATCHPAD_CONTRACT_VERSION = "pam.scratchpad.v1" as const;

export type PamScratchpadAction = "preview" | "run" | "show";
export type PamScratchpadMode = "read" | "verify" | "write";
export type PamScratchpadStatus = "succeeded" | "failed" | "blocked" | "timeout" | "cancelled" | "output_invalid";
export type PamScratchpadOperationKind = "defineAgent" | "agent" | "parallel" | "pipeline" | "phase" | "log" | "evidence" | "evidenceRefs" | "outputOnly";
export type PamScratchpadSeverity = "error" | "warning" | "info";

export interface PamScratchpadDiagnostic {
  severity: PamScratchpadSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface PamScratchpadValidationResult {
  ok: boolean;
  diagnostics: PamScratchpadDiagnostic[];
  sourceHash: string;
}

export interface PamScratchpadOperationMetadata {
  kind: PamScratchpadOperationKind;
  agentId?: string;
  policy?: string;
  label?: string;
  dynamic?: boolean;
  inline?: boolean;
  line?: number;
  column?: number;
}

export interface PamScratchpadInlineAgentSpec {
  id: string;
  instructions: string;
  description?: string;
  policy?: string;
  mode?: PamScratchpadMode;
  model?: string;
  maxDepth?: number;
  outputSchema?: JsonSchema;
}

export interface PamScratchpadInlineAgentRef {
  localId: string;
  agentId: string;
  policy: string;
  model?: string;
  observationRef?: string;
}

export interface PamScratchpadPreview {
  contractVersion: typeof PAM_SCRATCHPAD_CONTRACT_VERSION;
  ok: boolean;
  sourceHash: string;
  operations: PamScratchpadOperationMetadata[];
  agents: string[];
  inlineAgents: string[];
  missingAgents: string[];
  policies: string[];
  labels: string[];
  flowShape: PamScratchpadOperationKind[];
  warnings: PamScratchpadDiagnostic[];
  validation: PamScratchpadValidationResult;
}

export interface PamScratchpadAgentOptions {
  label?: string;
  policy?: string;
  mode?: PamScratchpadMode;
  model?: string;
  timeoutMs?: number;
  artifacts?: string[];
  context?: string;
  outputSchema?: JsonSchema;
}

export interface PamScratchpadParallelOptions {
  mode?: ParallelMode;
  maxConcurrency?: number;
  quorum?: number;
}

export type PamScratchpadEvidenceEnvelope = Omit<ObservationEnvelopeInput, "eventId" | "timestamp" | "rawOutput"> & {
  metadata?: Json;
};

export interface PamScratchpadPhaseRecord {
  title: string;
  status?: PamScratchpadStatus | "running";
  metadata?: Json;
  observationRef?: string;
}

export interface PamScratchpadLogRecord {
  message: string;
  metadata?: Json;
  phase?: string;
  observationRef?: string;
}

export type PamScratchpadWorktreeVcs = "jj" | "git" | "none";

export interface PamScratchpadWorktreeSnapshot {
  vcs: PamScratchpadWorktreeVcs;
  ok: boolean;
  dirty: boolean;
  changedPaths: string[];
  summary: string;
  truncated?: boolean;
  error?: string;
}

export interface PamScratchpadWorktreeScope {
  before: PamScratchpadWorktreeSnapshot;
  after: PamScratchpadWorktreeSnapshot;
  dirtyBefore: boolean;
  dirtyAfter: boolean;
  changedPathsIntroduced: string[];
  changedPathsCleared: string[];
  summaryChanged: boolean;
  truncated?: boolean;
  error?: string;
}

export interface PamScratchpadChildInvocationRef {
  agentId: string;
  status: string;
  invocationId: string;
  runId: string;
  taskId?: string;
  manifestRef?: unknown;
  sessionRef?: unknown;
  label?: string;
  phase?: string;
  policy?: string;
  worktreeScope?: PamScratchpadWorktreeScope;
}

export interface PamScratchpadRunResult<TOutput = unknown> {
  contractVersion: typeof PAM_SCRATCHPAD_CONTRACT_VERSION;
  status: PamScratchpadStatus;
  sourceHash: string;
  programRunId?: string;
  output?: TOutput;
  resultRef?: string;
  preview: PamScratchpadPreview;
  observationRefs: string[];
  evidenceRefs: string[];
  childInvocationRefs: PamScratchpadChildInvocationRef[];
  inlineAgentRefs: PamScratchpadInlineAgentRef[];
  phases: PamScratchpadPhaseRecord[];
  logs: PamScratchpadLogRecord[];
  error?: string;
}

export interface PamScratchpadProgressEvent<TOutput = unknown> {
  contractVersion: typeof PAM_SCRATCHPAD_CONTRACT_VERSION;
  action: "run";
  partial: true;
  final?: boolean;
  status: PamScratchpadStatus | "running";
  sourceHash: string;
  programRunId: string;
  output?: TOutput;
  resultRef?: string;
  preview: PamScratchpadPreview;
  observationRefs: string[];
  evidenceRefs: string[];
  childInvocationRefs: PamScratchpadChildInvocationRef[];
  inlineAgentRefs: PamScratchpadInlineAgentRef[];
  phases: PamScratchpadPhaseRecord[];
  logs: PamScratchpadLogRecord[];
  error?: string;
}

export interface PamScratchpadRunOptions {
  input?: unknown;
  name?: string;
  policy?: string;
  mode?: PamScratchpadMode;
  timeoutMs?: number;
  previewHash?: string;
  onProgress?: (event: PamScratchpadProgressEvent) => void | Promise<void>;
}

export interface PamScratchpadPreviewOptions {
  policy?: string;
  mode?: PamScratchpadMode;
}

export interface PamScratchpadContext<TInput = unknown> {
  input: TInput;
  defineAgent(agentId: string, spec: Omit<PamScratchpadInlineAgentSpec, "id">): Promise<PamScratchpadInlineAgentRef>;
  defineAgent(spec: PamScratchpadInlineAgentSpec): Promise<PamScratchpadInlineAgentRef>;
  agent<TOutput = unknown>(agent: string | PamScratchpadInlineAgentSpec, input?: unknown, options?: PamScratchpadAgentOptions): FlowCallBuilder<TOutput>;
  parallel(input: Record<string, FlowCallBuilder<any> | (() => unknown)> | Array<FlowCallBuilder<any> | (() => unknown)>, options?: PamScratchpadParallelOptions): Promise<unknown>;
  pipeline<TItem = unknown>(items: TItem[], ...stages: Array<(value: unknown, item: TItem, index: number) => unknown>): Promise<unknown[]>;
  phase(title: string, metadata?: Json): Promise<PamScratchpadPhaseRecord>;
  log(message: string, metadata?: Json): Promise<PamScratchpadLogRecord>;
  evidence(envelope: PamScratchpadEvidenceEnvelope): Promise<string>;
  evidenceRefs(): string[];
  outputOnly<TOutput = unknown>(value: unknown): TOutput;
}

export interface PamScratchpadContextState {
  sourceHash: string;
  defaultPolicy: string;
  currentPhase?: PamScratchpadPhaseRecord;
  observationRefs: string[];
  evidenceRefs: Set<string>;
  childInvocationRefs: PamScratchpadChildInvocationRef[];
  inlineAgentRefs: PamScratchpadInlineAgentRef[];
  inlineAgents: Map<string, PamScratchpadInlineAgentRef>;
  phases: PamScratchpadPhaseRecord[];
  logs: PamScratchpadLogRecord[];
  trackedInvocations: Set<string>;
  handoffWarnings: Set<string>;
}

export interface PamScratchpadContextHooks {
  onStateChange?: () => void | Promise<void>;
}

export type AwaitableScratchpadValue<T = unknown> = T | Promise<T> | FlowCallBuilder<T> | FlowCallResult<T>;
