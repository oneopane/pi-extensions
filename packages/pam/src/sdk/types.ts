import type { JsonSchema, TypedSchema } from "./schema";
import type { PromptContext, PromptFragment } from "./prompt";

export type AgentDefinitionKind = "agent" | "compositeAgent" | "policy" | "prompt";
export type TrustOrigin = "human-authored" | "agent-created" | "imported" | "project-local";
export type AgentRevisionStatus = "draft" | "approved" | "active" | "archived";
export type AgentPersistence = "ephemeral" | "saved";
export type AgentRevisionMode = "create" | "revise" | "supersede" | "split";

export type AgentCost = "FREE" | "CHEAP" | "EXPENSIVE";
export type AgentCategory = "planning" | "exploration" | "implementation" | "review" | "validation" | "docs" | "advisory" | "utility" | "orchestration" | "other";
export interface AgentTrigger { domain: string; trigger: string }
export interface AgentMetadata {
  category?: AgentCategory;
  cost?: AgentCost;
  triggers?: AgentTrigger[];
  useWhen?: string[];
  avoidWhen?: string[];
}

export interface AgentDefaults {
  policy?: string;
  model?: string;
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  limits?: Record<string, unknown>;
}

export interface AgentTaskContext<TInput = unknown> extends PromptContext { input: TInput }
export interface CompositeAgentContext<TInput = unknown> { input: TInput; flow: unknown; invocationId?: string; agentId?: string }

export interface ModelBackedAgentDefinition<TInput = unknown, TOutput = unknown> {
  readonly __pamDefinition: "agent";
  id: string;
  description: string;
  input: TypedSchema<TInput>;
  output: TypedSchema<TOutput>;
  defaults?: AgentDefaults;
  metadata?: AgentMetadata;
  system?: string | PromptFragment;
  task: (ctx: AgentTaskContext<TInput>) => string | Promise<string>;
}

export interface CompositeAgentDefinition<TInput = unknown, TOutput = unknown> {
  readonly __pamDefinition: "compositeAgent";
  id: string;
  description: string;
  input: TypedSchema<TInput>;
  output: TypedSchema<TOutput>;
  defaults?: AgentDefaults;
  metadata?: AgentMetadata;
  run: (ctx: CompositeAgentContext<TInput>) => TOutput | Promise<TOutput>;
}

export interface PromptDefinition {
  readonly __pamDefinition: "prompt";
  id: string;
  description?: string;
  tags?: string[];
  content: string | PromptFragment;
}

export interface PolicyDefinition {
  readonly __pamDefinition: "policy";
  id: string;
  description?: string;
  /** Enforced today: compiled into the exact SDK tool allowlist recorded in invocation manifests. */
  tools?: {
    allow?: string[];
    deny?: string[];
  };
  /** Declared today: persisted in the compiled policy snapshot; runtime guard coverage currently blocks catastrophic .env writes and broad rm -rf. */
  filesystem?: {
    readRoots?: string[];
    writeRoots?: string[];
    denyGlobs?: string[];
  };
  /** Enforced for agent dispatch: when present, only these target agent IDs can be invoked under this policy. */
  orchestration?: {
    allowedAgents?: string[];
  };
  /** Enforced where runtime support exists: timeoutMs/maxPromptBytes/maxToolCalls; orchestration limits are recorded for callers and audits. */
  limits?: {
    timeoutMs?: number;
    maxPromptBytes?: number;
    maxToolCalls?: number;
    maxFanout?: number;
    maxDepth?: number;
    maxIterations?: number;
  };
}

export interface AgentRevisionRecord {
  agentId: string;
  revisionId: string;
  previousRevisionId?: string;
  status: AgentRevisionStatus;
  persistence: AgentPersistence;
  trustOrigin: TrustOrigin;
  mode?: AgentRevisionMode;
  supersedes?: string[];
  splitFrom?: string;
  createdByInvocationId?: string;
  createdByAgentId?: string;
  sourcePath?: string;
  sourceHash: string;
  rationale?: string;
  labels: string[];
  createdAt: string;
}

export interface NormalizedDefinitionSchema { inputSchema?: JsonSchema; outputSchema?: JsonSchema }
export type AgentDefinition<TInput = unknown, TOutput = unknown> = ModelBackedAgentDefinition<TInput, TOutput> | CompositeAgentDefinition<TInput, TOutput>;
export type PamDefinition = AgentDefinition | PolicyDefinition | PromptDefinition;
