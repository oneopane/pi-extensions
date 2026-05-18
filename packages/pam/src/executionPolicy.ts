import type { EffectivePolicy, ExecutionPolicy } from "./types";
import type { MeshStore } from "./store";
import type { AgentRecord, PamRunAgentRequest } from "./types";
import { availableToolsForEffectivePolicy, compileEffectivePolicy, enforcePromptLimit } from "./core/policy/compiler";

export type ResolvedInvocationPolicy = EffectivePolicy;
export { compileEffectivePolicy, enforcePromptLimit };

export function availableToolsForPolicy(policy: ExecutionPolicy): string[] { return availableToolsForEffectivePolicy(policy); }

export async function resolveInvocationPolicy(store: MeshStore, request: PamRunAgentRequest, agent?: AgentRecord): Promise<ResolvedInvocationPolicy> {
  return compileEffectivePolicy(store, request, agent);
}
