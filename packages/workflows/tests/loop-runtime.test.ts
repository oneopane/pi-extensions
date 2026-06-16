import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createLoopRuntime, type LoopRuntimeOptions } from "../src/loop.js";
import { LoopStore } from "../src/loop-store.js";
import type { AgentLoopAction, LoopSpec } from "../src/loop-types.js";
import { safeKey } from "../src/stable-json.js";

interface TestState {
  status: "pending" | "done";
  output: string;
}

const stateSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["pending", "done"] },
    output: { type: "string" },
  },
  required: ["status", "output"],
  additionalProperties: false,
};

const initialState: TestState = { status: "pending", output: "" };

class FakeAgent {
  calls: Array<{ prompt: string; options: any }> = [];

  constructor(private readonly responses: unknown[] = []) {}

  async run(prompt: string, options: any = {}): Promise<unknown> {
    this.calls.push({ prompt, options });
    const response = this.responses.length ? this.responses.shift() : `result:${prompt}`;
    if (response instanceof Error) throw response;
    if (typeof response === "function") return response(prompt, options);
    return response;
  }
}

async function tempRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-loop-runtime-"));
}

function runtimeOptions(
  root: string,
  agent: FakeAgent,
  overrides: Partial<LoopRuntimeOptions> = {},
): LoopRuntimeOptions {
  return {
    meta: {
      name: "runtime_test",
      durable: {
        loop: {
          stateVersion: "v1",
          stateSchema,
        },
      },
    },
    scriptHash: "script-hash-1",
    cwd: root,
    storeRoot: path.join(root, ".pdw", "loops"),
    agentRunner: agent,
    ...overrides,
  };
}

function basicSpec(
  overrides: Partial<LoopSpec<TestState, { output: string }>> = {},
): LoopSpec<TestState, { output: string }> {
  return {
    key: "runtime-loop",
    initialState,
    route(state) {
      if (state.status === "done") return { type: "complete", result: { output: state.output } };
      return {
        type: "agent",
        key: "extract-plan",
        kind: "arbitrary-extract-kind",
        mode: "read",
        label: "extract plan",
        prompt: "Extract the plan.",
        schema: {
          type: "object",
          properties: { summary: { type: "string" } },
          required: ["summary"],
          additionalProperties: false,
        },
      };
    },
    reduce(state, event) {
      if (event.type === "agent.completed") {
        return { ...state, status: "done", output: JSON.stringify(event.result) };
      }
      return state;
    },
    ...overrides,
  };
}

test("loop runtime executes an agent action, commits state, and persists terminal completion", async () => {
  const root = await tempRoot();
  const agent = new FakeAgent([{ summary: "done" }]);
  const events: string[] = [];
  const loop = createLoopRuntime(
    runtimeOptions(root, agent, {
      onLoopEvent(event) {
        events.push(event.type);
      },
    }),
  );

  const result = await loop(basicSpec());

  assert.equal(result.status, "complete");
  assert.deepEqual(result.result, { output: '{"summary":"done"}' });
  assert.equal(result.actionCount, 1);
  assert.equal(result.executedActionCount, 1);
  assert.equal(result.cachedActionCount, 0);
  assert.deepEqual(
    agent.calls.map((call) => call.prompt),
    ["Extract the plan."],
  );
  assert.equal(agent.calls[0].options.label, "extract plan");
  assert.equal(agent.calls[0].options.replaceTools, true);
  assert.deepEqual(toolNames(agent.calls[0].options.tools), ["find", "grep", "ls", "read"]);
  assert.deepEqual(agent.calls[0].options.schema, {
    type: "object",
    properties: { summary: { type: "string" } },
    required: ["summary"],
    additionalProperties: false,
  });
  assert.deepEqual(events, ["loop.started", "action.started", "action.completed", "state.committed", "loop.completed"]);

  const manifest = await readJson<any>(path.join(root, ".pdw", "loops", safeKey("runtime-loop"), "manifest.json"));
  assert.equal(manifest.status, "complete");
  assert.equal(manifest.revision, 1);
  const state = await readJson<any>(path.join(root, ".pdw", "loops", safeKey("runtime-loop"), "state.json"));
  assert.deepEqual(state.state, { status: "done", output: '{"summary":"done"}' });

  const persistedEvents = await readJsonLines(
    path.join(root, ".pdw", "loops", safeKey("runtime-loop"), "events.jsonl"),
  );
  assert.deepEqual(
    persistedEvents.map((record) => record.event.type),
    ["agent.started", "agent.completed", "loop.completed"],
  );
});

