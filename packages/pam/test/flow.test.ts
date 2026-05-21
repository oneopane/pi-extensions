import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createFlow, z } from "../src/sdk";
import { reloadRegistry } from "../src/registry";
import { tempDurableStore } from "./helpers";
import { DurableRuntimeControlError, MeshStoreExecutionLog, buildDurableExecutionIndex } from "../src/kernel";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function tempStore() { return tempDurableStore("pam-flow-test-"); }
async function writeModule(path: string, source: string) { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source); }
function agentSource(id = "flow-agent") {
  return `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: ${JSON.stringify(id)},
  description: "Flow test agent",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("Flow agent system"),
  task: ctx => \`Task: \${ctx.input.task}\`
});
`;
}
async function setup(id = "flow-agent") {
  const { root, store } = await tempStore();
  await writeModule(join(root, ".pi", "pam", "agents", `${id}.ts`), agentSource(id));
  const snapshot = await reloadRegistry(store, { cwd: root });
  expect(snapshot.errors).toEqual([]);
  return { root, store, flow: createFlow({ store }) };
}
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_MODE", "PAM_EXECUTOR"] as const;
const oldEnv: Record<string, string | undefined> = {};
beforeEach(() => { for (const key of envKeys) oldEnv[key] = process.env[key]; process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); process.env.PAM_EXECUTOR = "detached"; delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE; });
afterEach(() => { for (const key of envKeys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; } });

