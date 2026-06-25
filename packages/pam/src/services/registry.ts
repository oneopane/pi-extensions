import { approveAgentRevision, listRegistryAgents, listRegistryPolicies, listRegistryPrompts, reloadRegistry, showRegistryAgent, showRegistryPolicy, showRegistryPrompt, validateRegistryDefinition, type RegistryDiscoveryOptions } from "../registry";
import { installStarterPackFiles, listStarterPacks, type InstallStarterPackResult } from "../core/registry/starterPacks";
import type { ServiceContext } from "./context";

export async function reloadTypedRegistryService(ctx: ServiceContext, options: RegistryDiscoveryOptions = {}) { return reloadRegistry(ctx.store, options); }
export async function listTypedRegistryAgentsService(ctx: ServiceContext) { return listRegistryAgents(ctx.store); }
export async function showTypedRegistryAgentService(ctx: ServiceContext, agentId: string) { const result = await showRegistryAgent(ctx.store, agentId); if (!result) throw new Error(`Unknown typed agent: ${agentId}`); return result; }
export async function listTypedRegistryPromptsService(ctx: ServiceContext) { return listRegistryPrompts(ctx.store); }
export async function showTypedRegistryPromptService(ctx: ServiceContext, promptId: string) { const result = await showRegistryPrompt(ctx.store, promptId); if (!result) throw new Error(`Unknown typed prompt: ${promptId}`); return result; }
export async function listTypedRegistryPoliciesService(ctx: ServiceContext) { return listRegistryPolicies(ctx.store); }
export async function showTypedRegistryPolicyService(ctx: ServiceContext, policyId: string) { const result = await showRegistryPolicy(ctx.store, policyId); if (!result) throw new Error(`Unknown typed policy: ${policyId}`); return result; }
export async function validateTypedRegistryDefinitionService(ctx: ServiceContext, sourcePath: string) { return validateRegistryDefinition(ctx.store, sourcePath); }
export async function approveTypedAgentRevisionService(ctx: ServiceContext, revisionId: string) { return approveAgentRevision(ctx.store, revisionId); }
export async function listStarterPacksService() { return listStarterPacks(); }
export async function installStarterPackService(ctx: ServiceContext, request: { packId: string; projectRoot?: string; overwrite?: boolean }): Promise<InstallStarterPackResult & { loadedIds: { agents: string[]; prompts: string[]; policies: string[] }; registryErrors: Array<{ path: string; error: string }> }> {
  const projectRoot = request.projectRoot ?? ctx.store.cwd;
  const install = await installStarterPackFiles({ packId: request.packId, projectRoot, overwrite: request.overwrite });
  const snapshot = await reloadRegistry(ctx.store, { projectRoot, cwd: projectRoot });
  return {
    ...install,
    loadedIds: {
      agents: snapshot.agents.map(agent => agent.id),
      prompts: snapshot.prompts.map(prompt => prompt.id),
      policies: snapshot.policies.map(policy => policy.id),
    },
    registryErrors: snapshot.errors,
  };
}
