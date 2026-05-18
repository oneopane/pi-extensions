import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { BackgroundInvocation, BackgroundInvocationStatus, MeshTask, PamCallAgentResult } from "../../types";
import type { MeshStore } from "../../store";
import { RuntimeRepo } from "../storage/runtimeRepo";

const TERMINAL = new Set<BackgroundInvocationStatus>(["succeeded", "failed", "blocked", "cancelled"]);

export interface BackgroundReconcileOptions {
  now?: string;
  staleMs?: number;
  queuedStaleMs?: number;
  checkPid?: (pid: number) => boolean;
}

export interface BackgroundReconcileResult {
  background: BackgroundInvocation;
  changed: boolean;
  reason?: string;
}

function terminalFromTask(status?: MeshTask["status"]): BackgroundInvocationStatus | undefined {
  return status && TERMINAL.has(status as BackgroundInvocationStatus) ? status as BackgroundInvocationStatus : undefined;
}

function terminalFromCallResult(result: PamCallAgentResult): BackgroundInvocationStatus {
  return result.status === "succeeded" ? "succeeded" : result.status === "blocked" ? "blocked" : result.status === "cancelled" ? "cancelled" : "failed";
}

async function readResult(path: string): Promise<PamCallAgentResult | undefined> {
  if (!existsSync(path)) return undefined;
  return JSON.parse(await readFile(path, "utf8")) as PamCallAgentResult;
}

function defaultPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error: any) { return error?.code === "EPERM"; }
}

function ageMs(timestamp: string | undefined, nowMs: number): number {
  const t = timestamp ? Date.parse(timestamp) : Number.NaN;
  return Number.isFinite(t) ? nowMs - t : Number.POSITIVE_INFINITY;
}

async function failBackground(repo: RuntimeRepo, background: BackgroundInvocation, error: string): Promise<BackgroundInvocation> {
  await repo.finalizeTask(background.taskId, "failed", { error }).catch(() => undefined);
  await repo.finalizeInvocation(background.invocationId, "failed", { error, manifestRef: background.manifestRef, result: { error, manifestRef: background.manifestRef } as any }).catch(() => undefined);
  return repo.updateBackgroundInvocation(background.backgroundId, { status: "failed", error });
}

export async function reconcileBackgroundInvocation(store: MeshStore, background: BackgroundInvocation, options: BackgroundReconcileOptions = {}): Promise<BackgroundReconcileResult> {
  if (TERMINAL.has(background.status)) return { background, changed: false };
  const repo = new RuntimeRepo(store);
  const staleMs = options.staleMs ?? 30_000;
  const queuedStaleMs = options.queuedStaleMs ?? staleMs;
  const now = options.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const pidAlive = options.checkPid ?? defaultPidAlive;

  if (background.resultRef) {
    const result = await readResult(background.resultRef).catch(() => undefined);
    if (result) {
      const status = terminalFromCallResult(result);
      const updated = await repo.updateBackgroundInvocation(background.backgroundId, { status, session: result.session, manifestRef: result.manifestRef, error: result.redactedLogs?.stderrExcerpt });
      return { background: updated, changed: true, reason: "resultRef-terminal" };
    }
  }

  const [task, invocation] = await Promise.all([repo.getTask(background.taskId), repo.getInvocation(background.invocationId)]);
  const taskTerminal = terminalFromTask(task?.status);
  const invocationTerminal = invocation?.status && TERMINAL.has(invocation.status as BackgroundInvocationStatus) ? invocation.status as BackgroundInvocationStatus : undefined;
  const terminal = taskTerminal ?? invocationTerminal;
  if (terminal) {
    const updated = await repo.updateBackgroundInvocation(background.backgroundId, { status: terminal, session: invocation?.session ?? background.session, manifestRef: invocation?.manifestRef ?? background.manifestRef, error: task?.error ?? invocation?.error ?? background.error });
    return { background: updated, changed: true, reason: "durable-terminal" };
  }

  if (background.status === "queued" && !background.pid && ageMs(background.updatedAt, nowMs) > queuedStaleMs) {
    const error = `Background invocation ${background.backgroundId} never started within ${queuedStaleMs}ms`;
    return { background: await failBackground(repo, background, error), changed: true, reason: "queued-stale" };
  }

  const heartbeatAge = ageMs(background.lastHeartbeatAt ?? background.runnerStartedAt ?? background.updatedAt, nowMs);
  const runnerPid = background.runnerPid ?? background.pid;
  if (background.status === "running" && heartbeatAge > staleMs) {
    if (!runnerPid || !pidAlive(runnerPid)) {
      const error = runnerPid
        ? `Background runner pid ${runnerPid} for ${background.backgroundId} is no longer alive after ${heartbeatAge}ms without heartbeat`
        : `Background invocation ${background.backgroundId} has no runner pid and no heartbeat for ${heartbeatAge}ms`;
      return { background: await failBackground(repo, background, error), changed: true, reason: "runner-dead" };
    }
  }

  return { background, changed: false };
}
