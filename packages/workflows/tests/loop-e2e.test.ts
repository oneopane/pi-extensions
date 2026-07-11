import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveExecution } from "../src/execution-resolution.js";
import { LoopStore } from "../src/loop-store.js";
import type { AgentLoopAction } from "../src/loop-types.js";
import { safeKey } from "../src/stable-json.js";
import { runWorkflow } from "../src/workflow.js";

interface E2EState {
  status: "pending" | "done";
  summary: string;
}

const stateSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["pending", "done"] },
    summary: { type: "string" },
  },
  required: ["status", "summary"],
  additionalProperties: false,
};

class InspectingAgent {
  calls: Array<{ prompt: string; options: any }> = [];

  constructor(private readonly responses: unknown[] = []) {}

  /** Deterministic adapter for mandatory durable preflight. */
  prepareExecution(options: any) {
    return {
      resolution: resolveExecution(
        { model: options.model, thinkingLevel: options.thinkingLevel, mode: options.mode },
        { schemaPresent: options.schema !== undefined, phaseDefaults: options.phaseExecutionDefaults },
      ),
      modelRegistry: {} as any,
    };
  }

  async run(prompt: string, options: any = {}): Promise<unknown> {
    this.calls.push({ prompt, options });
    const response = this.responses.length ? this.responses.shift() : { summary: `summary:${prompt}` };
    if (response instanceof Error) throw response;
    if (typeof response === "function") return response(prompt, options);
    return response;
  }
}

async function tempRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-loop-e2e-"));
}

test("durable loop e2e creates files, uses read tools, and resumes from persisted completion", async () => {
  const root = await tempRoot();
  const loopKey = "e2e-plan-loop";
  const agent = new InspectingAgent([{ summary: "alpha" }]);

  const first = await runWorkflow(e2eScript({ loopKey }), {
    cwd: root,
    loopStoreRoot: loopRoot(root),
    agent,
  });

  assert.equal(first.loopCount, 1);
  assert.equal(first.loopActionCount, 1);
  assert.equal(first.loopExecutedActionCount, 1);
  assert.equal(first.loopCachedActionCount, 0);
  assert.equal(first.agentCount, 1);
  assert.deepEqual(toolNames(agent.calls[0].options.tools), ["find", "grep", "ls", "read"]);

  const paths = loopPaths(root, loopKey, "extract-plan");
  const manifest = await readJson<any>(paths.manifest);
  const state = await readJson<any>(paths.state);
  const action = await readJson<any>(paths.action);
  const result = await readJson<any>(paths.result);
  const events = await readJsonLines(paths.events);

  assert.equal(manifest.status, "complete");
  assert.equal(manifest.revision, 1);
  assert.deepEqual(state.state, { status: "done", summary: "alpha" });
  assert.equal(action.status, "completed");
  assert.equal(action.kind, "extract-user-kind");
  assert.equal(action.mode, "read");
  assert.deepEqual(result.result, { summary: "alpha" });
  assert.deepEqual(
    events.map((record) => record.event.type),
    ["agent.started", "agent.completed", "loop.completed"],
  );

  const secondAgent = new InspectingAgent([new Error("should not run")]);
  const second = await runWorkflow(e2eScript({ loopKey }), {
    cwd: root,
    loopStoreRoot: loopRoot(root),
    agent: secondAgent,
  });

  assert.equal(second.agentCount, 0);
  assert.equal(second.loopCount, 1);
  assert.equal(second.loopActionCount, 0);
  assert.equal(second.loopExecutedActionCount, 0);
  assert.equal(secondAgent.calls.length, 0);
  assert.deepEqual(json((second.result as { result?: unknown }).result), { summary: "alpha" });
});

test("durable loop e2e reuses a cached completed action after interruption before state commit", async () => {
  const root = await tempRoot();
  const loopKey = "e2e-cached-action-loop";

  await assert.rejects(
    () =>
      runWorkflow(e2eScript({ loopKey, crashInReduce: true }), {
        cwd: root,
        loopStoreRoot: loopRoot(root),
        agent: new InspectingAgent([{ summary: "cached" }]),
      }),
    /simulated reducer crash/,
  );

  const agent = new InspectingAgent([new Error("should not run")]);
  const resumed = await runWorkflow(e2eScript({ loopKey }), {
    cwd: root,
    loopStoreRoot: loopRoot(root),
    agent,
  });

  assert.equal(agent.calls.length, 0);
  assert.equal(resumed.loopActionCount, 1);
  assert.equal(resumed.loopExecutedActionCount, 0);
  assert.equal(resumed.loopCachedActionCount, 1);
  assert.deepEqual(json((resumed.result as { result?: unknown }).result), { summary: "cached" });

  const events = await readJsonLines(loopPaths(root, loopKey, "extract-plan").events);
  assert.ok(events.some((record) => record.event.type === "agent.completed" && record.event.cached === true));
});

