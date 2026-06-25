import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BackgroundInvocation, PamCallAgentResult, PamSpawnAgentRequest, PamSpawnAgentResult } from "../../types";
import { MeshStore, now } from "../../store";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { InvocationRunner, type PreparedInvocation } from "../runtime/invocationRunner";
import type { ServiceContext } from "../../services/context";
import { plannedPamBackgroundProcessJobRef, startPamBackgroundProcessJob } from "./processAxiLifecycle";

function backgroundRunnerCommand(configPath: string): { command: string; args: string[] } {
  if (process.env.PAM_BACKGROUND_RUNNER_CMD) return { command: process.env.PAM_BACKGROUND_RUNNER_CMD, args: [configPath] };
  const runnerPath = join(dirname(fileURLToPath(import.meta.url)), "..", "runtime", "backgroundInvocationRunner.ts");
  const command = process.versions.bun ? process.execPath : "bun";
  return { command, args: [runnerPath, configPath] };
}

export interface QueueOwnerLeaseRecord { ownerId: string; pid: number; hostname: string; heartbeatAt: string; createdAt: string }
export type DetachedWorkerHandoff = { schemaVersion: "1.0.0"; handoffType: "completed"; backgroundId: string; resultRef: string; result: PamCallAgentResult } | { schemaVersion: "1.0.0"; handoffType: "failed"; backgroundId: string; prepared: PreparedInvocation; error: string };

function queueOwnerLeasePath(store: MeshStore): string { return join(store.dir, "queue-owner.json"); }
function handoffDir(store: MeshStore): string { return join(store.dir, "background-invocations", "handoffs"); }

export async function readQueueOwnerLease(store: MeshStore): Promise<QueueOwnerLeaseRecord | undefined> {
  const raw = await readFile(queueOwnerLeasePath(store), "utf8").catch(() => undefined);
  return raw ? JSON.parse(raw) as QueueOwnerLeaseRecord : undefined;
}

export interface QueueOwnerLeaseOptions { checkPid?: (pid: number) => boolean }

function defaultPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error: any) { return error?.code === "EPERM"; }
}

export class DetachedQueueOwner {
  readonly ownerId: string;
  constructor(private readonly ctx: ServiceContext, ownerId = `queue-owner-${randomUUID()}`, private readonly options: QueueOwnerLeaseOptions = {}) { this.ownerId = ownerId; }

  async heartbeat(): Promise<QueueOwnerLeaseRecord> {
    const existing = await readQueueOwnerLease(this.ctx.store).catch(() => undefined);
    const at = now();
    const lease: QueueOwnerLeaseRecord = { ownerId: this.ownerId, pid: process.pid, hostname: hostname(), createdAt: existing?.ownerId === this.ownerId ? existing.createdAt : at, heartbeatAt: at };
    await mkdir(this.ctx.store.dir, { recursive: true });
    await writeFile(queueOwnerLeasePath(this.ctx.store), `${JSON.stringify(lease, null, 2)}\n`, { mode: 0o600 });
    return lease;
  }

  async assertLeaseFresh(staleMs = Number(process.env.PAM_QUEUE_OWNER_STALE_MS ?? "30000")): Promise<QueueOwnerLeaseRecord> {
    const lease = await readQueueOwnerLease(this.ctx.store);
    if (!lease) return this.heartbeat();
    const age = Date.now() - Date.parse(lease.heartbeatAt);
    const stale = !Number.isFinite(age) || age > staleMs;
    const pidAlive = (this.options.checkPid ?? defaultPidAlive)(lease.pid);
    if (lease.ownerId === this.ownerId || stale || !pidAlive) {
      const takeoverReason = lease.ownerId === this.ownerId ? "refresh" : stale ? "stale" : "dead-pid";
      const next = await this.heartbeat();
      if (takeoverReason !== "refresh") await this.ctx.store.record("pam.queue_owner.lease_taken", [{ previousOwnerId: lease.ownerId, previousPid: lease.pid, ownerId: next.ownerId, pid: next.pid, reason: takeoverReason, previousHeartbeatAt: lease.heartbeatAt, heartbeatAt: next.heartbeatAt }], { inputs: [{ ownerId: next.ownerId, reason: takeoverReason }] });
      return next;
    }
    if (lease.pid !== process.pid) throw new Error(`PAM queue owner lease is held by ${lease.ownerId} pid=${lease.pid}; refusing second owner for ${this.ctx.store.dir}`);
    return this.heartbeat();
  }

