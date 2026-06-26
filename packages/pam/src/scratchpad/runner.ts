import ts from "typescript";
import { createFlow } from "../flow";
import { executionLogForContext, type ServiceContext } from "../services";
import type { Json } from "../types";
import { createPamScratchpadContext } from "./context";
import { buildPamScratchpadPreview } from "./preview";
import { PAM_SCRATCHPAD_CONTRACT_VERSION, type PamScratchpadContext, type PamScratchpadRunOptions, type PamScratchpadRunResult, type PamScratchpadStatus } from "./types";

const TERMINAL_STATUSES = new Set(["succeeded", "failed", "blocked", "timeout", "cancelled", "output_invalid"]);

function compileRunnable(source: string): string {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const rewritten = js.replace(/export\s+default\s+async\s+function\s+run\s*\(/, "async function __pam_scratchpad_run(");
  if (rewritten === js) throw new Error("Scratchpad source must export default async function run(ctx).");
  return `${rewritten}\nreturn __pam_scratchpad_run;`;
}

function jsonSafe(value: unknown): Json {
  if (value === undefined) return null;
  try { return JSON.parse(JSON.stringify(value)) as Json; }
  catch { return JSON.parse(JSON.stringify({ unserializable: true, preview: String(value) })) as Json; }
}

function statusFromOutput(output: unknown): PamScratchpadStatus {
  const raw = output && typeof output === "object" && typeof (output as any).status === "string" ? (output as any).status : "succeeded";
  const errorText = output && typeof output === "object" ? `${(output as any).error?.kind ?? ""} ${(output as any).error?.message ?? ""}` : "";
  if (raw === "output_invalid" && /timeout/i.test(errorText)) return "timeout";
  return TERMINAL_STATUSES.has(raw) ? raw as PamScratchpadStatus : "succeeded";
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs?: number): Promise<T> {
  if (!timeoutMs) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(`Scratchpad timed out after ${timeoutMs}ms`)), timeoutMs); })
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

function emptyRunResult(preview: Awaited<ReturnType<typeof buildPamScratchpadPreview>>, status: PamScratchpadStatus, error: string): PamScratchpadRunResult {
  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    status,
    sourceHash: preview.sourceHash,
    preview,
    observationRefs: [],
    evidenceRefs: [],
    childInvocationRefs: [],
    inlineAgentRefs: [],
    phases: [],
    logs: [],
    error
  };
}

export async function runPamScratchpad(ctx: ServiceContext, source: string, options: PamScratchpadRunOptions = {}): Promise<PamScratchpadRunResult> {
  const preview = await buildPamScratchpadPreview(ctx, source, { policy: options.policy });
  if (!preview.validation.ok) return emptyRunResult(preview, "failed", "Scratchpad validation failed.");
  if (preview.missingAgents.length) return emptyRunResult(preview, "failed", `Scratchpad references missing agents: ${preview.missingAgents.join(", ")}`);
  if (options.previewHash && options.previewHash !== preview.sourceHash) return emptyRunResult(preview, "blocked", `Scratchpad previewHash mismatch: expected ${options.previewHash}, got ${preview.sourceHash}. Preview again before running.`);

  const executionLog = executionLogForContext(ctx);
  const programInput = { name: options.name, input: jsonSafe(options.input ?? {}), sourceHash: preview.sourceHash, policy: options.policy ?? "read-only" } as Json;
  const flow = createFlow({ store: ctx.store, executionLog, programId: "pam.scratchpad", programInput, terminalMode: "external" });
  const programRunId = flow.flowId;
  let terminalEmitted = false;
  const appendTerminal = async (status: PamScratchpadStatus, output?: unknown, error?: string) => {
    if (terminalEmitted) return;
    terminalEmitted = true;
    if (status === "succeeded") {
      await executionLog.append("pam.program_run.completed", { programRunId, output: { status, value: jsonSafe(output) } } as Json, { eventId: `${programRunId}:scratchpad.completed`, causality: { programRunId } });
      return;
    }
    if (status === "cancelled") {
      await executionLog.append("pam.program_run.cancelled", { programRunId, reason: error ?? "Scratchpad cancelled" } as Json, { eventId: `${programRunId}:scratchpad.cancelled`, causality: { programRunId } });
      return;
    }
    await executionLog.append("pam.program_run.failed", { programRunId, status, error: error ?? status, output: output === undefined ? undefined : jsonSafe(output) } as Json, { eventId: `${programRunId}:scratchpad.failed`, causality: { programRunId } });
  };

  await executionLog.append("pam.program_run.started", { programRunId, programId: "pam.scratchpad", input: programInput } as Json, { eventId: `${programRunId}:program_run.started`, causality: { programRunId } });

  const { scratchpadContext, state } = createPamScratchpadContext(options.input ?? {}, flow, { sourceHash: preview.sourceHash, policy: options.policy, store: ctx.store });
  try {
    const factory = new Function(compileRunnable(source)) as () => (ctx: PamScratchpadContext) => Promise<unknown>;
    const run = factory();
    const output = await withTimeout(Promise.resolve(run(scratchpadContext)), options.timeoutMs);
    const status = statusFromOutput(output);
    await appendTerminal(status, output, status === "succeeded" ? undefined : (output as any)?.error?.message ?? (output as any)?.error ?? status);
    return {
      contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
      status,
      sourceHash: preview.sourceHash,
      programRunId,
      output,
      preview,
      observationRefs: [...state.observationRefs],
      evidenceRefs: [...state.evidenceRefs],
      childInvocationRefs: [...state.childInvocationRefs],
      inlineAgentRefs: [...state.inlineAgentRefs],
      phases: [...state.phases],
      logs: [...state.logs],
      error: status === "succeeded" ? undefined : String((output as any)?.error?.message ?? (output as any)?.error ?? status)
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status: PamScratchpadStatus = /timed out/i.test(message) ? "timeout" : /cancel/i.test(message) ? "cancelled" : "failed";
    await appendTerminal(status, undefined, message);
    return {
      contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
      status,
      sourceHash: preview.sourceHash,
      programRunId,
      preview,
      observationRefs: [...state.observationRefs],
      evidenceRefs: [...state.evidenceRefs],
      childInvocationRefs: [...state.childInvocationRefs],
      inlineAgentRefs: [...state.inlineAgentRefs],
      phases: [...state.phases],
      logs: [...state.logs],
      error: message
    };
  }
}
