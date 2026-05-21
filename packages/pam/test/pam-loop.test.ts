import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildDurableExecutionIndex, MeshStoreExecutionLog } from "../src/kernel";
import { reloadRegistry } from "../src/registry";
import { createFlow, pamLoop, pamLoopAgentRunner, pamLoopFlowRunner, z } from "../src/sdk";
import { tempDurableStore } from "./helpers";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_MODE", "PAM_EXECUTOR"] as const;
const oldEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of envKeys) oldEnv[key] = process.env[key];
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "agent ok" });
  process.env.PAM_EXECUTOR = "detached";
  delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE;
});

afterEach(() => {
  for (const key of envKeys) {
    if (oldEnv[key] === undefined) delete process.env[key];
    else process.env[key] = oldEnv[key];
  }
});

async function tempStore() { return tempDurableStore("pam-loop-test-"); }
async function writeModule(path: string, source: string) { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source); }
function agentSource(id = "pam-loop-agent") {
  return `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: ${JSON.stringify(id)},
  description: "PAM loop test agent",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("PAM loop agent system"),
  task: ctx => \`Task: \${ctx.input.task}\`
});
`;
}
async function setup(id = "pam-loop-agent") {
  const { root, store } = await tempStore();
  await writeModule(join(root, ".pi", "pam", "agents", `${id}.ts`), agentSource(id));
  const snapshot = await reloadRegistry(store, { cwd: root });
  expect(snapshot.errors).toEqual([]);
  return { root, store, flow: createFlow({ store }) };
}