  static async writeHandoff(store: MeshStore, handoff: DetachedWorkerHandoff): Promise<string> {
    const dir = handoffDir(store);
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${handoff.backgroundId}.json`);
    await writeFile(path, `${JSON.stringify(handoff, null, 2)}\n`, { mode: 0o600 });
    return path;
  }

  static async finalizeFromHandoff(store: MeshStore, handoffPath: string): Promise<BackgroundInvocation> {
    const handoff = JSON.parse(await readFile(handoffPath, "utf8")) as DetachedWorkerHandoff;
    if (handoff.handoffType === "completed") return this.finalizeCompleted(store, handoff.backgroundId, handoff.result, handoff.resultRef, handoffPath);
    return this.finalizeFailed(store, handoff.backgroundId, handoff.prepared, handoff.error, handoffPath);
  }

  static async finalizeCompleted(store: MeshStore, backgroundId: string, result: PamCallAgentResult, resultRef: string, handoffPath?: string): Promise<BackgroundInvocation> {
    const repo = new RuntimeRepo(store);
    const status = result.status === "succeeded" ? "succeeded" : result.status === "blocked" ? "blocked" : result.status === "cancelled" ? "cancelled" : "failed";
    const fields: Partial<BackgroundInvocation> = { status, resultRef, session: result.session, manifestRef: result.manifestRef, error: result.redactedLogs.stderrExcerpt, exitCode: status === "succeeded" ? 0 : 1, exitSignal: null };
    if (result.processJobRef) fields.processJobRef = result.processJobRef;
    const updated = await repo.updateBackgroundInvocation(backgroundId, fields);
    await store.record(status === "succeeded" ? "pam.background_invocation.completed" : "pam.background_invocation.failed", [{ backgroundId, invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, status, resultRef, handoffPath, manifestRef: result.manifestRef, processJobRef: result.processJobRef, ownerMediated: true }], { runId: result.runId, inputs: [{ backgroundId, handoffPath }], causality: { runId: result.runId, taskId: result.taskId } });
    return updated;
  }

  static async finalizeFailed(store: MeshStore, backgroundId: string, prepared: PreparedInvocation, error: string, handoffPath?: string): Promise<BackgroundInvocation> {
    const repo = new RuntimeRepo(store);
    await repo.finalizeTask(prepared.task.taskId, "failed", { error }).catch(() => undefined);
    await repo.finalizeInvocation(prepared.invocationId, "failed", { error, manifestRef: prepared.manifest.manifestRef, result: { error, manifestRef: prepared.manifest.manifestRef } as any }).catch(() => undefined);
    const updated = await repo.updateBackgroundInvocation(backgroundId, { status: "failed", error, exitCode: 1, exitSignal: null });
    await store.record("pam.background_invocation.failed", [{ backgroundId, invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, status: "failed", error, handoffPath, manifestRef: prepared.manifest.manifestRef, ownerMediated: true }], { runId: prepared.task.runId, inputs: [{ backgroundId, handoffPath }], causality: { runId: prepared.task.runId, taskId: prepared.task.taskId } });
    return updated;
  }

  async consumePendingHandoffs(): Promise<BackgroundInvocation[]> {
    await this.assertLeaseFresh();
    const dir = handoffDir(this.ctx.store);
    const names = await readdir(dir).catch(() => []);
    const repo = new RuntimeRepo(this.ctx.store);
    const consumed: BackgroundInvocation[] = [];
    for (const name of names.filter(name => name.endsWith(".json")).sort()) {
      const path = join(dir, name);
      const raw = await readFile(path, "utf8").catch(() => undefined);
      if (!raw) continue;
      const handoff = JSON.parse(raw) as DetachedWorkerHandoff;
      const background = await repo.getBackgroundInvocation(handoff.backgroundId);
      if (background && ["succeeded", "failed", "blocked", "cancelled"].includes(background.status)) continue;
      consumed.push(await DetachedQueueOwner.finalizeFromHandoff(this.ctx.store, path));
    }
    if (consumed.length) await this.ctx.store.record("pam.queue_owner.handoffs_consumed", consumed.map(background => ({ backgroundId: background.backgroundId, status: background.status })), { inputs: [{ count: consumed.length, ownerId: this.ownerId }] });
    return consumed;
  }

  async submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> {
    await this.assertLeaseFresh();
    const target = request.target ?? "new";
    const runner = new InvocationRunner(this.ctx.store);
    const prepared = await runner.prepareInvocation({ ...request, target, queuePolicy: "immediate" });
    const repo = new RuntimeRepo(this.ctx.store);
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "queued", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    const dir = join(this.ctx.store.dir, "background-invocations", "configs");
    await mkdir(dir, { recursive: true });
    const configPath = join(dir, `${background.backgroundId}.json`);
    const plannedProcessJobRef = plannedPamBackgroundProcessJobRef(this.ctx.store, background.backgroundId);
    await writeFile(configPath, `${JSON.stringify({ storeRoot: this.ctx.store.root, cwd: this.ctx.store.cwd, backgroundId: background.backgroundId, prepared, handoffOnly: true, processJobRef: plannedProcessJobRef }, null, 2)}\n`, { mode: 0o600 });
    const command = backgroundRunnerCommand(configPath);
    const runnerId = `detached-parent-${randomUUID()}`;
    const runnerStartedAt = now();
    let processJobRef = plannedProcessJobRef;
    try {
      processJobRef = await startPamBackgroundProcessJob(this.ctx.store, background.backgroundId, [command.command, ...command.args]);
    } catch (error) {
      await repo.updateBackgroundInvocation(background.backgroundId, { status: "failed", processJobRef, error: error instanceof Error ? error.message : String(error), exitCode: 1, exitSignal: null }).catch(() => undefined);
      throw error;
    }
    const running = await repo.updateBackgroundInvocation(background.backgroundId, { status: processJobRef.pid ? "running" : "queued", pid: processJobRef.pid, workerId: this.ownerId, runnerId, runnerKind: "detached", runnerPid: processJobRef.pid, runnerPpid: process.pid, runnerHostname: hostname(), runnerStartedAt, lastHeartbeatAt: runnerStartedAt, processJobRef, statusPath: configPath });
    await this.ctx.store.record("pam.spawn_agent.accepted", [{ backgroundId: running.backgroundId, invocationId: running.invocationId, runId: running.runId, taskId: running.taskId, agentId: running.agentId, status: running.status, pid: running.pid, runnerId, runnerKind: "detached", runnerPid: processJobRef.pid, runnerPpid: process.pid, runnerHostname: hostname(), runnerStartedAt, configPath, manifestRef: running.manifestRef, processJobRef }], { runId: running.runId, inputs: [{ agent: request.agent, target }], causality: { runId: running.runId, taskId: running.taskId } });
    return { handle: { backgroundId: running.backgroundId, invocationId: running.invocationId, runId: running.runId, taskId: running.taskId }, status: running.status === "running" ? "running" : "queued", agent: request.agent, runId: running.runId, taskId: running.taskId, invocationId: running.invocationId, backgroundId: running.backgroundId, session: running.session, manifestRef: running.manifestRef, processJobRef, configPath, pid: running.pid, summary: `PAM spawned ${request.agent} as background invocation ${running.backgroundId}` };
  }
}
