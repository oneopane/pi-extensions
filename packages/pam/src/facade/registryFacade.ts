import { listTypedRegistryAgentsService, listTypedRegistryPoliciesService, listTypedRegistryPromptsService, reloadTypedRegistryService, showTypedRegistryAgentService, showTypedRegistryPolicyService, showTypedRegistryPromptService, validateTypedRegistryDefinitionService, type ServiceContext } from "../services";
import { compactRegistryText, normalizeRegistryContract } from "./contracts";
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

function envelope(action: string, kind: string, result: unknown): PamFacadeToolResult {
  const details = normalizeRegistryContract(action, kind, result);
  return { content: [{ type: "text", text: compactRegistryText(details) }], details };
}

export async function pamRegistryFacadeService(ctx: ServiceContext, params: PamRegistryFacadeParams): Promise<PamFacadeToolResult> {
  const kind = params.kind ?? "agent";
  if (params.action === "reload") {
    const result = await reloadTypedRegistryService(ctx, params);
    return envelope("reload", kind, result);
  }
  if (params.action === "route") {
    const agents = (await listTypedRegistryAgentsService(ctx)).map(routeAgent);
    return envelope("route", "agent", { agents });
  }
  if (params.action === "list") {
    const result = kind === "prompt" ? await listTypedRegistryPromptsService(ctx) : kind === "policy" ? await listTypedRegistryPoliciesService(ctx) : await listTypedRegistryAgentsService(ctx);
    return envelope("list", kind, result);
  }
  if (params.action === "show") {
    if (!params.id) throw new Error("pam_registry action 'show' requires id");
    const result = kind === "prompt" ? await showTypedRegistryPromptService(ctx, params.id) : kind === "policy" ? await showTypedRegistryPolicyService(ctx, params.id) : await showTypedRegistryAgentService(ctx, params.id);
    return envelope("show", kind, result);
  }
  if (params.action === "validate") {
    if (!params.sourcePath) throw new Error("pam_registry action 'validate' requires sourcePath");
    const result = await validateTypedRegistryDefinitionService(ctx, params.sourcePath);
    return envelope("validate", kind, result);
  }
  throw new Error(`Unsupported pam_registry action: ${params.action}`);
}
