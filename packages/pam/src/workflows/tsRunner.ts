import ts from "typescript";
import { createFlow } from "../flow";
import type { ServiceContext } from "../services";
import { buildPamWorkflowPreview } from "./preview";
import type { PamAdhocWorkflowContext, PamWorkflowRunResult } from "./types";

export interface RunPamWorkflowOptions { input?: unknown; timeoutMs?: number; workflowId?: string }

function compileRunnable(source: string): string {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const rewritten = js.replace(/export\s+default\s+async\s+function\s+([A-Za-z_$][\w$]*)?\s*\(/, "async function __pam_workflow(");
  if (rewritten === js) throw new Error("Workflow source must export default async function run(ctx).");
  return `${rewritten}\nreturn __pam_workflow;`;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs?: number): Promise<T> {
  if (!timeoutMs) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(`Workflow timed out after ${timeoutMs}ms`)), timeoutMs); })
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

export async function runPamWorkflowTypeScript(ctx: ServiceContext, source: string, options: RunPamWorkflowOptions = {}): Promise<PamWorkflowRunResult> {
  const preview = await buildPamWorkflowPreview(ctx, source);
  if (!preview.validation.ok) return { status: "failed", preview, error: "Workflow validation failed." };
  if (preview.missingAgents.length) return { status: "failed", preview, error: `Workflow references missing agents: ${preview.missingAgents.join(", ")}` };

  await ctx.store.record("pam.workflow.ephemeral.validated", [{ sourceHash: preview.sourceHash, agents: preview.agents, flowShape: preview.flowShape, validation: preview.validation }], { inputs: [{ workflowId: options.workflowId }] });
  try {
    const factory = new Function(compileRunnable(source)) as () => (ctx: PamAdhocWorkflowContext) => Promise<unknown>;
    const run = factory();
    const workflowContext: PamAdhocWorkflowContext = Object.freeze({ input: options.input ?? {}, flow: createFlow({ store: ctx.store }), workflowId: options.workflowId, sourceHash: preview.sourceHash, metadata: Object.freeze({ validation: preview.validation }) });
    const output = await withTimeout(Promise.resolve(run(workflowContext)), options.timeoutMs);
    const any = output as any;
    const rawStatus = typeof any?.status === "string" ? any.status : "succeeded";
    const status = rawStatus === "output_invalid" && /timeout/i.test(`${any?.error?.kind ?? ""} ${any?.error?.message ?? ""}`) ? "timeout" : rawStatus;
    await ctx.store.record("pam.workflow.ephemeral.completed", [{ sourceHash: preview.sourceHash, status }], { inputs: [{ workflowId: options.workflowId }] });
    return { status, output: output as any, preview, runId: any?.runId, invocationId: any?.invocationId, taskId: any?.taskId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await ctx.store.record("pam.workflow.ephemeral.failed", [{ sourceHash: preview.sourceHash, error: message }], { inputs: [{ workflowId: options.workflowId }] });
    return { status: message.includes("timed out") ? "timeout" : "failed", preview, error: message };
  }
}