describe("pamLoop", () => {
  test("runs a typed reducer loop and records iteration checkpoints and observations", async () => {
    const { store, flow } = await setup("typed-loop-agent");
    const result = await pamLoop({
      flow,
      input: { count: 2 },
      maxIterations: 5,
      label: "typed counter",
      checkpoint: "each-iteration",
      observation: "summary",
      snapshot: "full",
      schemas: {
        input: z.object({ count: z.number() }),
        state: z.object({ queue: z.array(z.number()), processed: z.array(z.number()) }),
        workItem: z.number(),
        programInput: z.object({ value: z.number() }),
        programOutput: z.object({ doubled: z.number() }),
        output: z.object({ sum: z.number() })
      },
      initialState: ({ input }) => ({ queue: Array.from({ length: input.count }, (_, index) => index + 1), processed: [] as number[] }),
      next: ({ state }) => state.queue.length ? { kind: "item", item: state.queue[0], itemId: `item-${state.queue[0]}`, summary: `process ${state.queue[0]}` } : { kind: "done", reason: "queue empty" },
      map: ({ item }) => ({ value: item }),
      run: ({ programInput }) => ({ status: "succeeded", output: { doubled: programInput.value * 2 } }),
      reduce: ({ state, item, result }) => ({
        state: { queue: state.queue.slice(1), processed: [...state.processed, result.output!.doubled] },
        summary: `processed ${item}`,
        refs: [`artifact:item-${item}`],
        done: state.queue.length === 1
      }),
      finalize: ({ state }) => ({ sum: state.processed.reduce((total, value) => total + value, 0) })
    });

    expect(result.status).toBe("succeeded");
    expect(result.iterations).toBe(2);
    expect(result.state).toEqual({ queue: [], processed: [2, 4] });
    expect(result.output).toEqual({ sum: 6 });
    expect(result.history.map(record => record.itemId)).toEqual(["item-1", "item-2"]);
    expect(result.checkpointIds).toHaveLength(2);
    expect(result.observationIds).toHaveLength(2);

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    const nodes = index.nodeRunsByProgramRun.get(flow.flowId) ?? [];
    expect(nodes.filter(node => node.nodeType === "loop.iteration")).toHaveLength(2);
    expect(result.checkpointIds.every(id => index.objectsByRef.has(`checkpoint:${id}`))).toBe(true);
    expect(result.observationIds.every(id => index.objectsByRef.has(`observation:${id}`))).toBe(true);
    expect(index.checkpointsByRun.get(flow.flowId)?.every(checkpoint => checkpoint.nodeRunId?.startsWith("node-"))).toBe(true);
  });

  test("returns exhausted with reducer state preserved when max iterations is reached", async () => {
    const { flow } = await setup("exhausted-loop-agent");
    const result = await pamLoop({
      flow,
      input: { queue: [1, 2, 3] },
      maxIterations: 2,
      initialState: ({ input }) => ({ queue: [...input.queue], processed: [] as number[] }),
      next: ({ state }) => state.queue.length ? { kind: "item", item: state.queue[0] } : { kind: "done" },
      map: ({ item }) => item,
      run: ({ programInput }) => ({ status: "succeeded", output: programInput }),
      reduce: ({ state, result }) => ({ queue: state.queue.slice(1), processed: [...state.processed, result.output] })
    });

    expect(result.status).toBe("exhausted");
    expect(result.iterations).toBe(2);
    expect(result.state).toEqual({ queue: [3], processed: [1, 2] });
  });

  test("records a terminal iteration when next reports done before work", async () => {
    const { flow } = await setup("done-loop-agent");
    const result = await pamLoop({
      flow,
      input: {},
      maxIterations: 3,
      initialState: () => ({ called: false }),
      next: () => ({ kind: "done", reason: "nothing to do" }),
      map: () => { throw new Error("map should not run"); },
      run: () => { throw new Error("run should not run"); },
      reduce: () => { throw new Error("reduce should not run"); }
    });

    expect(result.status).toBe("succeeded");
    expect(result.iterations).toBe(1);
    expect(result.history[0].done).toBe(true);
    expect(result.history[0].summary).toBe("nothing to do");
  });

  test("reports output_invalid when a successful program output fails its schema", async () => {
    const { flow } = await setup("invalid-output-loop-agent");
    let reduced = false;
    const result = await pamLoop({
      flow,
      input: {},
      maxIterations: 1,
      schemas: { programOutput: z.object({ ok: z.boolean() }) },
      initialState: () => ({ attempts: 0 }),
      next: () => ({ kind: "item", item: "work" }),
      map: ({ item }) => ({ item }),
      run: () => ({ status: "succeeded", output: { ok: "nope" } as any }),
      reduce: ({ state }) => { reduced = true; return state; }
    });

    expect(result.status).toBe("output_invalid");
    expect(result.iterations).toBe(1);
    expect(result.error).toContain("programOutput schema validation failed");
    expect(reduced).toBe(false);
  });

  test("agent runner normalizes flow.call results", async () => {
    const { flow } = await setup("pam-loop-agent-runner");
    const result = await pamLoop({
      flow,
      input: { task: "call agent" },
      maxIterations: 1,
      initialState: () => ({ summaries: [] as string[] }),
      next: () => ({ kind: "item", item: "call" }),
      map: ({ input }) => ({ task: input.task }),
      run: pamLoopAgentRunner<{ task: string }, { summary: string }>("pam-loop-agent-runner"),
      reduce: ({ state, result }) => ({ state: { summaries: [...state.summaries, result.output!.summary] }, done: true })
    });

    expect(result.status).toBe("succeeded");
    expect(result.state.summaries).toEqual(["agent ok"]);
    expect(result.history[0].result?.invocationId).toBeTruthy();
  });

  test("flow runner can execute existing flow compositions per work item", async () => {
    const { flow } = await setup("pam-loop-flow-runner");
    const result = await pamLoop({
      flow,
      input: { value: 2 },
      maxIterations: 1,
      initialState: () => ({ values: [] as number[] }),
      next: () => ({ kind: "item", item: "compose" }),
      map: ({ input }) => ({ value: input.value }),
      run: pamLoopFlowRunner<{ value: number }, any>(async ctx => ctx.flow.chain()
        .step("add", () => ({ value: ctx.programInput.value + 1 }))
        .step("double", state => ({ value: (state.add as any).value * 2 }))
        .run()),
      reduce: ({ state, result }) => ({ state: { values: [...state.values, (result.output as any).steps.double.value] }, done: true })
    });

    expect(result.status).toBe("succeeded");
    expect(result.state.values).toEqual([6]);
    expect(result.history[0].result?.flowGraphRef).toContain("state:flowGraphs:");
  });

  test("is exported from the SDK surface", () => {
    expect(typeof pamLoop).toBe("function");
    expect(typeof pamLoopAgentRunner).toBe("function");
    expect(typeof pamLoopFlowRunner).toBe("function");
  });
});
