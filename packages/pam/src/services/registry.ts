import { approveAgentRevision, listRegistryAgents, listRegistryPolicies, listRegistryPrompts, reloadRegistry, showRegistryAgent, showRegistryPolicy, showRegistryPrompt, validateRegistryDefinition, type RegistryDiscoveryOptions } from "../registry";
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
