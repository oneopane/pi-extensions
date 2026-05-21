import { listTypedRegistryAgentsService, listTypedRegistryPoliciesService, listTypedRegistryPromptsService, reloadTypedRegistryService, showTypedRegistryAgentService, showTypedRegistryPolicyService, showTypedRegistryPromptService, validateTypedRegistryDefinitionService, type ServiceContext } from "../services";
import type { PamFacadeToolResult } from "./types";

export type PamRegistryFacadeParams = {
  action: "reload" | "route" | "list" | "show" | "validate";
  kind?: "agent" | "composite" | "prompt" | "policy" | "workflow";
  id?: string;
  sourcePath?: string;
  cwd?: string;
  projectRoot?: string;
  globalRoot?: string;
};

function routeAgent(agent: any) {
  return { id: agent.id, kind: agent.kind, description: agent.description, status: agent.status, category: agent.metadata?.category ?? "other", cost: agent.metadata?.cost ?? "CHEAP", useWhen: agent.metadata?.useWhen ?? [], avoidWhen: agent.metadata?.avoidWhen ?? [], triggers: agent.metadata?.triggers ?? [], defaults: agent.defaults };
}

export async function pamRegistryFacadeService(ctx: ServiceContext, params: PamRegistryFacadeParams): Promise<PamFacadeToolResult> {
  const kind = params.kind ?? "agent";
  if (params.action === "reload") {
    const result = await reloadTypedRegistryService(ctx, params);
    return { content: [{ type: "text", text: `Registry reloaded: agents=${result.agents.length} prompts=${result.prompts.length} policies=${result.policies.length} errors=${result.errors.length}` }], details: result };
  }
  if (params.action === "route") {
    const agents = (await listTypedRegistryAgentsService(ctx)).map(routeAgent);
    return { content: [{ type: "text", text: agents.length ? agents.map(a => `${a.id} kind=${a.kind} category=${a.category} cost=${a.cost} — ${a.description}`).join("\n") : "No typed PAM agent definitions." }], details: { agents } };
  }
  if (params.action === "list") {
    const result = kind === "prompt" ? await listTypedRegistryPromptsService(ctx) : kind === "policy" ? await listTypedRegistryPoliciesService(ctx) : await listTypedRegistryAgentsService(ctx);
    return { content: [{ type: "text", text: result.length ? result.map((item: any) => `${item.id}${item.kind ? ` kind=${item.kind}` : ""}${item.status ? ` status=${item.status}` : ""}`).join("\n") : `No typed PAM ${kind} definitions.` }], details: { [kind === "prompt" ? "prompts" : kind === "policy" ? "policies" : "agents"]: result } };
  }
  if (params.action === "show") {
    if (!params.id) throw new Error("pam_registry action 'show' requires id");
    const result = kind === "prompt" ? await showTypedRegistryPromptService(ctx, params.id) : kind === "policy" ? await showTypedRegistryPolicyService(ctx, params.id) : await showTypedRegistryAgentService(ctx, params.id);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
  }
  if (params.action === "validate") {
    if (!params.sourcePath) throw new Error("pam_registry action 'validate' requires sourcePath");
    const result = await validateTypedRegistryDefinitionService(ctx, params.sourcePath);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
  }
  throw new Error(`Unsupported pam_registry action: ${params.action}`);
}
