import type { FlowRuntime } from "../flow";
import type { Json } from "../types";
import type { JsonSchema, TypedSchema } from "../sdk/schema";
import type { ServiceContext } from "../services/context";

export type ProgramKind = "standard-behavior" | "flow-ir" | "trusted-typescript";
export type ProgramTrustOrigin = "builtin" | "project-local" | "global-local" | "agent-created" | "imported";
export type ProgramStatus = "available" | "draft" | "blocked";

export interface PamProgramDefinition {
  id: string;
  description?: string;
  kind: ProgramKind;
  sourcePath?: string;
  sourceHash?: string;
  trustOrigin: ProgramTrustOrigin;
  status: ProgramStatus;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
  defaultPolicy?: string;
  defaultModel?: string;
  labels?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PamProgramSummary extends PamProgramDefinition {
  recentRuns: Array<{ programRunId: string; status: string; startedAt: string; completedAt?: string }>;
}

export interface RunProgramRequest {
  program?: string;
  path?: string;
  input?: unknown;
  policy?: string;
  model?: string;
  mode?: "normal" | "dry-run" | "shadow";
  timeoutMs?: number;
  context?: string;
  artifacts?: string[];
  trustedTypescriptConfirmed?: boolean;
}

export interface RunProgramResult {
  status: "succeeded" | "failed" | "blocked" | "cancelled" | "paused" | "output_invalid" | "exhausted";
  programId: string;
  programRunId: string;
  runId?: string;
  output?: unknown;
  error?: string;
}

export interface TrustedProgramRunContext<TInput = unknown> {
  serviceContext: ServiceContext;
  programRunId: string;
  flow: FlowRuntime;
  input: TInput;
  policy?: string;
  model?: string;
  mode?: "normal" | "dry-run" | "shadow";
  timeoutMs?: number;
  context?: string;
  artifacts?: string[];
}

export interface TrustedProgramDefinition<TInput = unknown, TOutput = unknown> {
  __pamDefinition: "program";
  id: string;
  description?: string;
  input?: TypedSchema<TInput>;
  output?: TypedSchema<TOutput>;
  defaultPolicy?: string;
  defaultModel?: string;
  labels?: string[];
  run(ctx: TrustedProgramRunContext<TInput>): Promise<TOutput> | TOutput;
}

export interface LoadedProgramDefinition extends PamProgramDefinition {
  /** Runtime-only Zod schema used by shared forms; not persisted in public program records. */
  inputFormSchema?: unknown;
  outputFormSchema?: unknown;
  flow?: import("../kernel/flow-ir").FlowProgramIR;
  trustedModule?: TrustedProgramDefinition<any, any>;
  standardRunner?: (ctx: TrustedProgramRunContext<any>) => Promise<Json | unknown>;
}