test("loop runtime resumes from persisted state without re-executing a completed action", async () => {
  const root = await tempRoot();
  await createLoopRuntime(runtimeOptions(root, new FakeAgent([{ summary: "first" }])))(basicSpec());

  const agent = new FakeAgent([new Error("should not run")]);
  const result = await createLoopRuntime(runtimeOptions(root, agent))(basicSpec());

  assert.equal(result.status, "complete");
  assert.equal(result.actionCount, 0);
  assert.equal(result.executedActionCount, 0);
  assert.equal(result.cachedActionCount, 0);
  assert.equal(agent.calls.length, 0);
  assert.deepEqual(result.result, { output: '{"summary":"first"}' });
});

test("loop runtime reuses a completed action result when state commit did not happen", async () => {
  const root = await tempRoot();
  const crashingSpec = basicSpec({
    reduce() {
      throw new Error("crash after action result");
    },
  });

  await assert.rejects(
    () => createLoopRuntime(runtimeOptions(root, new FakeAgent([{ summary: "cached" }])))(crashingSpec),
    /crash after action result/,
  );

  const agent = new FakeAgent([new Error("should not run")]);
  const result = await createLoopRuntime(runtimeOptions(root, agent))(basicSpec());

  assert.equal(agent.calls.length, 0);
  assert.equal(result.status, "complete");
  assert.equal(result.actionCount, 1);
  assert.equal(result.executedActionCount, 0);
  assert.equal(result.cachedActionCount, 1);
  assert.deepEqual(result.result, { output: '{"summary":"cached"}' });
});

test("loop runtime fails loudly when an action key is reused with a different action hash", async () => {
  const root = await tempRoot();
  await assert.rejects(
    () =>
      createLoopRuntime(runtimeOptions(root, new FakeAgent([{ summary: "cached" }])))(
        basicSpec({
          reduce() {
            throw new Error("crash after action result");
          },
        }),
      ),
    /crash after action result/,
  );

  const changedPromptSpec = basicSpec({
    route(state) {
      if (state.status === "done") return { type: "complete", result: { output: state.output } };
      return {
        type: "agent",
        key: "extract-plan",
        kind: "arbitrary-extract-kind",
        mode: "read",
        prompt: "Extract a different plan.",
      };
    },
  });

  await assert.rejects(
    () => createLoopRuntime(runtimeOptions(root, new FakeAgent(["unused"])))(changedPromptSpec),
    /action hash conflict for extract-plan/,
  );
});

test("loop runtime rejects reducer output that violates the declared state schema", async () => {
  const root = await tempRoot();
  const invalidReducerSpec = basicSpec({
    reduce() {
      return { status: "done", output: "x", extra: true } as any;
    },
  });

  await assert.rejects(
    () => createLoopRuntime(runtimeOptions(root, new FakeAgent(["x"])))(invalidReducerSpec),
    /reducer output does not match loop state schema: .*additional properties/,
  );
});

test("loop runtime retries incomplete read actions but blocks incomplete write actions", async () => {
  const readRoot = await tempRoot();
  const readAction: AgentLoopAction = {
    type: "agent",
    key: "inspect",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect.",
  };
  await prewriteStartedAction(readRoot, "read-retry-loop", readAction);
  const readSpec = singleActionSpec("read-retry-loop", readAction);
  const readAgent = new FakeAgent(["retry-result"]);

  const readResult = await createLoopRuntime(runtimeOptions(readRoot, readAgent))(readSpec);

  assert.equal(readResult.status, "complete");
  assert.equal(readResult.executedActionCount, 1);
  assert.equal(readAgent.calls.length, 1);

  const writeRoot = await tempRoot();
  const writeAction: AgentLoopAction = {
    type: "agent",
    key: "apply-change",
    kind: "write-kind",
    mode: "write",
    prompt: "Apply change.",
  };
  await prewriteStartedAction(writeRoot, "write-block-loop", writeAction);
  const writeAgent = new FakeAgent(["must-not-run"]);

  const writeResult = await createLoopRuntime(runtimeOptions(writeRoot, writeAgent))(
    singleActionSpec("write-block-loop", writeAction),
  );

  assert.equal(writeResult.status, "blocked");
  assert.match(writeResult.reason ?? "", /write action apply-change is incomplete/);
  assert.equal(writeAgent.calls.length, 0);
});

