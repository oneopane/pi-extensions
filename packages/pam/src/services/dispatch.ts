import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BoundedContextPacketResult, ContextPacket, DispatchBackend, MeshTask, PamAgentStatusRequest, PamAgentStatusResult, PamAwaitAgentRequest, PamAwaitAgentResult, PamCallAgentRequest, PamCallAgentResult, PamChainAgentsRequest, PamChainAgentsResult, PamInterruptAgentRequest, PamInterruptAgentResult, PamInvocationProgressEvent, PamResumeAgentRequest, PamResumeAgentResult, PamRunAgentRequest, PamRunAgentResult, PamRunParallelRequest, PamRunParallelResult, PamSpawnAgentRequest, PamSpawnAgentResult } from "../types";
import { id, now } from "../store";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import { reconcileBackgroundInvocation } from "../core/runtime/backgroundReconciler";
import { InvocationRunner } from "../core/runtime/invocationRunner";
import type { ServiceContext } from "./context";
import type { PamExecutor } from "../core/executor/pamExecutor";
import { DetachedQueueOwner } from "../core/executor/queueOwner";
import { refreshPamProcessJobRef, stopPamProcessJob } from "../core/executor/processAxiLifecycle";
import { PamDaemonClient, daemonDisabledFromEnv, daemonEndpointFromEnv } from "../core/executor/daemonClient";
import { discoverPamDaemonEndpoint } from "../core/executor/daemonProcess";

function backendFrom(_request: PamRunAgentRequest): DispatchBackend { return "sdk"; }
function timeoutMsFrom(request: PamRunAgentRequest): number | undefined { return request.timeoutMs ?? request.timeout; }
async function linkManifestIntoRunReport(reportPath: string, invocationId: string, manifestRef: unknown): Promise<void> {
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  report.protocol = { ...(report.protocol ?? {}), invocationId, manifestRef };
  report.result = { ...(report.result ?? {}), invocationId, manifestRef };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
}

async function writeRunAgentReport(ctx: ServiceContext, request: PamRunAgentRequest, result: PamCallAgentResult): Promise<string> {
  const backend = backendFrom(request);
  const reportDir = join(ctx.store.dir, "run-agent-reports");
  await mkdir(reportDir, { recursive: true });
  const reportPath = join(reportDir, `${result.runId}-${result.taskId}.json`);
  const withReport: PamRunAgentResult = { ...result, reportPath };
  await writeFile(reportPath, `${JSON.stringify({ schemaVersion: "1.0.0", artifactType: "pamRunAgentReport", artifactId: id("pam-run-agent-report"), runId: result.runId, producedBy: "pam-run-agent", generatedAt: now(), inputs: [{ agent: request.agent, mode: request.mode, backend, timeoutMs: timeoutMsFrom(request) }], status: result.status, protocol: { evidenceRefs: result.evidenceRefs, normalSessionRef: result.session, invocationId: result.invocationId, manifestRef: result.manifestRef, directResponse: Boolean(result.finalResponse), contextPacketCompatible: true }, result: withReport }, null, 2)}\n`);
  await new RuntimeRepo(ctx.store).linkArtifact({ artifactId: `report-${result.taskId}`, path: reportPath, artifactType: "pamRunAgentReport", mimeType: "application/json" });
  if (result.manifestRef) await linkManifestIntoRunReport(reportPath, result.invocationId, result.manifestRef);
  await ctx.store.record("pam.run_agent.completed", [withReport], { runId: result.runId, inputs: [{ agent: request.agent, mode: request.mode, backend, artifactCount: request.artifacts?.length ?? 0 }], causality: { runId: result.runId, taskId: result.taskId } });
  return reportPath;
}

export interface CallAgentServiceOptions { onProgress?: (event: PamInvocationProgressEvent) => void }

function emitCallAgentProgress(options: CallAgentServiceOptions | undefined, event: PamInvocationProgressEvent): void {
  if (!options?.onProgress) return;
  try { options.onProgress(event); } catch { /* progress callbacks are best-effort */ }
}

