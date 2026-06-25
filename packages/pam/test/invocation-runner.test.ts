import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { InvocationRunner } from "../src/core/runtime/invocationRunner";
import { DetachedQueueOwner, readQueueOwnerLease } from "../src/core/executor/queueOwner";
import { startPamBackgroundProcessJob } from "../src/core/executor/processAxiLifecycle";
import { runBackgroundInvocation } from "../src/core/runtime/backgroundInvocationRunner";
import { agentStatusService, awaitAgentService, callAgentService, interruptAgentService, pamExecutor, resumeAgentService, serviceContext, spawnAgentService } from "../src/services";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-invocation-runner-test-")); return new MeshStore(join(root, "store"), root); }

const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_BACKGROUND_HANDOFF_ONLY", "PAM_EXECUTOR"] as const;
const oldEnv: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const key of envKeys) oldEnv[key] = process.env[key];
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
  process.env.PAM_EXECUTOR = "detached";
});
afterEach(() => { for (const key of envKeys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; } });

describe("InvocationRunner prepared invocation seam", () => {
  test("prepareInvocation persists durable substrate without executing SDK dispatch", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "prepared-agent", role: "test", model: "anthropic/test" });

    const runner = new InvocationRunner(store);
    const prepared = await runner.prepareInvocation({ agent: "prepared-agent", task: "hello prepared world" });

    expect(prepared.request.target).toBe("new");
    expect(prepared.request.queuePolicy).toBe("immediate");
    expect(prepared.manifest.manifestRef?.path).toBeTruthy();
    expect(JSON.parse(await readFile(prepared.manifest.manifestRef!.path, "utf8")).invocationId).toBe(prepared.invocationId);

    const state = await store.load();
    expect(state.tasks[prepared.task.taskId]?.status).toBe("queued");
    expect(state.inbox).toContain(prepared.task.taskId);
    expect(state.outbox).not.toContain(prepared.task.taskId);
    expect(state.invocations?.[prepared.invocationId]?.status).toBe("running");
    expect(state.invocations?.[prepared.invocationId]?.taskId).toBe(prepared.task.taskId);
  });

  test("executePreparedInvocation plus finalizePreparedInvocation preserves blocking call semantics", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "blocking-agent", role: "test", model: "anthropic/test" });

    const runner = new InvocationRunner(store);
    const prepared = await runner.prepareInvocation({ agent: "blocking-agent", task: "return a fake response" });
    const outcome = await runner.executePreparedInvocation(prepared);
    const result = await runner.finalizePreparedInvocation(prepared, outcome);

    expect(result.status).toBe("succeeded");
    expect(result.target).toBe("new");
    expect(result.queuePolicy).toBe("immediate");
    expect(result.finalResponse).toContain("pam.fake_sdk_dispatch");
    expect(result.invocationId).toBe(prepared.invocationId);
    expect(result.manifestRef).toEqual(prepared.manifest.manifestRef);

    const state = await store.load();
    expect(state.tasks[result.taskId]?.status).toBe("succeeded");
    expect(state.invocations?.[result.invocationId]?.status).toBe("succeeded");
    expect(state.invocations?.[result.invocationId]?.result).toMatchObject({ finalResponse: result.finalResponse, manifestRef: result.manifestRef });
  });

  test("target=fork prepares a child invocation with distinct session lineage and no parent session write", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "fork-agent", role: "test", sessionId: "parent-session", sessionPath: join(store.cwd, "parent.jsonl"), model: "anthropic/test" });
    const parent = await callAgentService(serviceContext(store), { agent: "fork-agent", task: "parent call", target: "reuse" });

    const forked = await callAgentService(serviceContext(store), { agent: "fork-agent", task: "forked call", target: "fork", parentInvocationId: parent.invocationId });

    expect(forked.status).toBe("succeeded");
    expect(forked.target).toBe("fork");
    expect(forked.session.sessionId).toStartWith("fork-session-");
    expect(forked.session.sessionId).not.toBe(parent.session.sessionId);
    expect(forked.session.sessionPath).toBeUndefined();
    const state = await store.load();
    expect(state.invocations?.[forked.invocationId]?.parentInvocationId).toBe(parent.invocationId);
    expect(state.invocations?.[parent.invocationId]?.session.sessionPath).toBe(join(store.cwd, "parent.jsonl"));
  });

  test("target=fork requires a source invocation", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "fork-required-agent", role: "test", model: "anthropic/test" });
    await expect(callAgentService(serviceContext(store), { agent: "fork-required-agent", task: "bad fork", target: "fork" })).rejects.toThrow("requires parentInvocationId");
  });

  test("callAgentService queuePolicy=enqueue admits through background queue then blocks for result", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "enqueue-call-agent", role: "test", model: "anthropic/test" });

    const result = await callAgentService(serviceContext(store), { agent: "enqueue-call-agent", task: "queued blocking call", queuePolicy: "enqueue", timeoutMs: 5000 });

    expect(result.status).toBe("succeeded");
    expect(result.queuePolicy).toBe("enqueue");
    expect(result.finalResponse).toContain("pam.fake_sdk_dispatch");
    expect(result.structuredOutput?.output).toEqual({ summary: "ok" });
    const state = await store.load();
    const backgrounds = Object.values(state.backgroundInvocations ?? {}).filter(bg => bg.invocationId === result.invocationId);
    expect(backgrounds).toHaveLength(1);
    expect(backgrounds[0].status).toBe("succeeded");
  });

  test("background invocation records can persist durable handles before a spawn backend exists", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "background-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "background-agent", task: "background later" });

    const background = await repo.createBackgroundInvocation({
      invocationId: prepared.invocationId,
      runId: prepared.task.runId,
      taskId: prepared.task.taskId,
      agentId: prepared.agent.agentId,
      status: "queued",
      session: prepared.agent.session,
      manifestRef: prepared.manifest.manifestRef
    });

    expect(background.executionMode).toBe("background");
    expect(background.backgroundId).toBeTruthy();
    expect(background.invocationId).toBe(prepared.invocationId);
    expect(await repo.getBackgroundInvocation(background.backgroundId)).toMatchObject({ status: "queued", taskId: prepared.task.taskId });
    expect((await store.load()).backgroundInvocations?.[background.backgroundId]?.runId).toBe(prepared.task.runId);
  });

  test("DetachedQueueOwner terminal finalization records owner-mediated completion", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "owner-finalize-agent", role: "test", model: "anthropic/test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "owner-finalize-agent", task: "finalize" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "queued", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const completed = await runBackgroundInvocation({ storeRoot: store.root, cwd: store.cwd, backgroundId: background.backgroundId, prepared });

    expect(completed.status).toBe("succeeded");
    const events = await store.readEvents({ eventType: "pam.background_invocation.completed" });
    const event = events.find(event => (event.outputs?.[0] as any)?.backgroundId === background.backgroundId);
    expect((event?.outputs?.[0] as any)?.ownerMediated).toBe(true);
    expect((event?.outputs?.[0] as any)?.resultRef).toBeTruthy();
    const handoffPath = (event?.outputs?.[0] as any)?.handoffPath;
    expect(handoffPath).toContain("background-invocations/handoffs");
    expect(existsSync(handoffPath)).toBe(true);
  });

  test("DetachedQueueOwner records queue-owner lease heartbeat and owner id on submissions", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "lease-agent", role: "test", model: "anthropic/test" });
    const owner = new DetachedQueueOwner(serviceContext(store), "owner-test");

    const spawned = await owner.submit({ agent: "lease-agent", task: "lease submit" });

    expect((await readQueueOwnerLease(store))?.ownerId).toBe("owner-test");
    const background = await new RuntimeRepo(store).getBackgroundInvocation(spawned.backgroundId);
    expect(background?.workerId).toBe("owner-test");
    expect(background?.processJobRef?.kind).toBe("process-axi");
    expect(spawned.processJobRef?.logPath).toContain("background-invocations/process-axi");
  });

  test("DetachedQueueOwner rejects a fresh lease held by another live pid", async () => {
    const store = await tempStore();
    await store.init();
    await writeFile(join(store.dir, "queue-owner.json"), JSON.stringify({ ownerId: "other-owner", pid: 987654, hostname: "host", createdAt: new Date().toISOString(), heartbeatAt: new Date().toISOString() }));

    await expect(new DetachedQueueOwner(serviceContext(store), "owner-test", { checkPid: () => true }).assertLeaseFresh()).rejects.toThrow("queue owner lease is held");
  });

  test("DetachedQueueOwner takes over stale or dead-pid leases", async () => {
    const store = await tempStore();
    await store.init();
    await writeFile(join(store.dir, "queue-owner.json"), JSON.stringify({ ownerId: "dead-owner", pid: 987654, hostname: "host", createdAt: "2026-01-01T00:00:00.000Z", heartbeatAt: new Date().toISOString() }));

    const lease = await new DetachedQueueOwner(serviceContext(store), "owner-test", { checkPid: () => false }).assertLeaseFresh();

    expect(lease.ownerId).toBe("owner-test");
    const events = await store.readEvents({ eventType: "pam.queue_owner.lease_taken" });
    expect((events.at(-1)?.outputs?.[0] as any)?.reason).toBe("dead-pid");
  });

  test("DetachedQueueOwner scans and consumes pending handoffs", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "consume-handoff-agent", role: "test", model: "anthropic/test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "consume-handoff-agent", task: "pending handoff" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    const result = await new InvocationRunner(store).finalizePreparedInvocation(prepared, { execution: { status: "succeeded", finalResponse: "handoff ok", session: prepared.agent.session } });
    const resultRef = join(store.dir, "manual-handoff-result.json");
    await writeFile(resultRef, JSON.stringify(result));
    await DetachedQueueOwner.writeHandoff(store, { schemaVersion: "1.0.0", handoffType: "completed", backgroundId: background.backgroundId, resultRef, result });

    const consumed = await new DetachedQueueOwner(serviceContext(store), "consumer-owner").consumePendingHandoffs();

    expect(consumed.map(item => item.backgroundId)).toContain(background.backgroundId);
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("succeeded");
    const events = await store.readEvents({ eventType: "pam.queue_owner.handoffs_consumed" });
    expect((events.at(-1)?.outputs ?? []).some((output: any) => output.backgroundId === background.backgroundId)).toBe(true);
  });

  test("DetachedQueueOwner accepts submissions and persists background handles", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "queue-owner-agent", role: "test", model: "anthropic/test" });

    const spawned = await new DetachedQueueOwner(serviceContext(store)).submit({ agent: "queue-owner-agent", task: "owned submit" });

    expect(spawned.backgroundId).toBeTruthy();
    expect(spawned.configPath).toContain("background-invocations/configs");
    expect(spawned.processJobRef?.kind).toBe("process-axi");
    expect(spawned.processJobRef?.logPath).toContain("background-invocations/process-axi");
    const background = await new RuntimeRepo(store).getBackgroundInvocation(spawned.backgroundId);
    expect(background?.runnerKind).toBe("detached");
    expect(background?.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
  });

  test("pamExecutor exposes transitional detached submit/status/await methods", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "executor-agent", role: "test", model: "anthropic/test" });

    const executor = pamExecutor(serviceContext(store));
    const spawned = await executor.submit({ agent: "executor-agent", task: "through executor" });
    const status = await executor.status({ backgroundId: spawned.backgroundId, includeResult: false });
    const awaited = await executor.await({ backgroundId: spawned.backgroundId, timeoutMs: 5000, pollIntervalMs: 50 });

    expect(status.backgroundId).toBe(spawned.backgroundId);
    expect(status.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(awaited.timedOut).toBe(false);
    expect(awaited.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(awaited.result?.invocationId).toBe(spawned.invocationId);
    expect(awaited.result?.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
  });

  test("background runner can write handoff-only for owner polling", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "handoff-only-agent", role: "test", model: "anthropic/test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "handoff-only-agent", task: "handoff only" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    process.env.PAM_BACKGROUND_HANDOFF_ONLY = "1";

    const handoffReady = await runBackgroundInvocation({ storeRoot: store.root, cwd: store.cwd, backgroundId: background.backgroundId, prepared });

    expect(handoffReady.status).toBe("running");
    expect(handoffReady.eventsPath).toContain("background-invocations/handoffs");
    const status = await agentStatusService(serviceContext(store), { backgroundId: background.backgroundId });
    expect(status.status).toBe("succeeded");
  });

  test("spawnAgentService returns a durable handle and detached runner completes with fake SDK dispatch", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "spawn-agent", role: "test", model: "anthropic/test" });

    const spawned = await spawnAgentService(serviceContext(store), { agent: "spawn-agent", task: "run in the background" });
    expect(spawned.status).toBe("running");
    expect(spawned.handle.backgroundId).toBe(spawned.backgroundId);
    expect(spawned.finalResponse).toBeUndefined();
    expect(spawned.pid).toBeTruthy();
    expect(spawned.processJobRef?.kind).toBe("process-axi");
    expect(spawned.processJobRef?.pid).toBe(spawned.pid);
    expect(spawned.processJobRef?.logPath).toContain("background-invocations/process-axi");

    let status = await agentStatusService(serviceContext(store), { backgroundId: spawned.backgroundId });
    for (let i = 0; i < 40 && !["succeeded", "failed", "blocked", "cancelled"].includes(status.status); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      status = await agentStatusService(serviceContext(store), { backgroundId: spawned.backgroundId });
    }

    expect(status.status).toBe("succeeded");
    expect(status.resultRef).toBeTruthy();
    expect(status.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(status.processJobRef?.logPath).toBe(spawned.processJobRef?.logPath);
    expect(status.finalResponse).toContain("pam.fake_sdk_dispatch");
    const result = JSON.parse(await readFile(status.resultRef!, "utf8"));
    expect(result.invocationId).toBe(spawned.invocationId);
    expect(result.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(result.finalResponse).toContain("pam.fake_sdk_dispatch");
    const state = await store.load();
    expect(state.invocations?.[spawned.invocationId]?.status).toBe("succeeded");
    expect(state.tasks[spawned.taskId]?.status).toBe("succeeded");
  });

  test("agentStatusService reconciles a stale running background when runner pid is dead", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "stale-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "stale-agent", task: "stale" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", pid: 99999999, runnerPid: 99999999, runnerKind: "detached", runnerStartedAt: "2026-01-01T00:00:00.000Z", lastHeartbeatAt: "2026-01-01T00:00:00.000Z", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const status = await agentStatusService(serviceContext(store), { backgroundId: background.backgroundId });

    expect(status.status).toBe("failed");
    expect(status.reconciled).toBe(true);
    expect(status.reconcileReason).toBe("runner-dead");
    expect(status.error).toContain("no longer alive");
    expect((await repo.getTask(prepared.task.taskId))?.status).toBe("failed");
    expect((await repo.getInvocation(prepared.invocationId))?.status).toBe("failed");
  });

  test("agentStatusService keeps fresh terminal child without resultRef running", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "terminal-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "terminal-agent", task: "terminal" });
    const recent = new Date().toISOString();
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", runnerPid: process.pid, runnerKind: "detached", runnerStartedAt: recent, lastHeartbeatAt: recent, session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    await repo.finalizeTask(prepared.task.taskId, "succeeded", { structuredOutput: { status: "succeeded", output: { summary: "ok" }, repairAttempts: 0 } });
    await repo.finalizeInvocation(prepared.invocationId, "succeeded", { manifestRef: prepared.manifest.manifestRef, structuredOutput: { status: "succeeded", output: { summary: "ok" }, repairAttempts: 0 } });

    const status = await agentStatusService(serviceContext(store), { backgroundId: background.backgroundId });
    const awaited = await awaitAgentService(serviceContext(store), { backgroundId: background.backgroundId, timeoutMs: 1, pollIntervalMs: 25 });

    expect(status.status).toBe("running");
    expect(status.reconciled).toBe(false);
    expect(awaited.timedOut).toBe(true);
    expect(awaited.status).toBe("running");
    expect(awaited.result).toBeUndefined();
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("running");
  });

  test("agentStatusService recovers stale terminal invocation state into background state", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "terminal-recovery-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "terminal-recovery-agent", task: "terminal recovery" });
    const structuredOutput = { status: "succeeded" as const, output: { summary: "ok" }, repairAttempts: 0 };
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", pid: 99999999, runnerPid: 99999999, runnerKind: "detached", runnerStartedAt: "2026-01-01T00:00:00.000Z", lastHeartbeatAt: "2026-01-01T00:00:00.000Z", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    await repo.finalizeTask(prepared.task.taskId, "succeeded", { structuredOutput });
    await repo.finalizeInvocation(prepared.invocationId, "succeeded", { manifestRef: prepared.manifest.manifestRef, structuredOutput, result: { finalResponse: "recovered ok", structuredOutput, manifestRef: prepared.manifest.manifestRef } as any });

    const awaited = await awaitAgentService(serviceContext(store), { backgroundId: background.backgroundId, timeoutMs: 5000, includeResult: true });

    expect(awaited.status).toBe("succeeded");
    expect(awaited.timedOut).toBe(false);
    expect(awaited.reconciled).toBe(true);
    expect(awaited.reconcileReason).toBe("durable-terminal-recovered");
    expect(awaited.resultRef).toBeTruthy();
    expect(awaited.result).toBeDefined();
    expect(awaited.structuredOutput?.output).toEqual({ summary: "ok" });
    expect(awaited.result?.structuredOutput?.output).toEqual({ summary: "ok" });
    expect(existsSync(awaited.resultRef!)).toBe(true);
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("succeeded");
  });

  test("agentStatusService reconciles resultRef into background state", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "resultref-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "resultref-agent", task: "result ref" });
    const resultDir = join(store.dir, "background-invocations", "results");
    await mkdir(resultDir, { recursive: true });
    const resultRef = join(resultDir, "manual-result.json");
    await writeFile(resultRef, JSON.stringify({ runId: prepared.task.runId, taskId: prepared.task.taskId, agent: "resultref-agent", status: "succeeded", summary: "ok", finalResponse: "done", invocationId: prepared.invocationId, session: prepared.agent.session, evidenceRefs: [], redactedLogs: {}, backend: "sdk", target: "reuse", queuePolicy: "immediate" }, null, 2));
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", resultRef, session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const status = await agentStatusService(serviceContext(store), { backgroundId: background.backgroundId });

    expect(status.status).toBe("succeeded");
    expect(status.reconciled).toBe(true);
    expect(status.reconcileReason).toBe("resultRef-terminal");
    expect(status.finalResponse).toBe("done");
  });

  test("agentStatusService does not fail fresh running backgrounds", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "fresh-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "fresh-agent", task: "fresh" });
    const now = new Date().toISOString();
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", runnerPid: process.pid, runnerStartedAt: now, lastHeartbeatAt: now, session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const status = await agentStatusService(serviceContext(store), { backgroundId: background.backgroundId });

    expect(status.status).toBe("running");
    expect(status.reconciled).toBe(false);
    expect((await repo.getTask(prepared.task.taskId))?.status).toBe("queued");
  });

  test("awaitAgentService waits for detached background completion and returns final result", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "await-agent", role: "test", model: "anthropic/test" });

    const spawned = await spawnAgentService(serviceContext(store), { agent: "await-agent", task: "await background result" });
    const awaited = await awaitAgentService(serviceContext(store), { backgroundId: spawned.backgroundId, timeoutMs: 5000, pollIntervalMs: 50 });

    expect(awaited.timedOut).toBe(false);
    expect(awaited.status).toBe("succeeded");
    expect(awaited.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(awaited.result?.invocationId).toBe(spawned.invocationId);
    expect(awaited.result?.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
    expect(awaited.result?.finalResponse).toContain("pam.fake_sdk_dispatch");
    expect(awaited.finalResponse).toContain("pam.fake_sdk_dispatch");
  });

  test("awaitAgentService times out without mutating a queued background invocation", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "queued-await-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "queued-await-agent", task: "do not run yet" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "queued", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const awaited = await awaitAgentService(serviceContext(store), { backgroundId: background.backgroundId, timeoutMs: 1, pollIntervalMs: 25 });

    expect(awaited.timedOut).toBe(true);
    expect(awaited.status).toBe("queued");
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("queued");
    expect((await repo.getTask(prepared.task.taskId))?.status).toBe("queued");
  });

  test("soft interrupt records intent without claiming effective abort", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "soft-interrupt-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "soft-interrupt-agent", task: "soft" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", runnerPid: process.pid, runnerKind: "detached", runnerStartedAt: new Date().toISOString(), lastHeartbeatAt: new Date().toISOString(), session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const result = await interruptAgentService(serviceContext(store), { backgroundId: background.backgroundId, mode: "soft", reason: "pause please" });

    expect(result.status).toBe("interrupt_requested");
    expect(result.effective).toBe(false);
    const updated = await repo.getBackgroundInvocation(background.backgroundId);
    expect(updated?.status).toBe("running");
    expect(updated?.interruptMode).toBe("soft");
    expect(updated?.interruptReason).toBe("pause please");
  });

  test("hard interrupt cancels durable records and sends SIGTERM through injectable signal", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "hard-interrupt-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "hard-interrupt-agent", task: "hard" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", runnerPid: 4242, runnerKind: "detached", runnerStartedAt: new Date().toISOString(), lastHeartbeatAt: new Date().toISOString(), session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    const signals: Array<[number, NodeJS.Signals]> = [];

    const result = await interruptAgentService(serviceContext(store), { backgroundId: background.backgroundId, mode: "hard", reason: "stop now" }, { signal: (pid, signal) => { signals.push([pid, signal]); } });

    expect(result.status).toBe("cancelled");
    expect(result.effective).toBe(true);
    expect(result.signalSent).toBe("SIGTERM");
    expect(signals).toEqual([[4242, "SIGTERM"]]);
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("cancelled");
    expect((await repo.getTask(prepared.task.taskId))?.status).toBe("cancelled");
    expect((await repo.getInvocation(prepared.invocationId))?.status).toBe("cancelled");
  });

  test("hard interrupt stops a process-axi managed runner before durable cancellation", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "process-hard-interrupt-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "process-hard-interrupt-agent", task: "hard process" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "running", runnerKind: "detached", runnerStartedAt: new Date().toISOString(), lastHeartbeatAt: new Date().toISOString(), session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });
    const processJobRef = await startPamBackgroundProcessJob(store, background.backgroundId, [process.execPath, "-e", "setInterval(() => {}, 1000)"]);
    await repo.updateBackgroundInvocation(background.backgroundId, { processJobRef, pid: processJobRef.pid, runnerPid: processJobRef.pid });
    try {
      const result = await interruptAgentService(serviceContext(store), { backgroundId: background.backgroundId, mode: "hard", reason: "stop managed" });

      expect(result.status).toBe("cancelled");
      expect(result.signalSent).toBe("SIGTERM");
      expect(result.processJobRef?.jobId).toBe(processJobRef.jobId);
      expect(result.summary).toContain("process-axi job");
      expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("cancelled");
    } finally {
      if (processJobRef.pid) {
        try { process.kill(-processJobRef.pid, "SIGTERM"); } catch {}
        try { process.kill(processJobRef.pid, "SIGTERM"); } catch {}
      }
    }
  });

  test("interrupt terminal background returns not_running without mutation", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "terminal-interrupt-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "terminal-interrupt-agent", task: "done" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "succeeded", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    const result = await interruptAgentService(serviceContext(store), { backgroundId: background.backgroundId, mode: "hard" });

    expect(result.status).toBe("not_running");
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("succeeded");
  });

  test("resume with session path creates linked blocking invocation", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "resume-agent", role: "test", sessionId: "sess-1", sessionPath: join(store.cwd, "session.jsonl"), model: "anthropic/test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "resume-agent", task: "first" });
    const session = { ...prepared.agent.session, sessionPath: join(store.cwd, "session.jsonl"), bindingStatus: "sdk-bound" as const, interactable: true };
    await repo.finalizeInvocation(prepared.invocationId, "succeeded", { session });
    await repo.finalizeTask(prepared.task.taskId, "succeeded");
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "succeeded", session, manifestRef: prepared.manifest.manifestRef });

    const resumed = await resumeAgentService(serviceContext(store), { backgroundId: background.backgroundId, message: "follow up" });

    expect(resumed.status).toBe("succeeded");
    expect(resumed.resumedFromInvocationId).toBe(prepared.invocationId);
    expect((await repo.getInvocation(resumed.invocationId))?.parentInvocationId).toBe(prepared.invocationId);
    expect(resumed.finalResponse).toContain("pam.fake_sdk_dispatch");
  });

  test("resume without session path fails clearly", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    await ensureTypedAgentFixture(store, { agentId: "no-session-resume-agent", role: "test" });
    const prepared = await new InvocationRunner(store).prepareInvocation({ agent: "no-session-resume-agent", task: "first" });
    const background = await repo.createBackgroundInvocation({ invocationId: prepared.invocationId, runId: prepared.task.runId, taskId: prepared.task.taskId, agentId: prepared.agent.agentId, status: "succeeded", session: prepared.agent.session, manifestRef: prepared.manifest.manifestRef });

    await expect(resumeAgentService(serviceContext(store), { backgroundId: background.backgroundId, message: "follow up" })).rejects.toThrow("requires a stored sessionPath");
  });

  test("background status and await fail clearly for unknown handles", async () => {
    const store = await tempStore();
    await expect(agentStatusService(serviceContext(store), { backgroundId: "missing-background" })).rejects.toThrow("Unknown background invocation for backgroundId=missing-background");
    await expect(awaitAgentService(serviceContext(store), { invocationId: "missing-invocation", timeoutMs: 1 })).rejects.toThrow("Unknown background invocation for invocationId=missing-invocation");
  });
});
