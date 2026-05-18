import { createHash } from "node:crypto";
import type { AgentRecord, EffectivePolicy, ExecutionPolicy, PamRunAgentRequest, TypedPolicyRecord } from "../../types";
import type { MeshStore } from "../../store";
import { builtinPolicies } from "../../sdk/policy";
import type { PolicyDefinition } from "../../sdk/types";

function stableStringify(value: unknown): string {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`).join(",")}}`;
}
function sha256(value: string): string { return createHash("sha256").update(value).digest("hex"); }
export function availableToolsForEffectivePolicy(policy: Pick<ExecutionPolicy, "tools" | "toolAllowlist" | "readOnly">): string[] {
  if (policy.tools === "none") return [];
  if (policy.tools === "allowlist") return [...(policy.toolAllowlist ?? [])].sort();
  if (policy.readOnly) return ["find", "grep", "ls", "read"];
  return ["bash", "edit", "find", "grep", "ls", "read", "write"];
}
function isReadOnlyToolSet(tools: string[]): boolean { return tools.every(tool => ["read", "grep", "find", "ls"].includes(tool)); }
function renderPolicyDefinition(definition: PolicyDefinition): ExecutionPolicy {
  const allow = definition.tools?.allow ? [...definition.tools.allow] : undefined;
  const deny = new Set(definition.tools?.deny ?? []);
  let tools: ExecutionPolicy["tools"] = "normal";
  let toolAllowlist: string[] | undefined;
  if (allow) {
    toolAllowlist = allow.filter(tool => !deny.has(tool)).sort();
    tools = toolAllowlist.length ? "allowlist" : "none";
  } else if (deny.size) {
    const all = ["bash", "edit", "find", "grep", "ls", "read", "write"];
    toolAllowlist = all.filter(tool => !deny.has(tool)).sort();
    tools = toolAllowlist.length ? "allowlist" : "none";
  }
  const visible = tools === "none" ? [] : tools === "allowlist" ? toolAllowlist ?? [] : ["bash", "edit", "find", "grep", "ls", "read", "write"];
  return { dispatchBackend: "sdk", tools, toolAllowlist, extensions: tools === "none" ? "none" : "normal", readOnly: isReadOnlyToolSet(visible), environment: { PAM_POLICY_ID: definition.id } };
}
function mergeExecutionPolicy(base: ExecutionPolicy, overlay: ExecutionPolicy): ExecutionPolicy {
  return { ...base, ...overlay, environment: { ...(base.environment ?? {}), ...(overlay.environment ?? {}) }, toolAllowlist: overlay.toolAllowlist ?? base.toolAllowlist, extensionAllowlist: overlay.extensionAllowlist ?? base.extensionAllowlist };
}
async function findPolicy(store: MeshStore, policyId: string): Promise<TypedPolicyRecord | undefined> {
  const state = await store.load();
  return state.typedRegistry?.policies?.[policyId] ?? (builtinPolicies[policyId as keyof typeof builtinPolicies] ? { id: policyId, sourcePath: `builtin:${policyId}`, sourceHash: "builtin", trustOrigin: "human-authored", policyHash: "builtin", updatedAt: new Date().toISOString(), definition: builtinPolicies[policyId as keyof typeof builtinPolicies] } as TypedPolicyRecord : undefined);
}

export async function compileEffectivePolicy(store: MeshStore, request: PamRunAgentRequest, agent?: AgentRecord): Promise<EffectivePolicy> {
  const state = await store.load();
  const typed = state.typedRegistry?.agents?.[request.agent] ?? state.typedRegistry?.agents?.[agent?.agentId ?? ""];
  const requestedPolicyId = request.policy ?? typed?.defaults?.policy ?? agent?.executionPolicy?.policyId;
  const policyRecord = requestedPolicyId ? await findPolicy(store, requestedPolicyId) : undefined;
  const policyFromDefinition = policyRecord?.definition ? renderPolicyDefinition(policyRecord.definition) : {};
  const agentPolicy = agent?.executionPolicy ?? {};
  const requestPolicy: ExecutionPolicy = { dispatchBackend: "sdk" };
  const executionPolicy = mergeExecutionPolicy(mergeExecutionPolicy({ extensions: "normal", tools: "normal", dispatchBackend: "sdk" }, policyFromDefinition), mergeExecutionPolicy(agentPolicy, requestPolicy));
  executionPolicy.policyId = requestedPolicyId ?? executionPolicy.policyId ?? (executionPolicy.readOnly ? "read-only" : "legacy-default");
  executionPolicy.availableTools = availableToolsForEffectivePolicy(executionPolicy);
  const limits = { ...(policyRecord?.definition?.limits ?? {}) };
  const policyHash = policyRecord?.policyHash && policyRecord.policyHash !== "builtin" ? policyRecord.policyHash : sha256(stableStringify({ policyDefinition: policyRecord?.definition, executionPolicy, limits }));
  const toolMode = executionPolicy.tools ?? "normal";
  const availableTools = executionPolicy.availableTools;
  const runtimeGuards = [
    { ruleId: "PAM-TOOL-BASH-RM-RF", severity: "critical" as const, reason: "PAM policy blocks broad recursive remove commands." },
    { ruleId: "PAM-TOOL-SECRET-FILE", severity: "error" as const, reason: "PAM policy blocks direct writes to .env files." }
  ];
  const manifestSnapshot = { policyId: executionPolicy.policyId, policyHash, toolAllowlist: executionPolicy.toolAllowlist, availableTools, readOnly: executionPolicy.readOnly, declared: { requestPolicyId: request.policy, typedDefaultPolicyId: typed?.defaults?.policy, agentPolicy, policyDefinition: policyRecord?.definition as any }, enforcedTools: { mode: toolMode, allowlist: executionPolicy.toolAllowlist ?? [], availableTools, readOnly: Boolean(executionPolicy.readOnly) }, runtimeGuards, limits };
  return { policyId: executionPolicy.policyId, policyHash, policyDefinition: policyRecord?.definition, executionPolicy, declared: manifestSnapshot.declared, enforcedTools: manifestSnapshot.enforcedTools as any, runtimeGuards: manifestSnapshot.runtimeGuards as any, limits, manifestSnapshot: manifestSnapshot as any, availableTools, dispatchBackend: "sdk", environment: executionPolicy.environment };
}

export function enforcePromptLimit(prompt: string, policy: Pick<EffectivePolicy, "limits">): string | undefined {
  const max = policy.limits.maxPromptBytes;
  if (max !== undefined && Buffer.byteLength(prompt, "utf8") > max) return `Prompt exceeds policy maxPromptBytes ${max}`;
  return undefined;
}