describe("flow.call execution objects", () => {
  test("awaiting flow.call is sync sugar that creates durable invocation and manifest records", async () => {
    const { store, flow } = await setup();
    const result = await flow.call<{ summary: string }>("flow-agent", { task: "summarize" });
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ summary: "ok" });
    expect(result.manifestRef?.path).toBeTruthy();

    const state = await store.load();
    expect(state.invocations?.[result.invocationId]?.manifestRef).toEqual(result.manifestRef);
    const manifest = JSON.parse(await readFile(result.manifestRef!.path, "utf8"));
    expect(await readFile(manifest.renderedSystemPrompt.path, "utf8")).toBe("Flow agent system");
    expect(await readFile(manifest.renderedTaskPrompt.path, "utf8")).toContain("Task: summarize");
    expect(manifest.policyId).toBe("read-only");
  });

  test("builder path emits start/attempt/final events and respects policy overrides", async () => {
    const { flow } = await setup();
    const exec = flow.call<{ summary: string }>("flow-agent", { task: "events" }).withPolicy("no-tools").timeout(10_000).start();
    const seen: string[] = [];
    for await (const ev of exec.events) seen.push(ev.type);
    const result = await exec.result;
    expect(result.status).toBe("succeeded");
    expect(seen).toContain("flow.call.started");
    expect(seen).toContain("flow.call.attempt.started");
    expect(seen).toContain("flow.call.attempt.completed");
    expect(seen).toContain("flow.call.completed");
    const manifest = JSON.parse(await readFile(result.manifestRef!.path, "utf8"));
    expect(manifest.policyId).toBe("no-tools");
    expect(manifest.availableTools).toEqual(["pam_final_output"]);
  });

  test("retry and fallback produce deterministic result semantics", async () => {
    const { store, flow } = await setup();
    delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE = "missing";
    const result = await flow.call<{ summary: string }>("flow-agent", { task: "fallback" }).retry({ attempts: 1, on: ["output_invalid"] }).fallback({ summary: "fallback" }).run();
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ summary: "fallback" });
    const invocations = Object.values((await store.load()).invocations ?? {}).filter(i => i.targetAgentId === "flow-agent");
    expect(invocations.length).toBe(2);
    expect(invocations.every(i => i.structuredOutput?.status === "output_invalid")).toBe(true);
  });

  test("cancel marks completed durable records as cancelled on a best-effort basis", async () => {
    const { store, flow } = await setup();
    const exec = flow.call<{ summary: string }>("flow-agent", { task: "cancel" }).start();
    await exec.cancel();
    const result = await exec.result;
    expect(result.status).toBe("cancelled");
    const state = await store.load();
    expect(state.invocations?.[result.invocationId]?.status).toBe("cancelled");
    expect(state.tasks[result.taskId!]?.status).toBe("cancelled");
    expect(state.runs[result.runId]?.status).toBe("cancelled");
  });

  test("flow runtime delegates invocation lifecycle to InvocationRunner", async () => {
    const source = await readFile(join(import.meta.dir, "..", "src", "flow.ts"), "utf8");
    expect(source).toContain("new InvocationRunner(this.store).run");
    expect(source).not.toContain("store.load()");
    expect(source).not.toContain("store.save(");
    expect(source).not.toContain("createInvocationManifest");
  });

  test("SDK exports z and createFlow without breaking typed agent imports", () => {
    expect(typeof createFlow).toBe("function");
    expect(z.object({ task: z.string() }).safeParse({ task: "ok" }).success).toBe(true);
  });

  test("flow.send creates a durable inbox message without creating an invocation", async () => {
    const { store, flow } = await setup("send-flow-agent");
    await new RuntimeRepo(store).ensureAgentRecord({ agentId: "send-flow-agent", role: "send-flow-agent" });
    const result = await flow.send("send-flow-agent", "hello inbox", { fromAgentId: "sender-agent", subject: "Greeting" });
    expect(result.status).toBe("sent");
    expect(result.messageId).toBeTruthy();
    expect(result.toAgentId).toBe("send-flow-agent");
    expect(result.fromAgentId).toBe("sender-agent");
    expect(result.subject).toBe("Greeting");
    expect(await readFile(result.bodyRef!, "utf8")).toBe("hello inbox");

    const state = await store.load();
    expect(state.agentMessages?.[result.messageId]?.status).toBe("sent");
    expect(Object.values(state.invocations ?? {}).filter(i => i.targetAgentId === "send-flow-agent")).toEqual([]);
  });

  test("flow.spawn returns a durable handle and flow.await synchronizes result", async () => {
    const { store, flow } = await setup("spawn-flow-agent");
    const handle = await flow.spawn("spawn-flow-agent", { task: "background" }).timeout(10_000);
    expect(handle.backgroundId).toBeTruthy();
    expect(handle.invocationId).toBeTruthy();
    expect(handle.runId).toBeTruthy();
    expect(handle.taskId).toBeTruthy();

    const spawnedState = await store.load();
    expect(spawnedState.backgroundInvocations?.[handle.backgroundId]?.status).toMatch(/queued|running|succeeded/);

    const result = await flow.await<{ summary: string }>(handle, { timeoutMs: 10_000, pollIntervalMs: 50 });
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ summary: "ok" });
    expect(result.backgroundId).toBe(handle.backgroundId);
    expect(result.invocationId).toBe(handle.invocationId);

    const events = await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." });
    const index = buildDurableExecutionIndex(events);
    const nodes = index.nodeRunsByProgramRun.get(flow.flowId) ?? [];
    expect(nodes.some(node => node.nodeType === "spawn" && node.status === "succeeded")).toBe(true);
    expect(nodes.some(node => node.nodeType === "await" && node.invocationId === handle.invocationId && node.status === "succeeded")).toBe(true);
  });

  test("existing flow calls produce durable ProgramRun and NodeRun projections", async () => {
    const { store, flow } = await setup("durable-flow-agent");
    const result = await flow.call<{ summary: string }>("durable-flow-agent", { task: "durable node" });
    expect(result.status).toBe("succeeded");

    const events = await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." });
    const index = buildDurableExecutionIndex(events);
    const run = index.programRunsById.get(flow.flowId);
    const nodes = index.nodeRunsByProgramRun.get(flow.flowId) ?? [];
    const bindings = index.sessionBindingsByRun.get(flow.flowId) ?? [];

    expect(run?.programRunId).toBe(flow.flowId);
    expect(nodes.some(node => node.nodeType === "call" && node.invocationId === result.invocationId && node.status === "succeeded")).toBe(true);
    expect(bindings.some(binding => binding.agentId === "durable-flow-agent" && binding.sessionId)).toBe(true);
    expect(index.objectsByRef.has(`programRun:${flow.flowId}`)).toBe(true);
  });

  test("reusable flow runtime does not reopen terminal ProgramRuns for later work", async () => {
    const { store, flow } = await setup("reopen-flow-agent");
    const first = await flow.call<{ summary: string }>("reopen-flow-agent", { task: "first" });
    expect(first.status).toBe("succeeded");
    await expect(flow.call<{ summary: string }>("reopen-flow-agent", { task: "second" }).run()).rejects.toThrow("is terminal");

    const events = await new MeshStoreExecutionLog(store).read({ programRunId: flow.flowId });
    const firstTerminalIndex = events.findIndex(event => event.eventType === "pam.program_run.completed");
    const laterNodeIndex = events.findIndex((event, index) => index > firstTerminalIndex && event.eventType === "pam.flow.node_started");
    expect(firstTerminalIndex).toBeGreaterThanOrEqual(0);
    expect(events.some(event => event.eventType === "pam.program_run.resumed")).toBe(false);
    expect(laterNodeIndex).toBe(-1);
    const index = buildDurableExecutionIndex(events);
    expect(index.programRunsById.get(flow.flowId)?.status).toBe("succeeded");
    expect(index.nodeRunsByProgramRun.get(flow.flowId)?.filter(node => node.nodeType === "call")).toHaveLength(1);
  });

  test("durable checkpoints and pause/resume are honored at flow safe boundaries", async () => {
    const { store, flow } = await setup("control-flow-agent");
    const checkpointId = await flow.checkpoint("before call", { note: "safe" });
    await flow.pause("operator hold");
    await expect(flow.call<{ summary: string }>("control-flow-agent", { task: "blocked while paused" }).run()).rejects.toBeInstanceOf(DurableRuntimeControlError);
    await flow.resume("continue");
    const result = await flow.call<{ summary: string }>("control-flow-agent", { task: "after resume" });
    expect(result.status).toBe("succeeded");

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get(flow.flowId)?.checkpointIds).toContain(checkpointId);
    expect(index.nodeRunsByProgramRun.get(flow.flowId)?.some(node => node.invocationId === result.invocationId && node.status === "succeeded")).toBe(true);
  });

  test("flow call budgets are consumed at safe boundaries and block exhausted grouped calls", async () => {
    const { root, store } = await setup("budget-flow-agent");
    const flow = createFlow({ store, budget: { calls: 1 } });
    const result = await flow.chain()
      .step("first", () => flow.call<{ summary: string }>("budget-flow-agent", { task: "allowed" }))
      .step("second", () => flow.call<{ summary: string }>("budget-flow-agent", { task: "blocked" }))
      .run();
    expect(root).toBeTruthy();
    expect((result.steps.first as any).status).toBe("succeeded");
    expect((result.steps.second as any).status).toBe("blocked");
    expect((result.steps.second as any).error?.kind).toBe("budget_exhausted");

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    const ledger = index.budgetLedgersById.get(`budget:${flow.flowId}`)!;
    expect(ledger.used.calls).toBe(1);
    expect(ledger.status).toBe("exhausted");
    expect(index.nodeRunsByProgramRun.get(flow.flowId)?.filter(node => node.nodeType === "call")).toHaveLength(1);
  });

  test("chain executes steps in order and persists a graph snapshot", async () => {
    const { store, flow } = await setup("chain-agent");
    const result = await flow.chain()
      .step("first", () => flow.call<{ summary: string }>("chain-agent", { task: "one" }))
      .step("second", state => flow.call<{ summary: string }>("chain-agent", { task: `two after ${(state.first as any).output.summary}` }))
      .run();
    expect(result.status).toBe("succeeded");
    expect((result.steps.first as any).output).toEqual({ summary: "ok" });
    expect((result.steps.second as any).output).toEqual({ summary: "ok" });
    expect(result.flowGraphRef).toContain("state:flowGraphs:");
    const graphId = result.flowGraphRef!.split(":").pop()!;
    const graph = (await store.load() as any).flowGraphs[graphId];
    expect(graph.kind).toBe("chain");
    expect(graph.nodes.map((n: any) => n.label)).toEqual(["first", "second"]);
    expect(graph.edges).toEqual([{ from: "step:first", to: "step:second", type: "next" }]);
  });

  test("parallel settled mode preserves partial failures", async () => {
    const { flow } = await setup("parallel-agent");
    const result = await flow.parallel({
      good: flow.call<{ summary: string }>("parallel-agent", { task: "good" }),
      bad: flow.call("missing-parallel-agent", { task: "bad" })
    }, { mode: "settled", maxConcurrency: 1 });
    expect(result.status).toBe("failed");
    expect(result.results.good?.status).toBe("succeeded");
    expect(result.results.bad?.status).toBe("failed");
    expect(Object.keys(result.failures)).toEqual(["bad"]);
    expect(result.flowGraphRef).toContain("state:flowGraphs:");
  });

  test("loop records success and exhaustion history", async () => {
    const { store, flow } = await setup("loop-agent");
    const succeeded = await flow.loop({
      maxIterations: 3,
      body: ({ index }) => ({ status: "succeeded" as const, approved: index === 1 }),
      until: result => (result as any).approved
    });
    expect(succeeded.status).toBe("succeeded");
    expect(succeeded.iterations).toBe(2);
    const exhaustedFlow = createFlow({ store });
    const exhausted = await exhaustedFlow.loop({
      maxIterations: 2,
      body: ({ index }) => ({ status: "succeeded" as const, approved: false, index }),
      until: result => (result as any).approved
    });
    expect(exhausted.status).toBe("exhausted");
    expect(exhausted.history.map(item => (item as any).index)).toEqual([0, 1]);
    const eventTypes = (await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam.loop." })).map(event => event.eventType);
    expect(eventTypes.filter(type => type === "pam.loop.iteration_started").length).toBeGreaterThanOrEqual(4);
    expect(eventTypes.filter(type => type === "pam.loop.iteration_completed").length).toBeGreaterThanOrEqual(4);
  });

  test("loop iteration context exposes node ids and propagates terminal statuses", async () => {
    const { flow } = await setup("loop-context-agent");
    const seen: Array<{ nodeId: string; nodeRunId: string; untilNodeRunId?: string }> = [];
    const result = await flow.loop({
      maxIterations: 3,
      body: ctx => {
        seen.push({ nodeId: ctx.nodeId, nodeRunId: ctx.nodeRunId });
        return { status: "output_invalid" as const, index: ctx.index };
      },
      until: (_result, ctx) => {
        seen[seen.length - 1].untilNodeRunId = ctx.nodeRunId;
        return false;
      }
    });
    expect(result.status).toBe("output_invalid");
    expect(result.iterations).toBe(1);
    expect(seen[0].nodeId).toBe("loop:0");
    expect(seen[0].nodeRunId.startsWith("node-")).toBe(true);
    expect(seen[0].untilNodeRunId).toBeUndefined();
  });

  test("loop propagates timeout as a terminal status", async () => {
    const { flow } = await setup("loop-timeout-agent");
    const result = await flow.loop({
      maxIterations: 3,
      body: ctx => ({ status: "timeout" as const, index: ctx.index })
    });
    expect(result.status).toBe("timeout");
    expect(result.iterations).toBe(1);
  });

  test("loop maps paused control state to a paused result", async () => {
    const { store, flow } = await setup("loop-paused-agent");
    await flow.pause("operator hold");
    const result = await flow.loop({
      maxIterations: 1,
      body: () => ({ status: "succeeded" as const })
    });
    expect(result.status).toBe("paused");
    expect(result.iterations).toBe(0);

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get(flow.flowId)?.status).toBe("paused");
  });

  test("loop bodies can link checkpoints and observations to iteration nodes", async () => {
    const { store, flow } = await setup("loop-observation-agent");
    let iterationNodeRunId = "";
    const result = await flow.loop({
      maxIterations: 1,
      body: async ctx => {
        iterationNodeRunId = ctx.nodeRunId;
        const checkpointId = await flow.checkpoint("iteration checkpoint", { iteration: ctx.index }, { nodeRunId: ctx.nodeRunId, checkpointId: "checkpoint-loop-0", stateRef: "state:loop:0" });
        const observation = await flow.observe({ nodeRunId: ctx.nodeRunId, summary: "iteration observed", refs: [`checkpoint:${checkpointId}`], metadata: { iteration: ctx.index } });
        return { status: "succeeded" as const, checkpointId, observationId: observation.observationId };
      },
      until: () => true
    });
    expect(result.status).toBe("succeeded");
    expect(iterationNodeRunId.startsWith("node-")).toBe(true);

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    const checkpoints = index.checkpointsByRun.get(flow.flowId) ?? [];
    expect(checkpoints.some(checkpoint => checkpoint.checkpointId === "checkpoint-loop-0" && checkpoint.nodeRunId === iterationNodeRunId && checkpoint.stateRef === "state:loop:0")).toBe(true);
    expect([...index.observationsById.values()].some(observation => observation.nodeRunId === iterationNodeRunId && observation.summary === "iteration observed")).toBe(true);
  });

  test("program-bound flow options set ProgramRun metadata and can leave terminals external", async () => {
    const { store } = await setup("bound-flow-agent");
    const flow = createFlow({ store, flowId: "program-bound-flow", programId: "example.program", programInput: { task: "loop" }, parentProgramRunId: "parent-program-run", terminalMode: "external" });
    const result = await flow.loop({
      maxIterations: 1,
      body: () => ({ status: "succeeded" as const, value: 1 }),
      until: () => true
    });
    expect(result.status).toBe("succeeded");

    const events = await new MeshStoreExecutionLog(store).read({ programRunId: flow.flowId });
    expect(events.filter(event => event.eventType === "pam.program_run.completed" || event.eventType === "pam.program_run.failed" || event.eventType === "pam.program_run.cancelled")).toHaveLength(0);
    const index = buildDurableExecutionIndex(events);
    const run = index.programRunsById.get(flow.flowId);
    expect(run?.programId).toBe("example.program");
    expect(run?.input).toEqual({ task: "loop" });
    expect(run?.parentProgramRunId).toBe("parent-program-run");
    expect(index.nodeRunsByProgramRun.get(flow.flowId)?.some(node => node.nodeType === "loop.iteration")).toBe(true);
  });

  test("loop and parallel consume primitive budgets", async () => {
    const { store } = await setup("primitive-budget-agent");
    const loopFlow = createFlow({ store, budget: { loopIterations: 1 } });
    const loopResult = await loopFlow.loop({
      maxIterations: 3,
      body: ({ index }) => ({ status: "succeeded" as const, index })
    });
    expect(loopResult.status).toBe("blocked");
    expect(loopResult.iterations).toBe(1);

    const parallelFlow = createFlow({ store, budget: { parallelFanout: 1 } });
    const parallelResult = await parallelFlow.parallel({
      one: parallelFlow.call("primitive-budget-agent", { task: "one" }),
      two: parallelFlow.call("primitive-budget-agent", { task: "two" })
    });
    expect(parallelResult.status).toBe("blocked");

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    expect(index.budgetLedgersById.get(`budget:${loopFlow.flowId}`)?.used.loopIterations).toBe(1);
    expect(index.budgetLedgersById.get(`budget:${parallelFlow.flowId}`)?.status).toBe("exhausted");
  });

  test("thread and fork metadata are durable child invocation edges", async () => {
    const { store, flow } = await setup("thread-agent");
    const grouped = await flow.chain()
      .step("threaded", () => flow.thread("review-loop").call<{ summary: string }>("thread-agent", { task: "threaded" }))
      .step("forked", state => flow.forkFrom(state.threaded as any).call<{ summary: string }>("thread-agent", { task: "forked" }))
      .run();
    const threaded = grouped.steps.threaded as any;
    const forked = grouped.steps.forked as any;
    expect(forked.status).toBe("succeeded");
    const state = await store.load();
    expect(state.invocations?.[forked.invocationId]?.parentInvocationId).toBe(threaded.invocationId);
    const events = (await readFile(store.eventsPath, "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    const childEdges = events.filter(event => event.eventType === "pam.flow.child_invocation").flatMap(event => event.outputs as any[]);
    expect(childEdges.some(edge => edge.invocationId === threaded.invocationId && edge.threadName === "review-loop")).toBe(true);
    expect(childEdges.some(edge => edge.invocationId === forked.invocationId && edge.forkedFromInvocationId === threaded.invocationId)).toBe(true);
  });
});