test("loop runtime handles terminal blocked and failed actions", async () => {
  const blockedRoot = await tempRoot();
  const blocked = await createLoopRuntime(runtimeOptions(blockedRoot, new FakeAgent()))({
    key: "blocked-loop",
    initialState,
    route: () => ({ type: "blocked", reason: "waiting for input", result: { needed: true } }),
    reduce: (state) => state,
  });

  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.reason, "waiting for input");
  assert.deepEqual(blocked.result, { needed: true });

  const failedRoot = await tempRoot();
  const failed = await createLoopRuntime(runtimeOptions(failedRoot, new FakeAgent()))({
    key: "failed-loop",
    initialState,
    route: () => ({ type: "failed", reason: "not recoverable" }),
    reduce: (state) => state,
  });

  assert.equal(failed.status, "failed");
  assert.equal(failed.reason, "not recoverable");
});

test("loop runtime persists agent failures and honors stopOnAgentFailure", async () => {
  const root = await tempRoot();
  const result = await createLoopRuntime(runtimeOptions(root, new FakeAgent([new Error("model failed")])))(basicSpec());

  assert.equal(result.status, "failed");
  assert.equal(result.reason, "model failed");
  const actionRecord = await readJson<any>(
    path.join(root, ".pdw", "loops", safeKey("runtime-loop"), "actions", `${safeKey("extract-plan")}.json`),
  );
  assert.equal(actionRecord.status, "failed");
  assert.equal(actionRecord.error, "model failed");
});

test("loop runtime enforces action and iteration policy limits", async () => {
  const actionRoot = await tempRoot();
  await assert.rejects(
    () =>
      createLoopRuntime(runtimeOptions(actionRoot, new FakeAgent(["never"])))(basicSpec({ policy: { maxActions: 0 } })),
    /loop policy exhausted for runtime-loop/,
  );
  const actionManifest = await readJson<any>(
    path.join(actionRoot, ".pdw", "loops", safeKey("runtime-loop"), "manifest.json"),
  );
  assert.equal(actionManifest.status, "failed");

  const iterationRoot = await tempRoot();
  const stuckSpec: LoopSpec<TestState, unknown> = {
    key: "stuck-loop",
    initialState,
    route: () => ({ type: "agent", key: "inspect", kind: "read-kind", mode: "read", prompt: "Inspect." }),
    reduce: (state) => state,
    policy: { maxIterations: 1 },
  };

  await assert.rejects(
    () => createLoopRuntime(runtimeOptions(iterationRoot, new FakeAgent(["again"])))(stuckSpec),
    /loop policy exhausted for stuck-loop/,
  );
});

test("loop runtime requires durable metadata and synchronous route/reduce callbacks", async () => {
  const root = await tempRoot();
  await assert.rejects(
    () =>
      createLoopRuntime({
        ...runtimeOptions(root, new FakeAgent()),
        meta: { name: "missing_durable" },
      })(basicSpec()),
    /loop\(\) requires meta\.durable\.loop/,
  );

  await assert.rejects(
    () =>
      createLoopRuntime(runtimeOptions(root, new FakeAgent()))(
        basicSpec({ route: async () => ({ type: "complete", result: { output: "async" } }) as any }),
      ),
    /loop\.route must be synchronous/,
  );

  const asyncReduceRoot = await tempRoot();
  await assert.rejects(
    () =>
      createLoopRuntime(runtimeOptions(asyncReduceRoot, new FakeAgent(["x"])))(
        basicSpec({ reduce: async () => ({ status: "done", output: "async" }) as any }),
      ),
    /loop\.reduce must be synchronous/,
  );
});

function singleActionSpec(key: string, action: AgentLoopAction): LoopSpec<TestState, { output: string }> {
  return {
    key,
    initialState,
    route(state) {
      if (state.status === "done") return { type: "complete", result: { output: state.output } };
      return action;
    },
    reduce(state, event) {
      if (event.type === "agent.completed") return { ...state, status: "done", output: String(event.result) };
      return state;
    },
  };
}

async function prewriteStartedAction(root: string, loopKey: string, action: AgentLoopAction): Promise<void> {
  const store = await LoopStore.loadOrCreate<TestState>({
    loopKey,
    workflowName: "runtime_test",
    stateVersion: "v1",
    stateSchema,
    scriptHash: "script-hash-1",
    cwd: root,
    initialState,
    storeRoot: path.join(root, ".pdw", "loops"),
  });
  await store.writeActionStarted(action);
}

function toolNames(tools: Array<{ name: string }>): string[] {
  return tools.map((tool) => tool.name).sort();
}

async function readJson<T = unknown>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function readJsonLines(filePath: string): Promise<any[]> {
  return (await readFile(filePath, "utf8"))
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}
