import { compileNaturalWorkflow, type NaturalWorkflowCompileResult } from "../workflows/naturalCompiler";
import { buildPamWorkflowPreview } from "../workflows/preview";
import { createWorkflowCompositeDraft } from "../workflows/draftComposite";
import { runPamWorkflowTypeScript } from "../workflows/tsRunner";
import type { ServiceContext } from "../services";
import type { PamFacadeToolResult, PamFlowParams } from "./types";

type PamFlowFacadeParams = PamFlowParams & { mockSource?: string; previewHash?: string; sourceHash?: string };

function text(previewOrRun: any): string {
  if (previewOrRun.preview) {
    const run = previewOrRun;
    return `PAM flow ${run.status}${run.error ? `: ${run.error}` : ""}\nagents=${run.preview.agents.join(",") || "none"} shape=${run.preview.flowShape.join("→") || "unknown"}`;
  }
  const p = previewOrRun;
  return `PAM flow preview ${p.ok ? "ok" : "has issues"}\nagents=${p.agents.join(",") || "none"} shape=${p.flowShape.join("→") || "unknown"}${p.warnings.length ? `\nwarnings=${p.warnings.length}` : ""}${p.validation.diagnostics.length ? `\ndiagnostics=${p.validation.diagnostics.length}` : ""}`;
}

function compileFailedResult(compiled: NaturalWorkflowCompileResult, action: string): PamFacadeToolResult {
  const message = compiled.diagnostics.map(diagnostic => diagnostic.message).join("; ") || "Natural workflow compilation failed.";
  return { content: [{ type: "text", text: `PAM flow ${action} failed: ${message}` }], details: { status: "failed", compiler: compiled, diagnostics: compiled.diagnostics } };
}

async function sourceFor(ctx: ServiceContext, params: PamFlowFacadeParams): Promise<{ source: string; compiler?: NaturalWorkflowCompileResult; failure?: PamFacadeToolResult }> {
  if (params.mode === "typescript") return { source: params.spec };
  const compiled = await compileNaturalWorkflow(ctx, params.spec, { mockSource: params.mockSource });
  if (!compiled.source) return { source: "", compiler: compiled, failure: compileFailedResult(compiled, params.action) };
  return { source: compiled.source, compiler: compiled };
}

function naturalRunNeedsPreview(params: PamFlowFacadeParams): boolean {
  return params.mode === "natural" && params.action === "run" && params.approval !== "allow-ephemeral" && !params.previewHash && !params.sourceHash;
}

function previewRequiredResult(): PamFacadeToolResult {
  const error = "Natural workflow run requires a validated preview first. Run pam_flow with action=preview, then retry with approval=allow-ephemeral or the returned sourceHash as previewHash.";
  return { content: [{ type: "text", text: `PAM flow run blocked: ${error}` }], details: { status: "blocked", error, requiredAction: "preview" } };
}

export async function pamFlowFacadeService(ctx: ServiceContext, params: PamFlowFacadeParams): Promise<PamFacadeToolResult> {
  if (naturalRunNeedsPreview(params)) return previewRequiredResult();
  const resolved = await sourceFor(ctx, params);
  if (resolved.failure) return resolved.failure;
  const source = resolved.source;

  if (params.action === "draft") {
    const result = await createWorkflowCompositeDraft(ctx, { source, name: params.name, description: `Generated PAM workflow draft from ${params.mode} spec`, saveToRegistry: true });
    return { content: [{ type: "text", text: result.ok ? `PAM flow draft created: ${result.revision.revisionId} agent=${result.revision.agentId} status=${result.revision.status} approval=required` : `PAM flow draft validation failed: ${result.validation.diagnostics.length} diagnostic(s)` }], details: { ...result, compiler: resolved.compiler } };
  }
  if (params.action === "preview") {
    const preview = await buildPamWorkflowPreview(ctx, source);
    return { content: [{ type: "text", text: text(preview) }], details: { ...preview, source, compiler: resolved.compiler } };
  }
  if (params.action === "run") {
    const marker = params.previewHash ?? params.sourceHash;
    if (params.mode === "natural" && marker) {
      const preview = await buildPamWorkflowPreview(ctx, source);
      if (preview.sourceHash !== marker) {
        const error = `Natural workflow previewHash mismatch: expected ${marker}, got ${preview.sourceHash}. Preview again before running.`;
        return { content: [{ type: "text", text: `PAM flow run blocked: ${error}` }], details: { status: "blocked", error, preview, compiler: resolved.compiler } };
      }
    }
    const result = await runPamWorkflowTypeScript(ctx, source, { input: params.input, timeoutMs: params.timeoutMs, workflowId: params.name });
    return { content: [{ type: "text", text: text(result) }], details: { ...result, compiler: resolved.compiler } };
  }
  throw new Error(`Unsupported pam_flow action: ${params.action}`);
}
