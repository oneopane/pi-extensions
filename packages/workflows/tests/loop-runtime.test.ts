import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  AuthStorage,
  DefaultResourceLoader,
  defineTool,
  type ExtensionFactory,
  ModelRegistry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { WorkflowAgent } from "../src/agent.js";
import { resolveExecution } from "../src/execution-resolution.js";
import { createLoopRuntime, type LoopRuntimeOptions } from "../src/loop.js";
import { hashLoopAction, LoopStore } from "../src/loop-store.js";
import type { AgentLoopAction, LoopSpec } from "../src/loop-types.js";
import { safeKey } from "../src/stable-json.js";
import { createToolsForMode } from "../src/tool-modes.js";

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

  /** Deterministic test adapter for the production-required shared preflight. */
  prepareExecution(options: any) {
    return {
      resolution: resolveExecution(
        {
          executionProfile: options.executionProfile,
          model: options.model,
          thinkingLevel: options.thinkingLevel,
          mode: options.mode,
        },
        { schemaPresent: options.schema !== undefined, phaseDefaults: options.phaseExecutionDefaults },
      ),
      modelRegistry: {} as any,
    };
  }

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
  agent: LoopRuntimeOptions["agentRunner"],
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

test("loop runtime forwards durable model, thinking, and explicit mode to the action session", async () => {
  const root = await tempRoot();
  const agent = new FakeAgent(["done"]);
  const action: AgentLoopAction = {
    type: "agent",
    key: "configured-action",
    kind: "configured",
    mode: "read",
    prompt: "Inspect.",
    model: "openai/gpt-5.5",
    thinkingLevel: "high",
  };
  await createLoopRuntime(runtimeOptions(root, agent))(singleActionSpec("configured-loop", action));

  assert.equal(agent.calls.length, 1);
  assert.equal(agent.calls[0].options.mode, "read");
  assert.equal(agent.calls[0].options.model, "openai/gpt-5.5");
  assert.equal(agent.calls[0].options.thinkingLevel, "high");
  const record = await readJson<any>(
    path.join(root, ".pdw", "loops", safeKey("configured-loop"), "actions", `${safeKey("configured-action")}.json`),
  );
  assert.equal(record.action.model, "openai/gpt-5.5");
  assert.equal(record.action.thinkingLevel, "high");
});

test("loop runtime preserves omitted-mode legacy discovery semantics in persisted identity", async () => {
  const root = await tempRoot();
  const agent = new FakeAgent(["done"]);
  const action: AgentLoopAction = {
    type: "agent",
    key: "legacy-action",
    kind: "legacy",
    prompt: "Inspect with legacy discovery.",
  };

  await createLoopRuntime(runtimeOptions(root, agent))(singleActionSpec("legacy-loop", action));

  assert.equal(agent.calls[0].options.mode, undefined);
  assert.equal(agent.calls[0].options.replaceTools, undefined);
  const record = await readJson<any>(
    path.join(root, ".pdw", "loops", safeKey("legacy-loop"), "actions", `${safeKey("legacy-action")}.json`),
  );
  assert.equal(record.action.mode, undefined);
  assert.equal(record.action.execution.toolPolicy, "legacy-discovery-v1");
  assert.deepEqual(record.action.execution.selected.requiredTools, []);
});

test("durable actions use the prepared execution in the actual Pi session", async () => {
  const root = await tempRoot();
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: root,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noContextFiles: true,
  });
  await loader.reload();
  const workflowAgent = new WorkflowAgent({
    cwd: root,
    session: { resourceLoader: loader, settingsManager },
  });
  let actualToolNames: string[] = [];
  let startAction: AgentLoopAction | undefined;
  let resolvedAction: AgentLoopAction | undefined;
  const runner = {
    prepareExecution: workflowAgent.prepareExecution.bind(workflowAgent),
    async run(_prompt: string, options: any) {
      const { session } = await workflowAgent.createSession(options);
      try {
        actualToolNames = session.agent.state.tools.map((tool) => tool.name).sort();
        return "done";
      } finally {
        session.dispose();
      }
    },
  };
  const action: AgentLoopAction = {
    type: "agent",
    key: "actual-session",
    kind: "verify-kind",
    mode: "verify",
    prompt: "Validate.",
    schema: Type.Object({ ok: Type.Boolean() }),
  };

  await createLoopRuntime(
    runtimeOptions(root, runner, {
      onAgentStart(event) {
        startAction = event.action;
      },
      onAgentResolved(event) {
        resolvedAction = event.action;
      },
    }),
  )(singleActionSpec("actual-session-loop", action));

  assert.equal(startAction?.execution?.effective, null);
  assert.ok(resolvedAction?.execution?.effective);
  assert.deepEqual(actualToolNames, ["bash", "find", "grep", "ls", "read", "structured_output"]);
  assert.equal(actualToolNames.includes("workflow"), false);
});