test("durable loop e2e fails on action hash conflicts and invalid reducer state", async () => {
  const conflictRoot = await tempRoot();
  const loopKey = "e2e-conflict-loop";
  await assert.rejects(
    () =>
      runWorkflow(e2eScript({ loopKey, crashInReduce: true }), {
        cwd: conflictRoot,
        loopStoreRoot: loopRoot(conflictRoot),
        agent: new InspectingAgent([{ summary: "cached" }]),
      }),
    /simulated reducer crash/,
  );

  await assert.rejects(
    () =>
      runWorkflow(e2eScript({ loopKey, prompt: "Extract a different plan." }), {
        cwd: conflictRoot,
        loopStoreRoot: loopRoot(conflictRoot),
        agent: new InspectingAgent([{ summary: "unused" }]),
      }),
    /action hash conflict for extract-plan/,
  );

  const invalidRoot = await tempRoot();
  await assert.rejects(
    () =>
      runWorkflow(e2eScript({ loopKey: "e2e-invalid-state-loop", invalidReducerState: true }), {
        cwd: invalidRoot,
        loopStoreRoot: loopRoot(invalidRoot),
        agent: new InspectingAgent([{ summary: "invalid" }]),
      }),
    /reducer output does not match loop state schema: .*additional properties/,
  );
});

test("durable loop e2e blocks incomplete write actions without rerunning them", async () => {
  const root = await tempRoot();
  const loopKey = "e2e-write-block-loop";
  const writeAction: AgentLoopAction = {
    type: "agent",
    key: "apply-change",
    kind: "extract-user-kind",
    mode: "write",
    label: "extract plan",
    prompt: "Extract the plan.",
    schema: actionSchema,
  };
  const store = await LoopStore.loadOrCreate<E2EState>({
    loopKey,
    workflowName: "e2e_loop_fixture",
    stateVersion: "v1",
    stateSchema,
    scriptHash: "seed-script-hash",
    cwd: root,
    initialState: { status: "pending", summary: "" },
    storeRoot: loopRoot(root),
  });
  await store.writeActionStarted(writeAction);

  const agent = new InspectingAgent([new Error("should not run")]);
  const result = await runWorkflow(e2eScript({ loopKey, actionKey: "apply-change", mode: "write" }), {
    cwd: root,
    loopStoreRoot: loopRoot(root),
    agent,
  });

  assert.equal(agent.calls.length, 0);
  assert.equal((result.result as { status?: string }).status, "blocked");
  assert.match((result.result as { reason?: string }).reason ?? "", /write action apply-change is incomplete/);
  assert.equal((await readJson<any>(loopPaths(root, loopKey, "apply-change").manifest)).status, "blocked");
});

test("durable loop e2e propagates aborts during loop agent actions", async () => {
  const root = await tempRoot();
  const controller = new AbortController();
  const agent = new InspectingAgent([
    () => {
      controller.abort();
      return { summary: "aborted" };
    },
  ]);

  await assert.rejects(
    () =>
      runWorkflow(e2eScript({ loopKey: "e2e-abort-loop" }), {
        cwd: root,
        loopStoreRoot: loopRoot(root),
        agent,
        signal: controller.signal,
      }),
    /workflow aborted/,
  );
  assert.equal(agent.calls.length, 1);
});

const actionSchema = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
  additionalProperties: false,
};

function e2eScript({
  loopKey,
  actionKey = "extract-plan",
  mode = "read",
  prompt = "Extract the plan.",
  crashInReduce = false,
  invalidReducerState = false,
}: {
  loopKey: string;
  actionKey?: string;
  mode?: "read" | "verify" | "write";
  prompt?: string;
  crashInReduce?: boolean;
  invalidReducerState?: boolean;
}): string {
  return `export const meta = {
  name: 'e2e_loop_fixture',
  description: 'Durable loop end-to-end fixture',
  durable: {
    loop: {
      stateVersion: 'v1',
      stateSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'done'] },
          summary: { type: 'string' }
        },
        required: ['status', 'summary'],
        additionalProperties: false
      }
    }
  }
}

return await loop({
  key: '${loopKey}',
  initialState: { status: 'pending', summary: '' },
  route(state) {
    if (state.status === 'done') return { type: 'complete', result: { summary: state.summary } }
    return {
      type: 'agent',
      key: '${actionKey}',
      kind: 'extract-user-kind',
      mode: '${mode}',
      label: 'extract plan',
      prompt: '${prompt}',
      schema: {
        type: 'object',
        properties: { summary: { type: 'string' } },
        required: ['summary'],
        additionalProperties: false
      }
    }
  },
  reduce(state, event) {
    if (event.type === 'agent.completed') {
      ${crashInReduce ? "throw new Error('simulated reducer crash')" : ""}
      ${invalidReducerState ? "return { status: 'done', summary: event.result.summary, extra: true }" : ""}
      return { status: 'done', summary: event.result.summary }
    }
    return state
  },
  policy: { maxActions: 5 }
})`;
}

function loopRoot(root: string): string {
  return path.join(root, ".pdw", "loops");
}

function loopPaths(root: string, loopKey: string, actionKey: string) {
  const loopDir = path.join(loopRoot(root), safeKey(loopKey));
  const actionFile = `${safeKey(actionKey)}.json`;
  return {
    loopDir,
    manifest: path.join(loopDir, "manifest.json"),
    events: path.join(loopDir, "events.jsonl"),
    state: path.join(loopDir, "state.json"),
    action: path.join(loopDir, "actions", actionFile),
    result: path.join(loopDir, "results", actionFile),
  };
}

function toolNames(tools: Array<{ name: string }>): string[] {
  return tools.map((tool) => tool.name).sort();
}

function json(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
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
