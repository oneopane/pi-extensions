import { compileNaturalWorkflow, type NaturalWorkflowCompileResult } from "../workflows/naturalCompiler";
import { buildPamWorkflowPreview } from "../workflows/preview";
import { createWorkflowCompositeDraft } from "../workflows/draftComposite";
import { runPamWorkflowTypeScript } from "../workflows/tsRunner";
import type { ServiceContext } from "../services";
import { compactIssue, compactNextSteps, PAM_COMPACT_CONTRACT_VERSION } from "./contracts";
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

function decorateDetails(details: any): any {
  const issues = [...(Array.isArray(details.issues) ? details.issues : [])];
  for (const diagnostic of details.diagnostics ?? details.validation?.diagnostics ?? []) {
    if (diagnostic.severity === "error" || diagnostic.severity === "warning") issues.push(compactIssue(diagnostic.severity, diagnostic.code ?? "workflow-diagnostic", diagnostic.message ?? "Workflow diagnostic", { details: diagnostic }));
  }
  if (details.error) issues.push(compactIssue("error", "workflow-error", String(details.error)));
  const next = compactNextSteps(details.next ?? (details.requiredAction === "preview" ? [{ tool: "pam_flow", action: "preview", description: "Preview and validate the generated workflow before running." }] : []));
  return { ...details, issues, next };
}

function envelope(textValue: string, details: any, action: PamFlowParams["action"]): PamFacadeToolResult {
  const decorated = decorateDetails({ contractVersion: PAM_COMPACT_CONTRACT_VERSION, tool: "pam_flow", action, ...details });
  return { content: [{ type: "text", text: textValue }], details: decorated };
}

function compileFailedResult(compiled: NaturalWorkflowCompileResult, action: PamFlowParams["action"]): PamFacadeToolResult {
  const message = compiled.diagnostics.map(diagnostic => diagnostic.message).join("; ") || "Natural workflow compilation failed.";
  return envelope(`PAM flow ${action} failed: ${message}`, { status: "failed", compiler: compiled, diagnostics: compiled.diagnostics }, action);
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
  return envelope(`PAM flow run blocked: ${error}`, { status: "blocked", error, requiredAction: "preview" }, "run");
}

export async function pamFlowFacadeService(ctx: ServiceContext, params: PamFlowFacadeParams): Promise<PamFacadeToolResult> {
  if (naturalRunNeedsPreview(params)) return previewRequiredResult();
  const resolved = await sourceFor(ctx, params);
  if (resolved.failure) return resolved.failure;
  const source = resolved.source;

  if (params.action === "draft") {
    const result = await createWorkflowCompositeDraft(ctx, { source, name: params.name, description: `Generated PAM workflow draft from ${params.mode} spec`, saveToRegistry: true });
    return envelope(result.ok ? `PAM flow draft created: ${result.revision.revisionId} agent=${result.revision.agentId} status=${result.revision.status} approval=required` : `PAM flow draft validation failed: ${result.validation.diagnostics.length} diagnostic(s)`, { ...result, compiler: resolved.compiler }, "draft");
  }
  if (params.action === "preview") {
    const preview = await buildPamWorkflowPreview(ctx, source);
    return envelope(text(preview), { ...preview, source, compiler: resolved.compiler }, "preview");
  }
  if (params.action === "run") {
    const marker = params.previewHash ?? params.sourceHash;
    if (params.mode === "natural" && marker) {
      const preview = await buildPamWorkflowPreview(ctx, source);
      if (preview.sourceHash !== marker) {
        const error = `Natural workflow previewHash mismatch: expected ${marker}, got ${preview.sourceHash}. Preview again before running.`;
        return envelope(`PAM flow run blocked: ${error}`, { status: "blocked", error, preview, compiler: resolved.compiler }, "run");
      }
    }
    const result = await runPamWorkflowTypeScript(ctx, source, { input: params.input, timeoutMs: params.timeoutMs, workflowId: params.name });
    return envelope(text(result), { ...result, compiler: resolved.compiler }, "run");
  }
  throw new Error(`Unsupported pam_flow action: ${params.action}`);
}