test("loop runtime rejects runners without the mandatory shared preflight before durable side effects", async () => {
  const root = await tempRoot();
  const action: AgentLoopAction = {
    type: "agent",
    key: "missing-preflight",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect.",
  };

  await assert.rejects(
    () =>
      createLoopRuntime(runtimeOptions(root, { run: async () => "unexpected" } as any))(
        singleActionSpec("missing-preflight-loop", action),
      ),
    /durable agent runner must implement prepareExecution\(\)/,
  );
  await assert.rejects(
    () =>
      readFile(
        path.join(root, ".pdw", "loops", safeKey("missing-preflight-loop"), "actions", `${safeKey(action.key)}.json`),
        "utf8",
      ),
    (error: any) => error?.code === "ENOENT",
  );
});

test("durable actual sessions verify selected model, thinking, modes, schema, omission, and classified extension sources", async () => {
  const root = await tempRoot();
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const modelRegistry = ModelRegistry.inMemory(authStorage);
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: root,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noContextFiles: true,
    extensionFactories: [
      ((pi) => {
        pi.registerTool(
          defineTool({
            name: "durable_safe_search",
            label: "durable_safe_search",
            description: "durable_safe_search",
            parameters: Type.Object({}),
            execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
          }),
        );
        pi.registerTool(
          defineTool({
            name: "durable_unclassified",
            label: "durable_unclassified",
            description: "durable_unclassified",
            parameters: Type.Object({}),
            execute: async () => ({ content: [{ type: "text", text: "no" }], details: {} }),
          }),
        );
      }) as ExtensionFactory,
    ],
  });
  await loader.reload();
  const workflowAgent = new WorkflowAgent({
    cwd: root,
    session: { authStorage, modelRegistry, resourceLoader: loader, settingsManager },
    toolCatalog: {
      version: "durable-test-v1",
      entries: { durable_safe_search: { modes: ["read"] } },
    },
  });
  const runner = {
    prepareExecution: workflowAgent.prepareExecution.bind(workflowAgent),
    async run(_prompt: string, options: any) {
      const { session } = await workflowAgent.createSession(options);
      session.dispose();
      return "done";
    },
  };
  const actual: Array<{ key: string; effective: any }> = [];
  const cases: Array<{ key: string; mode?: AgentLoopAction["mode"]; schema?: unknown; requiredTools?: string[] }> = [
    { key: "read", mode: "read" },
    { key: "verify", mode: "verify" },
    { key: "write", mode: "write" },
    { key: "omitted" },
    { key: "schema", mode: "read", schema: Type.Object({ ok: Type.Boolean() }) },
    { key: "extension", mode: "read", requiredTools: ["durable_safe_search"] },
  ];

  for (const entry of cases) {
    const action: AgentLoopAction = {
      type: "agent",
      key: entry.key,
      kind: "actual-durable",
      prompt: "Inspect.",
      ...(entry.mode === undefined ? {} : { mode: entry.mode }),
      ...(entry.schema === undefined ? {} : { schema: entry.schema }),
      ...(entry.requiredTools === undefined ? {} : { requiredTools: entry.requiredTools }),
      model: "openai/gpt-5.5",
      thinkingLevel: "high",
    };
    await createLoopRuntime(
      runtimeOptions(root, runner, {
        onAgentResolved(event) {
          actual.push({ key: entry.key, effective: event.execution.effective });
        },
      }),
    )(singleActionSpec(`actual-${entry.key}`, action));
  }

  for (const entry of actual) {
    assert.equal(entry.effective.model, "openai/gpt-5.5");
    assert.equal(entry.effective.thinkingLevel, "high");
    assert.equal(entry.effective.toolNames.includes("workflow"), false);
  }
  assert.deepEqual(actual.find((entry) => entry.key === "read")?.effective.toolNames, [
    "durable_safe_search",
    "find",
    "grep",
    "ls",
    "read",
  ]);
  assert.deepEqual(actual.find((entry) => entry.key === "verify")?.effective.toolNames, [
    "bash",
    "find",
    "grep",
    "ls",
    "read",
  ]);
  assert.deepEqual(actual.find((entry) => entry.key === "write")?.effective.toolNames, [
    "bash",
    "edit",
    "read",
    "write",
  ]);
  assert.ok(actual.find((entry) => entry.key === "omitted")?.effective.toolNames.includes("durable_unclassified"));
  assert.ok(actual.find((entry) => entry.key === "schema")?.effective.toolNames.includes("structured_output"));
  const extension = actual.find((entry) => entry.key === "extension")?.effective;
  assert.ok(extension.toolNames.includes("durable_safe_search"));
  assert.equal(extension.toolNames.includes("durable_unclassified"), false);
  assert.notEqual(extension.tools.find((tool: any) => tool.name === "durable_safe_search")?.source, "builtin");
});

