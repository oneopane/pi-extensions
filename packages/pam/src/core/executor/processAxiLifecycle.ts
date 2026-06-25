import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { displayPath, readManagedLogTail, runProcessJob, runProcessQuery, type ManagedProcessJobSummary, type ProcessLogTailResult } from "@oneopane/shared/process-axi";
import type { MeshStore } from "../../store";
import type { PamProcessJobRef } from "../../types";

export function pamBackgroundProcessAxiStateDir(store: MeshStore, backgroundId: string): string {
  return join(store.dir, "background-invocations", "process-axi", backgroundId);
}

export function pamBackgroundProcessAxiJobId(backgroundId: string): string {
  return `pam-bg-${backgroundId}`;
}

function pamBackgroundProcessLogPath(stateDir: string, jobId: string): string {
  return join(stateDir, "logs", `${jobId}.log`);
}

export function plannedPamBackgroundProcessJobRef(store: MeshStore, backgroundId: string): PamProcessJobRef {
  const stateDir = pamBackgroundProcessAxiStateDir(store, backgroundId);
  const jobId = pamBackgroundProcessAxiJobId(backgroundId);
  const logPath = pamBackgroundProcessLogPath(stateDir, jobId);
  return { kind: "process-axi", jobId, stateDir, logPath, displayLogPath: displayPath(logPath) };
}

function refFromSummary(job: ManagedProcessJobSummary, stateDir: string): PamProcessJobRef {
  return {
    kind: "process-axi",
    jobId: job.id,
    stateDir,
    logPath: job.logPath,
    displayLogPath: job.displayLogPath,
    pid: job.pid,
    state: job.state,
    alive: job.alive
  };
}

export async function startPamBackgroundProcessJob(store: MeshStore, backgroundId: string, argv: string[]): Promise<PamProcessJobRef> {
  const stateDir = pamBackgroundProcessAxiStateDir(store, backgroundId);
  const jobId = pamBackgroundProcessAxiJobId(backgroundId);
  await mkdir(stateDir, { recursive: true });
  const result = await runProcessJob({ action: "start", jobId, name: jobId, argv, cwd: ".", confirm: true }, { root: store.cwd, stateDir });
  if (!result.job) throw new Error(`process-axi did not return a managed job summary for ${jobId}`);
  return refFromSummary(result.job, stateDir);
}

export async function refreshPamProcessJobRef(ref?: PamProcessJobRef): Promise<PamProcessJobRef | undefined> {
  if (!ref) return undefined;
  try {
    const result = await runProcessQuery({ kind: "managed", limit: 100, full: true }, { stateDir: ref.stateDir });
    if (result.kind !== "managed") return ref;
    const job = result.items.find(item => item.id === ref.jobId);
    return job ? refFromSummary(job, ref.stateDir) : { ...ref, alive: false, state: "stale" };
  } catch {
    return ref;
  }
}

export async function stopPamProcessJob(ref: PamProcessJobRef, signal: NodeJS.Signals = "SIGTERM"): Promise<{ processJobRef: PamProcessJobRef; changed: boolean; message: string }> {
  const result = await runProcessJob({ action: "stop", jobId: ref.jobId, signal, confirm: true }, { stateDir: ref.stateDir });
  const nextRef = result.job ? refFromSummary(result.job, ref.stateDir) : { ...ref, alive: false, state: ref.state ?? "stopped" };
  return { processJobRef: nextRef, changed: result.changed, message: result.message };
}

export function readPamProcessLogTail(ref: PamProcessJobRef, params: { lines?: number; maxChars?: number; full?: boolean } = {}): ProcessLogTailResult {
  return readManagedLogTail({ jobId: ref.jobId, lines: params.lines, maxChars: params.maxChars, full: params.full }, { stateDir: ref.stateDir });
}