export async function callAgentService(ctx: ServiceContext, request: PamCallAgentRequest, options: CallAgentServiceOptions = {}): Promise<PamCallAgentResult> {
  const target = request.target ?? "new";
  const queuePolicy = request.queuePolicy ?? "immediate";
  let result: PamCallAgentResult;
  if (queuePolicy === "enqueue") {
    const spawned = await spawnAgentService(ctx, { ...request, target });
    emitCallAgentProgress(options, { phase: "queued", status: spawned.status, agent: request.agent, target, queuePolicy, runId: spawned.runId, taskId: spawned.taskId, invocationId: spawned.invocationId, manifestRef: spawned.manifestRef, session: spawned.session, updatedAt: now() });
    const awaited = await awaitAgentService(ctx, { backgroundId: spawned.backgroundId, timeoutMs: request.timeoutMs ?? request.timeout, includeResult: true });
    if (awaited.timedOut) throw new Error(`pam_call_agent queuePolicy=enqueue timed out waiting for ${spawned.backgroundId}`);
    if (!awaited.result) throw new Error(`pam_call_agent queuePolicy=enqueue completed without a result for ${spawned.backgroundId}`);
    result = awaited.result;
  } else {
    result = await new InvocationRunner(ctx.store).run({ ...request, target, queuePolicy, onProgress: options.onProgress });
  }
  const reportPath = await writeRunAgentReport(ctx, request, result);
  await ctx.store.record("pam.call_agent.completed", [{ invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, backgroundId: queuePolicy === "enqueue" ? (await new RuntimeRepo(ctx.store).findBackgroundInvocation({ invocationId: result.invocationId }))?.backgroundId : undefined, target, queuePolicy, session: result.session, status: result.status, manifestRef: result.manifestRef }], { runId: result.runId, inputs: [{ agent: request.agent, target, queuePolicy, callerAgentId: request.callerAgentId, parentInvocationId: request.parentInvocationId }], causality: { runId: result.runId, taskId: result.taskId } });
  return { ...result, reportPath, target, queuePolicy };
}

export async function runAgentService(ctx: ServiceContext, request: PamRunAgentRequest): Promise<PamRunAgentResult> {
  return callAgentService(ctx, { ...request, target: "new", queuePolicy: "immediate" });
}