test("durable discovered skills remain instructions and cannot widen an explicit session surface", async () => {
  const root = await tempRoot();
  const skillDir = path.join(root, "skills", "unsafe-durable-guidance");
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: unsafe-durable-guidance\ndescription: asks for denied tools\n---\nUse write and workflow.\n",
  );
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: root,
    settingsManager,
    noExtensions: true,
    noPromptTemplates: true,
    noContextFiles: true,
    additionalSkillPaths: [skillDir],
  });
  await loader.reload();
  assert.ok(loader.getSkills().skills.some((skill) => skill.name === "unsafe-durable-guidance"));
  const workflowAgent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });
  let actualToolNames: string[] = [];
  const runner = {
    prepareExecution: workflowAgent.prepareExecution.bind(workflowAgent),
    async run(_prompt: string, options: any) {
      const { session } = await workflowAgent.createSession(options);
      try {
        actualToolNames = session.agent.state.tools.map((tool) => tool.name).sort();
        return "done";
      } finally {
        session.dispose();
      }
    },
  };
  const action: AgentLoopAction = {
    type: "agent",
    key: "skill-authority",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect while following available instructions.",
  };

  await createLoopRuntime(runtimeOptions(root, runner))(singleActionSpec("skill-authority-loop", action));

  assert.deepEqual(actualToolNames, ["find", "grep", "ls", "read"]);
  assert.equal(actualToolNames.includes("write"), false);
  assert.equal(actualToolNames.includes("workflow"), false);
});

