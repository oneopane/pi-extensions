#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../../store";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { DetachedQueueOwner } from "../executor/queueOwner";
import { InvocationRunner, type PreparedInvocation } from "./invocationRunner";
import type { BackgroundInvocation, PamCallAgentResult, PamProcessJobRef } from "../../types";

export interface BackgroundInvocationRunnerConfig {
  storeRoot: string;
  cwd: string;
  backgroundId: string;
  prepared: PreparedInvocation;
  handoffOnly?: boolean;
  processJobRef?: PamProcessJobRef;
}

async function writeResult(store: MeshStore, backgroundId: string, result: PamCallAgentResult): Promise<string> {
  const dir = join(store.dir, "background-invocations", "results");
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${backgroundId}.json`);
  await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
  return path;
}

export async function runBackgroundInvocation(config: BackgroundInvocationRunnerConfig): Promise<BackgroundInvocation> {
  const store = new MeshStore(config.storeRoot, config.cwd);
  const repo = new RuntimeRepo(store);
  const runnerId = `detached-${randomUUID()}`;
  const runnerStartedAt = new Date().toISOString();
  const handoffOnly = config.handoffOnly ?? process.env.PAM_BACKGROUND_HANDOFF_ONLY === "1";
  const processJobRef = config.processJobRef ? { ...config.processJobRef, pid: config.processJobRef.pid ?? process.pid, state: config.processJobRef.state ?? "running", alive: config.processJobRef.alive ?? true } : undefined;
  await repo.updateBackgroundInvocation(config.backgroundId, { status: "running", pid: process.pid, runnerId, runnerKind: "detached", runnerPid: process.pid, runnerPpid: process.ppid, runnerHostname: hostname(), runnerStartedAt, lastHeartbeatAt: runnerStartedAt, processJobRef });
  const heartbeat = setInterval(() => {
    void repo.updateBackgroundInvocation(config.backgroundId, { lastHeartbeatAt: new Date().toISOString(), processJobRef }).catch(() => undefined);
  }, Number(process.env.PAM_BACKGROUND_HEARTBEAT_MS ?? "2000"));
  heartbeat.unref?.();
  await store.record("pam.background_invocation.started", [{ backgroundId: config.backgroundId, invocationId: config.prepared.invocationId, runId: config.prepared.task.runId, taskId: config.prepared.task.taskId, agentId: config.prepared.agent.agentId, pid: process.pid, runnerId, runnerKind: "detached", runnerPid: process.pid, runnerPpid: process.ppid, runnerHostname: hostname(), runnerStartedAt, processJobRef }], { runId: config.prepared.task.runId, inputs: [{ backgroundId: config.backgroundId }], causality: { runId: config.prepared.task.runId, taskId: config.prepared.task.taskId } });
  try {
    const runner = new InvocationRunner(store);
    const outcome = await runner.executePreparedInvocation(config.prepared);
    const finalized = await runner.finalizePreparedInvocation(config.prepared, outcome);
    const result = { ...finalized, processJobRef };
    const resultRef = await writeResult(store, config.backgroundId, result);
    const handoffPath = await DetachedQueueOwner.writeHandoff(store, { schemaVersion: "1.0.0", handoffType: "completed", backgroundId: config.backgroundId, resultRef, result });
    if (handoffOnly) {
      await store.record("pam.background_invocation.handoff_ready", [{ backgroundId: config.backgroundId, handoffPath, resultRef, processJobRef }], { runId: result.runId, inputs: [{ backgroundId: config.backgroundId }], causality: { runId: result.runId, taskId: result.taskId } });
      return await repo.updateBackgroundInvocation(config.backgroundId, { resultRef, eventsPath: handoffPath, processJobRef, exitCode: result.status === "succeeded" ? 0 : 1, exitSignal: null });
    }
    return await DetachedQueueOwner.finalizeFromHandoff(store, handoffPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const handoffPath = await DetachedQueueOwner.writeHandoff(store, { schemaVersion: "1.0.0", handoffType: "failed", backgroundId: config.backgroundId, prepared: config.prepared, error: message });
    if (handoffOnly) {
      await store.record("pam.background_invocation.handoff_ready", [{ backgroundId: config.backgroundId, handoffPath, error: message, processJobRef }], { runId: config.prepared.task.runId, inputs: [{ backgroundId: config.backgroundId }], causality: { runId: config.prepared.task.runId, taskId: config.prepared.task.taskId } });
      return await repo.updateBackgroundInvocation(config.backgroundId, { eventsPath: handoffPath, error: message, processJobRef, exitCode: 1, exitSignal: null });
    }
    return await DetachedQueueOwner.finalizeFromHandoff(store, handoffPath);
  } finally {
    clearInterval(heartbeat);
  }
}

async function main() {
  const configPath = process.argv[2];
  if (!configPath) throw new Error("Usage: backgroundInvocationRunner <config.json>");
  const config = JSON.parse(await readFile(configPath, "utf8")) as BackgroundInvocationRunnerConfig;
  await runBackgroundInvocation(config);
}

if ((import.meta as any).main) {
  main().catch(error => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  });
}
