import type { FlowCallBuilder, FlowCallResult, ParallelMode } from "../flow";
import type { ObservationEnvelopeInput } from "../kernel";
import type { Json } from "../types";

export const PAM_SCRATCHPAD_CONTRACT_VERSION = "pam.scratchpad.v1" as const;

export type PamScratchpadAction = "preview" | "run";
export type PamScratchpadStatus = "succeeded" | "failed" | "blocked" | "timeout" | "cancelled" | "output_invalid";
export type PamScratchpadOperationKind = "agent" | "parallel" | "pipeline" | "phase" | "log" | "evidence" | "evidenceRefs";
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
  line?: number;
  column?: number;
}

export interface PamScratchpadPreview {
  contractVersion: typeof PAM_SCRATCHPAD_CONTRACT_VERSION;
  ok: boolean;
  sourceHash: string;
  operations: PamScratchpadOperationMetadata[];
  agents: string[];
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
  model?: string;
  timeoutMs?: number;
  artifacts?: string[];
  context?: string;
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
  metadata?: Json;
  observationRef?: string;
}

export interface PamScratchpadLogRecord {
  message: string;
  metadata?: Json;
  phase?: string;
  observationRef?: string;
}

export interface PamScratchpadChildInvocationRef {
  agentId: string;
  status: string;
  invocationId: string;
  runId: string;
  taskId?: string;
  manifestRef?: unknown;
  sessionRef?: unknown;
}

export interface PamScratchpadRunResult<TOutput = unknown> {
  contractVersion: typeof PAM_SCRATCHPAD_CONTRACT_VERSION;
  status: PamScratchpadStatus;
  sourceHash: string;
  programRunId?: string;
  output?: TOutput;
  preview: PamScratchpadPreview;
  observationRefs: string[];
  evidenceRefs: string[];
  childInvocationRefs: PamScratchpadChildInvocationRef[];
  phases: PamScratchpadPhaseRecord[];
  logs: PamScratchpadLogRecord[];
  error?: string;
}

export interface PamScratchpadRunOptions {
  input?: unknown;
  name?: string;
  policy?: string;
  timeoutMs?: number;
  previewHash?: string;
}

export interface PamScratchpadPreviewOptions {
  policy?: string;
}

export interface PamScratchpadContext<TInput = unknown> {
  input: TInput;
  agent<TOutput = unknown>(agentId: string, input?: unknown, options?: PamScratchpadAgentOptions): FlowCallBuilder<TOutput>;
  parallel(input: Record<string, FlowCallBuilder<any> | (() => unknown)> | Array<FlowCallBuilder<any> | (() => unknown)>, options?: PamScratchpadParallelOptions): Promise<unknown>;
  pipeline<TItem = unknown>(items: TItem[], ...stages: Array<(value: unknown, item: TItem, index: number) => unknown>): Promise<unknown[]>;
  phase(title: string, metadata?: Json): Promise<PamScratchpadPhaseRecord>;
  log(message: string, metadata?: Json): Promise<PamScratchpadLogRecord>;
  evidence(envelope: PamScratchpadEvidenceEnvelope): Promise<string>;
  evidenceRefs(): string[];
}

export interface PamScratchpadContextState {
  sourceHash: string;
  defaultPolicy: string;
  currentPhase?: PamScratchpadPhaseRecord;
  observationRefs: string[];
  evidenceRefs: Set<string>;
  childInvocationRefs: PamScratchpadChildInvocationRef[];
  phases: PamScratchpadPhaseRecord[];
  logs: PamScratchpadLogRecord[];
  trackedInvocations: Set<string>;
}

export type AwaitableScratchpadValue<T = unknown> = T | Promise<T> | FlowCallBuilder<T> | FlowCallResult<T>;
