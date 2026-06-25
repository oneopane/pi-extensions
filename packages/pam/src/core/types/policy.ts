import type { PolicyDefinition } from "../../sdk/types";
import type { Json } from "./runtime";

export interface FilesystemPolicy {
  readRoots: string[];
  writeRoots: string[];
  denyGlobs: string[];
}


export type DispatchBackend = "sdk";

export interface ExecutionPolicy {
  policyId?: string;
  extensions?: "normal" | "none" | "allowlist";
  extensionAllowlist?: string[];
  tools?: "normal" | "none" | "allowlist";
  toolAllowlist?: string[];
  availableTools?: string[];
  environment?: Record<string, string>;
  readOnly?: boolean;
  dispatchBackend?: DispatchBackend;
  filesystem?: Partial<FilesystemPolicy>;
  timeoutMs?: number;
  maxPromptBytes?: number;
  maxToolCalls?: number;
}

export interface EffectivePolicy {
  policyId: string;
  policyHash: string;
  policyDefinition?: PolicyDefinition;
  executionPolicy: ExecutionPolicy;
  declared: {
    requestPolicyId?: string;
    typedDefaultPolicyId?: string;
    agentPolicy?: ExecutionPolicy;
    policyDefinition?: Json;
  };
  filesystem?: FilesystemPolicy;
  enforcedTools: {
    mode: "normal" | "none" | "allowlist";
    allowlist: string[];
    availableTools: string[];
    readOnly: boolean;
  };
  runtimeGuards: Array<{ ruleId: string; severity: "info" | "warn" | "error" | "critical"; reason?: string }>;
  limits: {
    timeoutMs?: number;
    maxPromptBytes?: number;
    maxToolCalls?: number;
    maxFanout?: number;
    maxDepth?: number;
    maxIterations?: number;
  };
  manifestSnapshot: Json;
  availableTools: string[];
  dispatchBackend: DispatchBackend;
  environment?: Record<string, string>;
}
