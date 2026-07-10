import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";
import { createFlow } from "../flow";
import { executionLogForContext, type ServiceContext } from "../services";
import type { Json } from "../types";
import { createPamScratchpadContext } from "./context";
import { resolveScratchpadPolicy } from "./policy";
import { buildPamScratchpadPreview } from "./preview";
import { PAM_SCRATCHPAD_CONTRACT_VERSION, type PamScratchpadContext, type PamScratchpadContextState, type PamScratchpadProgressEvent, type PamScratchpadRunOptions, type PamScratchpadRunResult, type PamScratchpadStatus } from "./types";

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

async function writeScratchpadResult(ctx: ServiceContext, programRunId: string, result: Record<string, unknown>): Promise<string | undefined> {
  try {
    const dir = join(ctx.store.dir, "scratchpads", "results");
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${programRunId}.json`);
    await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    return path;
  } catch {
    return undefined;
  }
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

function markCurrentPhaseTerminal(state: PamScratchpadContextState, status: PamScratchpadStatus): void {
  if (state.currentPhase?.status === "running") state.currentPhase.status = status === "succeeded" ? "succeeded" : status;
}

function stateSnapshotFields(preview: Awaited<ReturnType<typeof buildPamScratchpadPreview>>, state: PamScratchpadContextState) {
  return {
    preview,
    observationRefs: [...state.observationRefs],
    evidenceRefs: [...state.evidenceRefs],
    childInvocationRefs: [...state.childInvocationRefs],
    inlineAgentRefs: [...state.inlineAgentRefs],
    phases: [...state.phases],
    logs: [...state.logs]
  };
}

function storedRunResult(preview: Awaited<ReturnType<typeof buildPamScratchpadPreview>>, state: PamScratchpadContextState, programRunId: string, status: PamScratchpadStatus, options: { output?: unknown; error?: string } = {}): Record<string, unknown> {
  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    status,
    sourceHash: preview.sourceHash,
    programRunId,
    ...stateSnapshotFields(preview, state),
    output: options.output === undefined ? undefined : jsonSafe(options.output),
    error: options.error
  };
}

function progressEvent(preview: Awaited<ReturnType<typeof buildPamScratchpadPreview>>, state: PamScratchpadContextState, programRunId: string, status: PamScratchpadProgressEvent["status"], options: { output?: unknown; resultRef?: string; error?: string; final?: boolean } = {}): PamScratchpadProgressEvent {
  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    action: "run",
    partial: true,
    final: options.final,
    status,
    sourceHash: preview.sourceHash,
    programRunId,
    output: options.output,
    resultRef: options.resultRef,
    preview,
    observationRefs: [...state.observationRefs],
    evidenceRefs: [...state.evidenceRefs],
    childInvocationRefs: [...state.childInvocationRefs],
    inlineAgentRefs: [...state.inlineAgentRefs],
    phases: [...state.phases],
    logs: [...state.logs],
    error: options.error
  };
}

export async function runPamScratchpad(ctx: ServiceContext, source: string, options: PamScratchpadRunOptions = {}): Promise<PamScratchpadRunResult> {
  const preview = await buildPamScratchpadPreview(ctx, source, { policy: options.policy, mode: options.mode });
  if (!preview.validation.ok) return emptyRunResult(preview, "failed", "Scratchpad validation failed.");
  if (preview.missingAgents.length) return emptyRunResult(preview, "failed", `Scratchpad references missing agents: ${preview.missingAgents.join(", ")}`);
  if (options.previewHash && options.previewHash !== preview.sourceHash) return emptyRunResult(preview, "blocked", `Scratchpad previewHash mismatch: expected ${options.previewHash}, got ${preview.sourceHash}. Preview again before running.`);

  const executionLog = executionLogForContext(ctx);
  const resolvedPolicy = resolveScratchpadPolicy(options.policy, options.mode, "read-only")!;
  const programInput = { name: options.name, input: jsonSafe(options.input ?? {}), sourceHash: preview.sourceHash, policy: resolvedPolicy } as Json;
  const flow = createFlow({ store: ctx.store, executionLog, programId: "pam.scratchpad", programInput, terminalMode: "external" });
  const programRunId = flow.flowId;
  let terminalEmitted = false;
  const appendTerminal = async (status: PamScratchpadStatus, output?: unknown, error?: string, resultRef?: string) => {
    if (terminalEmitted) return;
    terminalEmitted = true;
    if (status === "succeeded") {
      await executionLog.append("pam.program_run.completed", { programRunId, resultRef, output: { status, value: jsonSafe(output) } } as Json, { eventId: `${programRunId}:scratchpad.completed`, causality: { programRunId } });
      return;
    }
    if (status === "cancelled") {
      await executionLog.append("pam.program_run.cancelled", { programRunId, resultRef, reason: error ?? "Scratchpad cancelled" } as Json, { eventId: `${programRunId}:scratchpad.cancelled`, causality: { programRunId } });
      return;
    }
    await executionLog.append("pam.program_run.failed", { programRunId, resultRef, status, error: error ?? status, output: output === undefined ? undefined : jsonSafe(output) } as Json, { eventId: `${programRunId}:scratchpad.failed`, causality: { programRunId } });
  };

  await executionLog.append("pam.program_run.started", { programRunId, programId: "pam.scratchpad", input: programInput } as Json, { eventId: `${programRunId}:program_run.started`, causality: { programRunId } });

  let emitProgress: (status: PamScratchpadProgressEvent["status"], extra?: { output?: unknown; resultRef?: string; error?: string; final?: boolean }) => Promise<void> = async () => undefined;
  const { scratchpadContext, state } = createPamScratchpadContext(options.input ?? {}, flow, { sourceHash: preview.sourceHash, policy: options.policy, mode: options.mode, store: ctx.store, onStateChange: () => emitProgress("running") });
  let progressQueue = Promise.resolve();
  let lastProgressKey = "";
  emitProgress = async (status, extra = {}) => {
    if (!options.onProgress) return;
    const event = progressEvent(preview, state, programRunId, status, extra);
    const key = JSON.stringify([event.status, event.final, event.observationRefs.length, event.evidenceRefs.length, event.childInvocationRefs.length, event.inlineAgentRefs.length, event.phases.length, event.logs.length, event.resultRef]);
    if (!event.final && key === lastProgressKey) return;
    lastProgressKey = key;
    progressQueue = progressQueue.then(() => Promise.resolve(options.onProgress?.(event)).catch(() => undefined));
    await progressQueue;
  };
  await emitProgress("running");
  try {
    const factory = new Function(compileRunnable(source)) as () => (ctx: PamScratchpadContext) => Promise<unknown>;
    const run = factory();
    const output = await withTimeout(Promise.resolve(run(scratchpadContext)), options.timeoutMs);
    const status = statusFromOutput(output);
    const error = status === "succeeded" ? undefined : String((output as any)?.error?.message ?? (output as any)?.error ?? status);
    markCurrentPhaseTerminal(state, status);
    const snapshot = stateSnapshotFields(preview, state);
    const resultRef = await writeScratchpadResult(ctx, programRunId, storedRunResult(preview, state, programRunId, status, { output, error }));
    await appendTerminal(status, output, error, resultRef);
    await emitProgress(status, { output, error, resultRef, final: true });
    return {
      contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
      status,
      sourceHash: preview.sourceHash,
      programRunId,
      output,
      resultRef,
      ...snapshot,
      error
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status: PamScratchpadStatus = /timed out/i.test(message) ? "timeout" : /cancel/i.test(message) ? "cancelled" : "failed";
    markCurrentPhaseTerminal(state, status);
    const snapshot = stateSnapshotFields(preview, state);
    const resultRef = await writeScratchpadResult(ctx, programRunId, storedRunResult(preview, state, programRunId, status, { error: message }));
    await appendTerminal(status, undefined, message, resultRef);
    await emitProgress(status, { error: message, resultRef, final: true });
    return {
      contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
      status,
      sourceHash: preview.sourceHash,
      programRunId,
      resultRef,
      ...snapshot,
      error: message
    };
  }
}
