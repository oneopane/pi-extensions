import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { PamInterruptAgentRequest, PamInterruptAgentResult, PamResumeAgentRequest, PamResumeAgentResult } from "../../types";
import { now } from "../../store";
import type { ServiceContext } from "../../services/context";
import { TransitionalDetachedExecutor } from "../../services/dispatch";
import { InvocationRunner } from "../runtime/invocationRunner";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { PAM_DAEMON_PROTOCOL_VERSION, type PamDaemonMethod, type PamDaemonRequest, type PamDaemonResponse } from "./daemonProtocol";
import { PamDaemonLease, type PamDaemonProcessMetadata } from "./daemonProcess";
import { recoverPamDaemonState } from "./daemonRecovery";
import { ActiveSessionRegistry } from "./activeSessionRegistry";

const METHODS = new Set<PamDaemonMethod>(["submit", "status", "await", "interrupt", "resume"]);
const TERMINAL_BACKGROUND_STATUSES = new Set(["succeeded", "failed", "blocked", "cancelled"]);

type DaemonAwaiter = { resolve: () => void; timer?: ReturnType<typeof setTimeout> };
const daemonAwaiters = new Map<string, Set<DaemonAwaiter>>();

function notifyBackgroundTerminal(backgroundId: string): void {
  const waiters = daemonAwaiters.get(backgroundId);
  if (!waiters) return;
  daemonAwaiters.delete(backgroundId);
  for (const waiter of waiters) {
    if (waiter.timer) clearTimeout(waiter.timer);
    waiter.resolve();
  }
}

function waitForBackgroundNotification(backgroundId: string, timeoutMs?: number): Promise<void> {
  return new Promise(resolve => {
    const waiter: DaemonAwaiter = { resolve };
    if (timeoutMs !== undefined) waiter.timer = setTimeout(() => {
      daemonAwaiters.get(backgroundId)?.delete(waiter);
      resolve();
    }, Math.max(0, timeoutMs));
    const set = daemonAwaiters.get(backgroundId) ?? new Set<DaemonAwaiter>();
    set.add(waiter);
    daemonAwaiters.set(backgroundId, set);
  });
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks as any).toString("utf8") || "{}");
}

function send(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(`${JSON.stringify(payload)}\n`);
}

async function liveInterrupt(ctx: ServiceContext, request: PamInterruptAgentRequest, workerId: string): Promise<PamInterruptAgentResult | undefined> {
  const repo = new RuntimeRepo(ctx.store);
  const background = await repo.findBackgroundInvocation(request);
  if (!background) return undefined;
  const claim = await new ActiveSessionRegistry(ctx.store).getByBackgroundId(background.backgroundId);
  if (!claim) return undefined;
  const mode = request.mode ?? "soft";
  if (mode === "hard") return undefined;
  const reason = request.reason ?? `Interrupted by pam_interrupt_agent (${mode})`;
  await repo.updateBackgroundInvocation(background.backgroundId, { interruptRequestedAt: now(), interruptMode: mode, interruptReason: reason });
  await ctx.store.record("pam.daemon.session_worker.interrupt_requested", [{ backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, workerId: claim.workerId, mode, effective: true, reason, processJobRef: background.processJobRef }], { runId: background.runId, inputs: [{ backgroundId: background.backgroundId, mode, workerId }], causality: { runId: background.runId, taskId: background.taskId } });
  return { status: "interrupt_requested", effective: true, mode, backgroundId: background.backgroundId, invocationId: background.invocationId, runId: background.runId, taskId: background.taskId, processJobRef: background.processJobRef, summary: `Routed ${mode} interrupt for ${background.backgroundId} to daemon session worker ${claim.workerId}` };
}

async function liveResume(ctx: ServiceContext, request: PamResumeAgentRequest): Promise<PamResumeAgentResult | undefined> {
  const repo = new RuntimeRepo(ctx.store);
  const background = await repo.findBackgroundInvocation(request);
  if (!background) return undefined;
  const claim = await new ActiveSessionRegistry(ctx.store).getByBackgroundId(background.backgroundId);
  if (!claim || request.mode === "new-invocation") return undefined;
  const invocation = await repo.getInvocation(background.invocationId);
  const session = invocation?.session?.sessionPath ? invocation.session : background.session;
  if (session.sessionPath) await repo.updateAgentSessionBinding(background.agentId, { ...session, bindingStatus: "sdk-bound", interactable: true });
  const agent = await repo.getAgent(background.agentId);
  const result = await new InvocationRunner(ctx.store).run({ agent: agent?.agentId ?? background.agentId, task: request.message, target: "reuse", queuePolicy: "immediate", parentInvocationId: background.invocationId, timeoutMs: request.timeoutMs });
  await ctx.store.record("pam.daemon.session_worker.resume", [{ backgroundId: background.backgroundId, invocationId: background.invocationId, resumedInvocationId: result.invocationId, workerId: claim.workerId, mode: request.mode ?? "followUp" }], { runId: background.runId, inputs: [{ backgroundId: background.backgroundId, mode: request.mode ?? "followUp" }], causality: { runId: background.runId, taskId: background.taskId } });
  return { ...result, resumedFromInvocationId: background.invocationId, resumedFromBackgroundId: background.backgroundId, resumeMode: request.mode ?? "followUp" };
}