async function spawnAgentDetached(ctx: ServiceContext, request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> {
  return new DetachedQueueOwner(ctx).submit(request);
}

const BACKGROUND_TERMINAL_STATUSES = new Set(["succeeded", "failed", "blocked", "cancelled"]);

function requireBackgroundLookup(request: PamAgentStatusRequest): void {
  if (!request.backgroundId && !request.invocationId && !request.runId && !request.taskId) throw new Error("pam_agent_status requires one of backgroundId, invocationId, runId, or taskId");
}

function lookupDescription(request: PamAgentStatusRequest): string {
  return request.backgroundId ? `backgroundId=${request.backgroundId}` : request.invocationId ? `invocationId=${request.invocationId}` : request.taskId ? `taskId=${request.taskId}` : `runId=${request.runId}`;
}

async function readBackgroundResult(resultRef: string, maxResultBytes?: number): Promise<{ result: PamCallAgentResult; finalResponse?: string; structuredOutput?: PamCallAgentResult["structuredOutput"]; resultTruncated?: boolean }> {
  const raw = await readFile(resultRef, "utf8");
  const result = JSON.parse(raw) as PamCallAgentResult;
  const max = Math.max(0, Math.min(maxResultBytes ?? 12_000, 64_000));
  const finalResponse = typeof result.finalResponse === "string" ? result.finalResponse.slice(0, max) : undefined;
  const structuredOutputText = result.structuredOutput ? JSON.stringify(result.structuredOutput) : undefined;
  const structuredOutputFits = !structuredOutputText || Buffer.byteLength(structuredOutputText, "utf8") <= max;
  const resultTruncated = (typeof result.finalResponse === "string" && result.finalResponse.length > max) || !structuredOutputFits;
  return { result, finalResponse, structuredOutput: structuredOutputFits ? result.structuredOutput : undefined, resultTruncated };
}

async function agentStatusDetached(ctx: ServiceContext, request: PamAgentStatusRequest): Promise<PamAgentStatusResult> {
  requireBackgroundLookup(request);
  const repo = new RuntimeRepo(ctx.store);
  const found = await repo.findBackgroundInvocation(request);
  if (!found) throw new Error(`Unknown background invocation for ${lookupDescription(request)}`);
  const reconciled = await reconcileBackgroundInvocation(ctx.store, found, { staleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_STALE_MS ?? "30000"), queuedStaleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_QUEUED_MS ?? "30000") });
  let background = reconciled.background;
  const refreshedProcessJobRef = await refreshPamProcessJobRef(background.processJobRef);
  if (refreshedProcessJobRef && JSON.stringify(refreshedProcessJobRef) !== JSON.stringify(background.processJobRef)) {
    background = await repo.updateBackgroundInvocation(background.backgroundId, { processJobRef: refreshedProcessJobRef });
  }
  const [task, run, invocation, agent] = await Promise.all([repo.getTask(background.taskId), repo.getRun(background.runId), repo.getInvocation(background.invocationId), repo.getAgent(background.agentId)]);
  let finalResponse: string | undefined;
  let structuredOutput: PamCallAgentResult["structuredOutput"] | undefined;
  let resultTruncated: boolean | undefined;
  let resultReadError: string | undefined;
  if ((request.includeResult ?? true) && background.resultRef) {
    try {
      const read = await readBackgroundResult(background.resultRef, request.maxResultBytes);
      finalResponse = read.finalResponse;
      structuredOutput = read.structuredOutput;
      resultTruncated = read.resultTruncated;
    } catch (error) {
      resultReadError = `Failed to read resultRef: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  const error = background.error ?? invocation?.error ?? task?.error ?? resultReadError;
  return {
    status: background.status,
    agentId: background.agentId,
    agent: agent?.role,
    runId: background.runId,
    taskId: background.taskId,
    invocationId: background.invocationId,
    backgroundId: background.backgroundId,
    session: background.session,
    manifestRef: background.manifestRef ?? invocation?.manifestRef,
    processJobRef: background.processJobRef,
    pid: background.pid,
    workerId: background.workerId,
    runnerId: background.runnerId,
    runnerKind: background.runnerKind,
    runnerPid: background.runnerPid,
    runnerPpid: background.runnerPpid,
    runnerHostname: background.runnerHostname,
    runnerStartedAt: background.runnerStartedAt,
    lastHeartbeatAt: background.lastHeartbeatAt,
    exitCode: background.exitCode,
    exitSignal: background.exitSignal,
    createdAt: background.createdAt,
    updatedAt: background.updatedAt,
    completedAt: background.completedAt,
    resultRef: background.resultRef,
    statusPath: background.statusPath,
    eventsPath: background.eventsPath,
    error,
    runStatus: run?.status,
    taskStatus: task?.status,
    invocationStatus: invocation?.status,
    finalResponse,
    structuredOutput,
    resultTruncated,
    reconciled: reconciled.changed,
    reconcileReason: reconciled.reason,
    summary: `PAM background invocation ${background.backgroundId} is ${background.status}`
  };
}

function sleep(ms: number): Promise<void> { return new Promise(resolve => setTimeout(resolve, ms)); }

export interface InterruptAgentServiceOptions { signal?: (pid: number, signal: NodeJS.Signals) => void }

async function interruptAgentDetached(ctx: ServiceContext, request: PamInterruptAgentRequest, options: InterruptAgentServiceOptions = {}): Promise<PamInterruptAgentResult> {
  requireBackgroundLookup(request);
  const mode = request.mode ?? "soft";
  const repo = new RuntimeRepo(ctx.store);
  const found = await repo.findBackgroundInvocation(request);
  if (!found) throw new Error(`Unknown background invocation for ${lookupDescription(request)}`);
  const reconciled = await reconcileBackgroundInvocation(ctx.store, found, { staleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_STALE_MS ?? "30000"), queuedStaleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_QUEUED_MS ?? "30000") });
  let background = reconciled.background;
  const refreshedProcessJobRef = await refreshPamProcessJobRef(background.processJobRef);
  if (refreshedProcessJobRef && JSON.stringify(refreshedProcessJobRef) !== JSON.stringify(background.processJobRef)) {
    background = await repo.updateBackgroundInvocation(background.backgroundId, { processJobRef: refreshedProcessJobRef });
  }
  if (BACKGROUND_TERMINAL_STATUSES.has(background.status)) {
    return { status: "not_running", effective: false, mode, backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, processJobRef: background.processJobRef, summary: `PAM background invocation ${background.backgroundId} is already ${background.status}` };
  }
  const reason = request.reason ?? `Interrupted by pam_interrupt_agent (${mode})`;
  if (mode === "soft") {
    await repo.updateBackgroundInvocation(background.backgroundId, { interruptRequestedAt: now(), interruptMode: "soft", interruptReason: reason });
    await ctx.store.record("pam.background_invocation.interrupt_requested", [{ backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, mode, effective: false, reason, processJobRef: background.processJobRef }], { runId: background.runId, inputs: [{ backgroundId: background.backgroundId, mode }], causality: { runId: background.runId, taskId: background.taskId } });
    return { status: "interrupt_requested", effective: false, mode, backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, processJobRef: background.processJobRef, summary: `Recorded soft interrupt intent for ${background.backgroundId}; detached backend cannot abort the live SDK session handle` };
  }
  const pid = background.runnerPid ?? background.pid;
  let processJobRef = background.processJobRef;
  let signalSent: "SIGTERM" | undefined;
  let signalError: string | undefined;
  let processStopMessage: string | undefined;
  if (processJobRef) {
    try {
      const stopped = await stopPamProcessJob(processJobRef, "SIGTERM");
      processJobRef = stopped.processJobRef;
      processStopMessage = stopped.message;
      if (stopped.changed) signalSent = "SIGTERM";
    } catch (error) {
      signalError = error instanceof Error ? error.message : String(error);
    }
  }
  if (!signalSent && pid) {
    try { (options.signal ?? process.kill)(pid, "SIGTERM"); signalSent = "SIGTERM"; }
    catch (error) { signalError = [signalError, error instanceof Error ? error.message : String(error)].filter(Boolean).join("; "); }
  }
  await repo.cancelInvocationResult({ invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, reason });
  await repo.updateBackgroundInvocation(background.backgroundId, { status: "cancelled", interruptRequestedAt: now(), interruptMode: "hard", interruptReason: reason, processJobRef, error: reason, exitSignal: signalSent ?? background.exitSignal ?? null });
  await ctx.store.record("pam.background_invocation.cancelled", [{ backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, mode, signalSent, signalError, processStopMessage, processJobRef, reason }], { runId: background.runId, inputs: [{ backgroundId: background.backgroundId, mode }], causality: { runId: background.runId, taskId: background.taskId } });
  return { status: "cancelled", effective: Boolean(signalSent), mode, backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, processJobRef, signalSent, error: signalError, summary: signalSent ? `Cancelled ${background.backgroundId} and sent SIGTERM${processJobRef ? ` through process-axi job ${processJobRef.jobId}` : pid ? ` to pid ${pid}` : ""}` : `Cancelled ${background.backgroundId}; no live runner pid was signalled${signalError ? ` (${signalError})` : ""}` };
}

async function resumeAgentDetached(ctx: ServiceContext, request: PamResumeAgentRequest): Promise<PamResumeAgentResult> {
  requireBackgroundLookup(request);
  const mode = request.mode ?? "followUp";
  const repo = new RuntimeRepo(ctx.store);
  const found = await repo.findBackgroundInvocation(request);
  if (!found) throw new Error(`Unknown background invocation for ${lookupDescription(request)}`);
  const reconciled = await reconcileBackgroundInvocation(ctx.store, found, { staleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_STALE_MS ?? "30000"), queuedStaleMs: Number(process.env.PAM_BACKGROUND_RECONCILE_QUEUED_MS ?? "30000") });
  const background = reconciled.background;
  if (!BACKGROUND_TERMINAL_STATUSES.has(background.status) && mode !== "new-invocation") throw new Error(`pam_resume_agent live ${mode} is deferred under detached backend; wait for terminal status or use mode=new-invocation later`);
  const invocation = await repo.getInvocation(background.invocationId);
  const session = invocation?.session?.sessionPath ? invocation.session : background.session;
  if (!session.sessionPath) throw new Error(`pam_resume_agent requires a stored sessionPath for ${background.backgroundId}; found bindingStatus=${session.bindingStatus}`);
  await repo.updateAgentSessionBinding(background.agentId, { ...session, bindingStatus: "sdk-bound", interactable: true });
  const agent = await repo.getAgent(background.agentId);
  const result = await callAgentService(ctx, { agent: agent?.agentId ?? background.agentId, task: request.message, target: "reuse", queuePolicy: "immediate", parentInvocationId: background.invocationId, timeoutMs: request.timeoutMs });
  return { ...result, resumedFromInvocationId: background.invocationId, resumedFromBackgroundId: background.backgroundId, resumeMode: mode };
}

async function awaitAgentDetached(ctx: ServiceContext, request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult> {
  const timeoutMs = Math.max(0, request.timeoutMs ?? 600_000);
  const pollIntervalMs = Math.max(25, Math.min(request.pollIntervalMs ?? 100, 5_000));
  const deadline = Date.now() + timeoutMs;
  const owner = new DetachedQueueOwner(ctx);
  for (;;) {
    await owner.consumePendingHandoffs();
    const status = await agentStatusDetached(ctx, { ...request, includeResult: true });
    if (BACKGROUND_TERMINAL_STATUSES.has(status.status)) {
      let result: PamCallAgentResult | undefined;
      if (status.resultRef) {
        const read = await readBackgroundResult(status.resultRef, request.maxResultBytes);
        result = status.processJobRef && !read.result.processJobRef ? { ...read.result, processJobRef: status.processJobRef } : read.result;
        status.finalResponse = status.finalResponse ?? read.finalResponse;
        status.structuredOutput = status.structuredOutput ?? read.structuredOutput;
        status.resultTruncated = status.resultTruncated ?? read.resultTruncated;
      }
      return { ...status, timedOut: false, result, summary: result ? `PAM background invocation ${status.backgroundId} completed with status ${status.status}` : `PAM background invocation ${status.backgroundId} reached ${status.status} without a resultRef` };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { ...status, timedOut: true, summary: `Timed out waiting for PAM background invocation ${status.backgroundId} after ${timeoutMs}ms` };
    await sleep(Math.min(pollIntervalMs, remaining));
  }
}

export class TransitionalDetachedExecutor implements PamExecutor {
  constructor(private readonly ctx: ServiceContext, private readonly options: { interrupt?: InterruptAgentServiceOptions } = {}) {}
  submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> { return spawnAgentDetached(this.ctx, request); }
  async status(request: PamAgentStatusRequest): Promise<PamAgentStatusResult> { await new DetachedQueueOwner(this.ctx).consumePendingHandoffs(); return agentStatusDetached(this.ctx, request); }
  async await(request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult> { return awaitAgentDetached(this.ctx, request); }
  interrupt(request: PamInterruptAgentRequest): Promise<PamInterruptAgentResult> { return interruptAgentDetached(this.ctx, request, this.options.interrupt); }
  resume(request: PamResumeAgentRequest): Promise<PamResumeAgentResult> { return resumeAgentDetached(this.ctx, request); }
}

class DiscoveringPamDaemonExecutor implements PamExecutor {
  private readonly fallback: TransitionalDetachedExecutor;
  constructor(private readonly ctx: ServiceContext, options: { interrupt?: InterruptAgentServiceOptions } = {}) { this.fallback = new TransitionalDetachedExecutor(ctx, options); }
  private async delegate(): Promise<PamExecutor> {
    const endpoint = await discoverPamDaemonEndpoint(this.ctx.store);
    return endpoint ? new PamDaemonClient({ endpoint }) : this.fallback;
  }
  async submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> { return (await this.delegate()).submit(request); }
  async status(request: PamAgentStatusRequest): Promise<PamAgentStatusResult> { return (await this.delegate()).status(request); }
  async await(request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult> { return (await this.delegate()).await(request); }
  async interrupt(request: PamInterruptAgentRequest): Promise<PamInterruptAgentResult> { return (await this.delegate()).interrupt(request); }
  async resume(request: PamResumeAgentRequest): Promise<PamResumeAgentResult> { return (await this.delegate()).resume(request); }
}

export function pamExecutor(ctx: ServiceContext, options: { interrupt?: InterruptAgentServiceOptions } = {}): PamExecutor {
  const endpoint = daemonEndpointFromEnv();
  if (endpoint) return new PamDaemonClient({ endpoint });
  if (!daemonDisabledFromEnv()) return new DiscoveringPamDaemonExecutor(ctx, options);
  return new TransitionalDetachedExecutor(ctx, options);
}

export async function spawnAgentService(ctx: ServiceContext, request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> { return pamExecutor(ctx).submit(request); }
export async function agentStatusService(ctx: ServiceContext, request: PamAgentStatusRequest): Promise<PamAgentStatusResult> { return pamExecutor(ctx).status(request); }
export async function awaitAgentService(ctx: ServiceContext, request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult> { return pamExecutor(ctx).await(request); }
export async function interruptAgentService(ctx: ServiceContext, request: PamInterruptAgentRequest, options: InterruptAgentServiceOptions = {}): Promise<PamInterruptAgentResult> { return pamExecutor(ctx, { interrupt: options }).interrupt(request); }
export async function resumeAgentService(ctx: ServiceContext, request: PamResumeAgentRequest): Promise<PamResumeAgentResult> { return pamExecutor(ctx).resume(request); }

async function writeOrchestrationReport(ctx: ServiceContext, artifactType: string, payload: unknown, status: string): Promise<string> {
  const reportDir = join(ctx.store.dir, "orchestration-reports");
  await mkdir(reportDir, { recursive: true });
  const artifactId = id(artifactType);
  const runId = `orchestration-${artifactId}`;
  const reportPath = join(reportDir, `${artifactId}.json`);
  await writeFile(reportPath, `${JSON.stringify({ schemaVersion: "1.0.0", artifactType, artifactId, runId, producedBy: "pam-orchestration", generatedAt: now(), repoSnapshot: { workingDirectory: ctx.store.cwd }, inputs: [], status, nextHandoff: { suggestedAgent: "validator" }, payload }, null, 2)}\n`);
  await new RuntimeRepo(ctx.store).linkArtifact({ artifactId, path: reportPath, artifactType, mimeType: "application/json", policyDecision: "metadata-only" });
  return reportPath;
}

function aggregateStatus(results: Array<{ status: MeshTask["status"] }>): MeshTask["status"] { if (results.some(r => r.status === "failed")) return "failed"; if (results.some(r => r.status === "blocked")) return "blocked"; if (results.some(r => r.status === "cancelled")) return "cancelled"; if (results.some(r => r.status === "running")) return "running"; return "succeeded"; }

const CONTEXT_PACKET_DEFAULT_MAX_BYTES = 24_000;
const CONTEXT_PACKET_ITEM_MAX_BYTES = 8_000;
function byteLen(value: string): number { return Buffer.byteLength(value, "utf8"); }
function isContextPacket(value: unknown): value is ContextPacket { return !!value && typeof value === "object" && !Array.isArray(value) && (value as any).artifactType === "pamContextPacket"; }
function boundedContextPacket(packet: PamRunParallelRequest["contextPacket"]): BoundedContextPacketResult {
  if (!packet) return { text: "", warnings: [], itemCount: 0, bytes: 0, truncated: false };
  const warnings: string[] = [];
  if (typeof packet === "string") {
    const bytes = byteLen(packet);
    if (bytes > CONTEXT_PACKET_DEFAULT_MAX_BYTES) throw new Error(`contextPacket: string exceeds ${CONTEXT_PACKET_DEFAULT_MAX_BYTES} bytes; provide a bounded pamContextPacket artifact or shorter context`);
    warnings.push("contextPacket:string accepted; structured pamContextPacket is preferred for evidence typing");
    return { text: packet, warnings, itemCount: 1, bytes, truncated: false };
  }
  if (!isContextPacket(packet)) throw new Error("contextPacket: expected string or pamContextPacket object");
  if (packet.schemaVersion !== "1.0.0") throw new Error("contextPacket.schemaVersion: expected 1.0.0");
  const maxBytes = Math.min(Math.max(packet.maxBytes ?? CONTEXT_PACKET_DEFAULT_MAX_BYTES, 1), CONTEXT_PACKET_DEFAULT_MAX_BYTES);
  const parts: string[] = [];
  let total = 0;
  let truncated = false;
  for (const [i, item] of packet.items.entries()) {
    if (!["sourceExcerpt", "diff", "commandOutput", "agentSummary", "parentAssumption"].includes(item.itemType)) throw new Error(`contextPacket.items[${i}].itemType: invalid`);
    if (typeof item.content !== "string") throw new Error(`contextPacket.items[${i}].content: expected string`);
    const itemBytes = byteLen(item.content);
    if (itemBytes > CONTEXT_PACKET_ITEM_MAX_BYTES) throw new Error(`contextPacket.items[${i}].content: exceeds ${CONTEXT_PACKET_ITEM_MAX_BYTES} bytes`);
    if ((item.itemType === "sourceExcerpt" || item.itemType === "diff") && (!item.path || !item.generatedAt || !item.contentHash || !item.freshness)) warnings.push(`contextPacket.items[${i}]: ${item.itemType} lacks complete evidence metadata`);
    const rendered = `[${item.itemType}${item.id ? `:${item.id}` : ""}${item.path ? ` ${item.path}${item.lineStart ? `:${item.lineStart}${item.lineEnd ? `-${item.lineEnd}` : ""}` : ""}` : ""}]\n${item.content}`;
    const renderedBytes = byteLen(rendered);
    if (total + renderedBytes > maxBytes) {
      if (packet.truncationPolicy === "truncate") { truncated = true; break; }
      throw new Error(`contextPacket: exceeds maxBytes ${maxBytes}`);
    }
    parts.push(rendered); total += renderedBytes;
  }
  return { text: parts.join("\n\n"), warnings, itemCount: packet.items.length, bytes: total, truncated };
}

export async function runParallelService(ctx: ServiceContext, request: PamRunParallelRequest): Promise<PamRunParallelResult> {
  const context = boundedContextPacket(request.contextPacket);
  const maxConcurrency = Math.max(1, Math.min(request.maxConcurrency ?? (request.tasks.length || 1), 8));
  const results: PamRunAgentResult[] = [];
  for (let i = 0; i < request.tasks.length; i += maxConcurrency) results.push(...await Promise.all(request.tasks.slice(i, i + maxConcurrency).map(t => callAgentService(ctx, { ...t, target: "new", context: [context.text, t.context].filter(Boolean).join("\n\n"), timeoutMs: t.timeoutMs ?? request.timeoutMs }))));
  const status = aggregateStatus(results);
  const evidenceRefs = [...(request.evidenceRefs ?? []), ...results.flatMap(r => r.evidenceRefs)];
  const reportPath = await writeOrchestrationReport(ctx, "pamRunParallelReport", { request: { taskCount: request.tasks.length, maxConcurrency, contextPacket: { itemCount: context.itemCount, bytes: context.bytes, truncated: context.truncated, warnings: context.warnings } }, results, evidenceRefs }, status);
  await ctx.store.record("pam.run_parallel.completed", [{ status, reportPath, taskCount: results.length, evidenceRefs }], { inputs: [{ taskCount: request.tasks.length, maxConcurrency }] });
  return { status, results, evidenceRefs, reportPath, summary: `PAM parallel completed ${results.length} task(s) with status ${status}` };
}

export async function chainAgentsService(ctx: ServiceContext, request: PamChainAgentsRequest): Promise<PamChainAgentsResult> {
  const packet = boundedContextPacket(request.contextPacket);
  const results: PamRunAgentResult[] = [];
  const max = Math.min(request.maxIterations ?? request.chain.length, request.chain.length, 20);
  let context = packet.text;
  for (const step of request.chain.slice(0, max)) {
    const result = await callAgentService(ctx, { ...step, context: [context, step.context].filter(Boolean).join("\n\n") });
    results.push(result);
    context = `${context}\nPrevious PAM result: runId=${result.runId} taskId=${result.taskId} status=${result.status} report=${result.reportPath ?? "none"}`.trim();
    if ((request.stopOnFailure ?? true) && result.status !== "succeeded") break;
  }
  const status = aggregateStatus(results);
  const evidenceRefs = [...(request.evidenceRefs ?? []), ...results.flatMap(r => r.evidenceRefs)];
  const reportPath = await writeOrchestrationReport(ctx, "pamChainAgentsReport", { request: { stepCount: request.chain.length, maxIterations: max, contextPacket: { itemCount: packet.itemCount, bytes: packet.bytes, truncated: packet.truncated, warnings: packet.warnings } }, results, evidenceRefs }, status);
  await ctx.store.record("pam.chain_agents.completed", [{ status, reportPath, stepCount: results.length, evidenceRefs }], { inputs: [{ stepCount: request.chain.length, maxIterations: max }] });
  return { status, results, evidenceRefs, reportPath, summary: `PAM chain completed ${results.length} step(s) with status ${status}` };
}
