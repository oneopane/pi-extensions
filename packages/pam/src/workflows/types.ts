import type { FlowRuntime, FlowCallResult, FlowSpawnHandle, FlowAwaitResult } from "../flow";

export type PamWorkflowOperationKind = "call" | "spawn" | "await" | "parallel" | "chain" | "loop" | "send" | "unknown";
export type PamWorkflowSeverity = "error" | "warning" | "info";

export interface PamWorkflowDiagnostic {
  severity: PamWorkflowSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface PamWorkflowOperationMetadata {
  kind: PamWorkflowOperationKind;
  agentId?: string;
  policy?: string;
  dynamic?: boolean;
  line?: number;
  column?: number;
}

export interface PamAdhocWorkflowContext<TInput = unknown> {
  input: TInput;
  flow: FlowRuntime;
  workflowId?: string;
  sourceHash?: string;
  metadata?: Record<string, unknown>;
}

export interface PamWorkflowValidationResult {
  ok: boolean;
  diagnostics: PamWorkflowDiagnostic[];
  sourceHash: string;
}

export interface PamWorkflowPreview {
  ok: boolean;
  sourceHash: string;
  generatedTypeScript: string;
  explanation?: string;
  operations: PamWorkflowOperationMetadata[];
  agents: string[];
  missingAgents: string[];
  policies: string[];
  flowShape: Array<"call" | "spawn" | "await" | "parallel" | "chain" | "loop" | "send">;
  warnings: PamWorkflowDiagnostic[];
  validation: PamWorkflowValidationResult;
}

export interface PamWorkflowRunResult<TOutput = unknown> {
  status: "succeeded" | "failed" | "blocked" | "timeout" | "cancelled" | "output_invalid";
  output?: TOutput | FlowCallResult | FlowSpawnHandle | FlowAwaitResult;
  preview: PamWorkflowPreview;
  runId?: string;
  invocationId?: string;
  taskId?: string;
  error?: string;
}