async function dispatch(ctx: ServiceContext, method: PamDaemonMethod, request: any, workerId: string): Promise<unknown> {
  const executor = new TransitionalDetachedExecutor(ctx);
  const active = new ActiveSessionRegistry(ctx.store);
  if (method === "submit") {
    const result = await executor.submit(request);
    await active.claim({ workerId, backgroundId: result.backgroundId, invocationId: result.invocationId, sessionPath: result.session.sessionPath });
    return result;
  }
  if (method === "status") {
    const result = await executor.status(request);
    if (TERMINAL_BACKGROUND_STATUSES.has(result.status)) {
      await active.release({ workerId, backgroundId: result.backgroundId }).catch(() => undefined);
      notifyBackgroundTerminal(result.backgroundId);
    } else await active.claim({ workerId, backgroundId: result.backgroundId, invocationId: result.invocationId, sessionPath: result.session.sessionPath }).catch(() => undefined);
    return result;
  }
  if (method === "await") {
    const repo = new RuntimeRepo(ctx.store);
    const background = await repo.findBackgroundInvocation(request);
    if (!background) return executor.await(request);
    const first = await executor.status({ backgroundId: background.backgroundId, includeResult: request.includeResult, maxResultBytes: request.maxResultBytes });
    if (TERMINAL_BACKGROUND_STATUSES.has(first.status)) {
      await active.release({ workerId, backgroundId: first.backgroundId }).catch(() => undefined);
      notifyBackgroundTerminal(first.backgroundId);
      if (request.includeResult !== false) return executor.await({ ...request, backgroundId: first.backgroundId, timeoutMs: 0 });
      return { ...first, timedOut: false };
    }
    const fallbackAwait = executor.await({ ...request, backgroundId: background.backgroundId });
    const notified = waitForBackgroundNotification(background.backgroundId, request.timeoutMs).then(() => undefined);
    const raced = await Promise.race([fallbackAwait, notified]);
    const result = raced ?? await executor.await({ ...request, backgroundId: background.backgroundId, timeoutMs: 0 });
    if (TERMINAL_BACKGROUND_STATUSES.has(result.status)) {
      await active.release({ workerId, backgroundId: result.backgroundId }).catch(() => undefined);
      notifyBackgroundTerminal(result.backgroundId);
    }
    return result;
  }
  if (method === "interrupt") {
    const result = await liveInterrupt(ctx, request, workerId) ?? await executor.interrupt(request);
    if (TERMINAL_BACKGROUND_STATUSES.has(result.status)) notifyBackgroundTerminal(result.backgroundId);
    return result;
  }
  return await liveResume(ctx, request) ?? executor.resume(request);
}

export interface PamDaemonServerHandle {
  server: Server;
  endpoint: string;
  metadata: PamDaemonProcessMetadata;
  close(): Promise<void>;
}

export async function startPamDaemonServer(ctx: ServiceContext, options: { host?: string; port?: number; daemonId?: string; heartbeatIntervalMs?: number } = {}): Promise<PamDaemonServerHandle> {
  const host = options.host ?? "127.0.0.1";
  const daemonId = options.daemonId ?? `pam-daemon-${randomUUID()}`;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = url.pathname.startsWith("/v1/executor/") ? url.pathname.slice("/v1/executor/".length) as PamDaemonMethod : undefined;
    if (req.method !== "POST" || !method || !METHODS.has(method)) return send(res, 404, { ok: false, error: { message: "not found" } });
    let payload: PamDaemonRequest;
    try { payload = await readJson(req) as PamDaemonRequest; }
    catch (error) { return send(res, 400, { protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, ok: false, method, error: { message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` } }); }
    if (payload.protocolVersion !== PAM_DAEMON_PROTOCOL_VERSION || payload.method !== method) return send(res, 400, { protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, ok: false, method, error: { message: "daemon protocol mismatch" } });
    try {
      const result = await dispatch(ctx, method, (payload as any).request, daemonId);
      return send(res, 200, { protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, ok: true, method, result });
    } catch (error) {
      return send(res, 500, { protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, ok: false, method, error: { message: error instanceof Error ? error.message : String(error) } });
    }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, host, () => { server.off("error", reject); resolve(); }); });
  const address = server.address() as AddressInfo;
  const endpoint = `http://${host}:${address.port}`;
  const lease = new PamDaemonLease(ctx.store, { daemonId, endpoint });
  const metadata = await lease.assertSingleOwner();
  await recoverPamDaemonState(ctx.store, daemonId);
  const interval = setInterval(() => { void lease.assertSingleOwner().catch(() => undefined); }, options.heartbeatIntervalMs ?? 10_000);
  interval.unref?.();
  return { server, endpoint, metadata, close: async () => { clearInterval(interval); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); } };
}
