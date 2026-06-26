import { installStarterPackService, listStarterPacksService, listTypedRegistryAgentsService, listTypedRegistryPoliciesService, listTypedRegistryPromptsService, reloadTypedRegistryService, showTypedRegistryAgentService, showTypedRegistryPolicyService, showTypedRegistryPromptService, validateTypedRegistryDefinitionService, type ServiceContext } from "../services";
import { compactRegistryText, normalizeRegistryContract } from "./contracts";
import type { PamFacadeToolResult } from "./types";

export type PamRegistryFacadeParams = {
  action: "reload" | "route" | "list" | "show" | "validate" | "list-starter-packs" | "install-starter-pack";
  kind?: "agent" | "composite" | "prompt" | "policy" | "workflow" | "starter-pack";
  id?: string;
  sourcePath?: string;
  cwd?: string;
  projectRoot?: string;
  globalRoot?: string;
  packId?: string;
  overwrite?: boolean;
};

function routeAgent(agent: any) {
  return { id: agent.id, kind: agent.kind, description: agent.description, status: agent.status, category: agent.metadata?.category ?? "other", cost: agent.metadata?.cost ?? "CHEAP", useWhen: agent.metadata?.useWhen ?? [], avoidWhen: agent.metadata?.avoidWhen ?? [], triggers: agent.metadata?.triggers ?? [], defaults: agent.defaults };
}

function envelope(action: string, kind: string, result: unknown): PamFacadeToolResult {
  const details = normalizeRegistryContract(action, kind, result);
  return { content: [{ type: "text", text: compactRegistryText(details) }], details };
}

function issueResult(code: string, message: string): { errors: Array<{ severity: "error"; code: string; message: string }> } {
  return { errors: [{ severity: "error", code, message }] };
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
    if (!params.id) return envelope("show", kind, issueResult("missing-id", "pam_registry_compact action 'show' requires id."));
    try {
      const result = kind === "prompt" ? await showTypedRegistryPromptService(ctx, params.id) : kind === "policy" ? await showTypedRegistryPolicyService(ctx, params.id) : await showTypedRegistryAgentService(ctx, params.id);
      return envelope("show", kind, result);
    } catch (error) {
      return envelope("show", kind, issueResult("unknown-definition", error instanceof Error ? error.message : String(error)));
    }
  }
  if (params.action === "validate") {
    if (!params.sourcePath) return envelope("validate", kind, issueResult("missing-source-path", "pam_registry_compact action 'validate' requires sourcePath."));
    const result = await validateTypedRegistryDefinitionService(ctx, params.sourcePath);
    return envelope("validate", kind, result);
  }
  if (params.action === "list-starter-packs") {
    const result = await listStarterPacksService();
    return envelope("list-starter-packs", "starter-pack", result);
  }
  if (params.action === "install-starter-pack") {
    const packId = params.packId ?? params.id;
    if (!packId) return envelope("install-starter-pack", "starter-pack", issueResult("missing-pack-id", "pam_registry_compact action 'install-starter-pack' requires packId."));
    const result = await installStarterPackService(ctx, { packId, projectRoot: params.projectRoot ?? params.cwd, overwrite: params.overwrite });
    return envelope("install-starter-pack", "starter-pack", result);
  }
  throw new Error(`Unsupported pam_registry action: ${params.action}`);
}
