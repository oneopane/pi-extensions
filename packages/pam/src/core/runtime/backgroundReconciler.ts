import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentInvocation, BackgroundInvocation, BackgroundInvocationStatus, MeshTask, PamCallAgentResult } from "../../types";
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

function isRecoverable(background: BackgroundInvocation, nowMs: number, staleMs: number, queuedStaleMs: number, pidAlive: (pid: number) => boolean): boolean {
  if (background.status === "queued") return ageMs(background.updatedAt, nowMs) > queuedStaleMs;
  if (background.status !== "running") return false;
  const heartbeatAge = ageMs(background.lastHeartbeatAt ?? background.runnerStartedAt ?? background.updatedAt, nowMs);
  if (heartbeatAge <= staleMs) return false;
  const runnerPid = background.runnerPid ?? background.pid;
  return !runnerPid || !pidAlive(runnerPid);
}

async function writeRecoveredResult(store: MeshStore, background: BackgroundInvocation, result: PamCallAgentResult): Promise<string> {
  const dir = join(store.dir, "background-invocations", "results");
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${background.backgroundId}.recovered.json`);
  await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
  return path;
}

function recoveredResultFrom(background: BackgroundInvocation, task: MeshTask | undefined, invocation: AgentInvocation | undefined, agentRole: string | undefined, status: BackgroundInvocationStatus): PamCallAgentResult {
  const invocationResult = invocation?.result && typeof invocation.result === "object" && !Array.isArray(invocation.result) ? invocation.result as Record<string, any> : {};
  const structuredOutput = invocation?.structuredOutput ?? task?.structuredOutput ?? invocationResult.structuredOutput;
  const error = background.error ?? invocation?.error ?? task?.error ?? invocationResult.error;
  return {
    runId: background.runId,
    taskId: background.taskId,
    agent: agentRole ?? background.agentId,
    status: status as PamCallAgentResult["status"],
    summary: status === "succeeded" ? `PAM background invocation ${background.backgroundId} recovered succeeded result from durable terminal state` : `PAM background invocation ${background.backgroundId} recovered ${status} result from durable terminal state`,
    finalResponse: typeof invocationResult.finalResponse === "string" ? invocationResult.finalResponse : undefined,
    invocationId: background.invocationId,
    session: invocation?.session ?? background.session,
    usage: invocation?.usage,
    activities: invocation?.activities,
    manifestRef: invocation?.manifestRef ?? background.manifestRef,
    structuredOutput,
    evidenceRefs: [`event:task.enqueued:${background.taskId}`, `recovered:background:${background.backgroundId}`],
    redactedLogs: { stderrExcerpt: error },
    backend: "sdk",
    target: "new",
    queuePolicy: "enqueue"
  };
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
    if (!isRecoverable(background, nowMs, staleMs, queuedStaleMs, pidAlive)) return { background, changed: false };
    const agent = await repo.getAgent(background.agentId).catch(() => undefined);
    const recovered = recoveredResultFrom(background, task, invocation, agent?.role, terminal);
    const resultRef = await writeRecoveredResult(store, background, recovered).catch(() => undefined);
    const updated = await repo.updateBackgroundInvocation(background.backgroundId, { status: terminal, resultRef, session: recovered.session, manifestRef: recovered.manifestRef, error: recovered.redactedLogs.stderrExcerpt, exitCode: terminal === "succeeded" ? 0 : 1, exitSignal: null });
    await store.record(terminal === "succeeded" ? "pam.background_invocation.completed" : "pam.background_invocation.failed", [{ backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, status: terminal, resultRef, manifestRef: recovered.manifestRef, recovered: true, ownerMediated: false }], { runId: background.runId, inputs: [{ backgroundId: background.backgroundId, reason: "durable-terminal-recovered" }], causality: { runId: background.runId, taskId: background.taskId } });
    return { background: updated, changed: true, reason: "durable-terminal-recovered" };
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