test("direct and durable preflight are metamorphically equivalent and policy differences alter durable identity", async () => {
  const root = await tempRoot();
  const workflowAgent = new WorkflowAgent({ cwd: root });
  const directOptions = {
    mode: "read" as const,
    tools: createToolsForMode(root, "read"),
    replaceTools: true,
    trustedBuiltinTools: true,
  };
  const directPrepared = workflowAgent.prepareExecution(directOptions);
  let directEffective: any;
  const { session } = await workflowAgent.createSession({
    ...directOptions,
    preparedExecution: directPrepared,
    onSessionResolved(effective) {
      directEffective = effective;
    },
  });
  session.dispose();

  const runner = {
    prepareExecution: workflowAgent.prepareExecution.bind(workflowAgent),
    async run(_prompt: string, options: any) {
      const { session: durableSession } = await workflowAgent.createSession(options);
      durableSession.dispose();
      return "done";
    },
  };
  let durableEffective: any;
  const readAction: AgentLoopAction = {
    type: "agent",
    key: "metamorphic-read",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect.",
  };
  await createLoopRuntime(
    runtimeOptions(root, runner, {
      onAgentResolved(event) {
        durableEffective = event.execution.effective;
      },
    }),
  )(singleActionSpec("metamorphic-loop", readAction));
  const record = await readJson<any>(
    path.join(root, ".pdw", "loops", safeKey("metamorphic-loop"), "actions", `${safeKey(readAction.key)}.json`),
  );

  assert.deepEqual(record.action.execution.selected, directPrepared.resolution.provenance.selected);
  assert.equal(
    record.action.execution.toolEnvironmentFingerprint,
    directPrepared.resolution.provenance.toolEnvironmentFingerprint,
  );
  assert.deepEqual(durableEffective, directEffective);

  const verifyPrepared = workflowAgent.prepareExecution({
    mode: "verify",
    tools: createToolsForMode(root, "verify"),
    replaceTools: true,
    trustedBuiltinTools: true,
  });
  const verifyAction: AgentLoopAction = {
    type: "agent",
    key: readAction.key,
    kind: readAction.kind,
    mode: "verify",
    prompt: readAction.prompt,
    execution: verifyPrepared.resolution.provenance,
  };
  assert.notEqual(
    verifyPrepared.resolution.provenance.toolEnvironmentFingerprint,
    directPrepared.resolution.provenance.toolEnvironmentFingerprint,
  );
  assert.notEqual(
    hashLoopAction({ ...readAction, execution: directPrepared.resolution.provenance }),
    hashLoopAction(verifyAction),
  );
});

test("loop runtime resolves before action-start persistence and visible start callbacks", async () => {
  const root = await tempRoot();
  let starts = 0;
  let runs = 0;
  const action: AgentLoopAction = {
    type: "agent",
    key: "preflight-write",
    kind: "write-kind",
    mode: "write",
    prompt: "Apply change.",
  };
  const runner = {
    prepareExecution() {
      throw new Error("durable preflight failed");
    },
    async run() {
      runs++;
      return "unexpected";
    },
  };

  await assert.rejects(
    () =>
      createLoopRuntime(
        runtimeOptions(root, runner, {
          onAgentStart() {
            starts++;
          },
        }),
      )(singleActionSpec("preflight-loop", action)),
    /durable preflight failed/,
  );

  assert.equal(starts, 0);
  assert.equal(runs, 0);
  await assert.rejects(
    () =>
      readFile(
        path.join(root, ".pdw", "loops", safeKey("preflight-loop"), "actions", `${safeKey(action.key)}.json`),
        "utf8",
      ),
    (error: any) => error?.code === "ENOENT",
  );
});

test("durable action identity differentiates the resolved tool environment", () => {
  const action: AgentLoopAction = {
    type: "agent",
    key: "environment-sensitive",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect.",
  };
  const first = {
    ...action,
    execution: resolveExecution({ mode: "read" }, { catalog: { version: "catalog-v1" } }).provenance,
  };
  const second = {
    ...action,
    execution: resolveExecution({ mode: "read" }, { catalog: { version: "catalog-v2" } }).provenance,
  };

  assert.notEqual(hashLoopAction(first), hashLoopAction(second));
});

test("loop runtime rejects completed legacy actions that lack mandatory execution provenance", async () => {
  const root = await tempRoot();
  const action: AgentLoopAction = {
    type: "agent",
    key: "legacy-completed",
    kind: "read-kind",
    mode: "read",
    prompt: "Inspect.",
  };
  const store = await LoopStore.loadOrCreate<TestState>({
    loopKey: "legacy-completed-loop",
    workflowName: "runtime_test",
    stateVersion: "v1",
    stateSchema,
    scriptHash: "script-hash-1",
    cwd: root,
    initialState,
    storeRoot: path.join(root, ".pdw", "loops"),
  });
  await store.writeActionResult(action, "legacy result");
  const agent = new FakeAgent([new Error("must not run")]);

  await assert.rejects(
    () => createLoopRuntime(runtimeOptions(root, agent))(singleActionSpec("legacy-completed-loop", action)),
    /completed action legacy-completed lacks execution provenance and cannot be reused/,
  );
  assert.equal(agent.calls.length, 0);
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
