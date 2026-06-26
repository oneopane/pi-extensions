import { buildPamScratchpadPreview, runPamScratchpad } from "../scratchpad";
import type { ServiceContext } from "../services";
import type { PamFacadeToolResult, PamScratchpadParams } from "./types";

function text(result: any): string {
  if (result.preview) {
    const refs = [result.programRunId && `programRun=${result.programRunId}`, result.inlineAgentRefs?.length ? `inlineAgents=${result.inlineAgentRefs.length}` : undefined, result.childInvocationRefs?.length ? `children=${result.childInvocationRefs.length}` : undefined, result.observationRefs?.length ? `observations=${result.observationRefs.length}` : undefined].filter(Boolean).join(" · ");
    return `PAM scratchpad ${result.status}${result.error ? `: ${result.error}` : ""}${refs ? `\n${refs}` : ""}`;
  }
  return `PAM scratchpad preview ${result.ok ? "ok" : "has issues"}\nagents=${result.agents.join(",") || "none"} inline=${result.inlineAgents?.join(",") || "none"} shape=${result.flowShape.join("→") || "none"}${result.warnings.length ? `\nwarnings=${result.warnings.length}` : ""}${result.validation.diagnostics.length ? `\ndiagnostics=${result.validation.diagnostics.length}` : ""}`;
}

export async function pamScratchpadFacadeService(ctx: ServiceContext, params: PamScratchpadParams): Promise<PamFacadeToolResult> {
  if (params.action === "preview") {
    const preview = await buildPamScratchpadPreview(ctx, params.source, { policy: params.policy });
    return { content: [{ type: "text", text: text(preview) }], details: preview };
  }
  if (params.action === "run") {
    const result = await runPamScratchpad(ctx, params.source, { input: params.input, name: params.name, policy: params.policy, timeoutMs: params.timeoutMs, previewHash: params.previewHash });
    return { content: [{ type: "text", text: text(result) }], details: result };
  }
  throw new Error(`Unsupported pam_scratchpad action: ${(params as any).action}`);
}
