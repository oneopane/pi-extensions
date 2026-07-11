import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveExecution } from "../src/execution-resolution.js";
import { safeKey } from "../src/stable-json.js";
import { runWorkflow, WORKFLOW_THINKING_LEVELS } from "../src/workflow.js";

function prepareExecution(options: any) {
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

const fakeAgent = {
  prepareExecution,
  async run(prompt: string): Promise<string> {
    return `result:${prompt}`;
  },
};

async function tempLoopRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-workflow-runtime-"));
}

test("runWorkflow accepts metadata without phases and records runtime phases", async () => {
  const result = await runWorkflow(
    `export const meta = {
  name: 'dynamic_demo',
  description: 'Use runtime phases'
}

phase('Scan')
const scan = await agent('scan', { label: 'scan' })
return { scan }
`,
    { agent: fakeAgent },
  );

  assert.deepEqual(result.phases, ["Scan"]);
  assert.equal(result.agentCount, 1);
  assert.equal((result.result as { scan: string }).scan, "result:scan");
});

test("runWorkflow injects explicit phase defaults separately from workflow and parent defaults", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let capturedOptions: any;
  await runWorkflow(
    `export const meta = { name: 'phase_defaults', description: 'explicit phase defaults' }
phase('Review')
await agent('review', { label: 'review' })
return { ok: true }
`,
    {
      cwd: root,
      artifactRoot,
      runId: "phase-defaults",
      agent: {
        async run(_prompt: string, options: any): Promise<string> {
          capturedOptions = options;
          return "reviewed";
        },
      },
      phaseExecutionDefaults: { Review: { thinkingLevel: "medium", mode: "read" } },
      workflowExecutionDefaults: { thinkingLevel: "high", mode: "verify" },
      session: { thinkingLevel: "low" },
    },
  );

  assert.deepEqual(capturedOptions.phaseExecutionDefaults, { thinkingLevel: "medium", mode: "read" });
  const manifest = JSON.parse(
    await readFile(path.join(artifactRoot, "runs", "phase-defaults", "manifest.json"), "utf8"),
  );
  assert.equal(manifest.agents[0].execution.selected.thinkingLevel, "medium");
  assert.equal(manifest.agents[0].execution.selected.mode, "read");
});

test("runWorkflow records loop-created phases without skipped conditional phases", async () => {
  const result = await runWorkflow(
    `export const meta = {
  name: 'loop_demo',
  description: 'Create phases from work items',
  phases: [{ title: 'Review' }]
}

if (args.needsReview) {
  phase('Review')
  await agent('review', { label: 'review' })
}

for (const area of args.areas) {
  phase('Inspect ' + area)
  await agent('inspect ' + area, { label: 'inspect ' + area })
}

return { ok: true }
`,
    {
      args: { needsReview: false, areas: ["API", "UI"] },
      agent: fakeAgent,
    },
  );

  assert.deepEqual(result.phases, ["Inspect API", "Inspect UI"]);
  assert.equal(result.agentCount, 2);
});

test("runWorkflow emits one truthful provenance object across direct events and summaries", async () => {
  const root = await tempLoopRoot();
  const starts: any[] = [];
  const resolved: any[] = [];
  const ends: any[] = [];
  const actual = {
    model: "test-provider/test-model",
    thinkingLevel: "medium",
    toolNames: ["find", "grep", "ls", "read"],
    tools: ["find", "grep", "ls", "read"].map((name) => ({ name, source: "builtin" })),
  };
  const result = await runWorkflow(
    `export const meta = { name: 'direct_provenance', description: 'direct provenance surfaces' }
await agent('inspect', { label: 'inspect', mode: 'read' })
return { ok: true }
`,
    {
      cwd: root,
      artifactRoot: path.join(root, "artifacts"),
      runId: "direct-provenance",
      agent: {
        async run(_prompt: string, options: any): Promise<string> {
          options.onSessionResolved?.(actual);
          return "done";
        },
      },
      onAgentStart: (event) => starts.push(event),
      onAgentResolved: (event) => resolved.push(event),
      onAgentEnd: (event) => ends.push(event),
    },
  );

  assert.equal(starts[0].execution.version, 1);
  assert.equal(starts[0].execution.effective, null);
  assert.deepEqual(resolved[0].execution.effective, actual);
  assert.deepEqual(ends[0].execution, resolved[0].execution);
  assert.deepEqual(result.artifactSummary?.agents[0].execution, resolved[0].execution);
});

test("runWorkflow injects loop and records durable actual execution provenance", async () => {
  const root = await tempLoopRoot();
  const resolvedEvents: any[] = [];
  const resolvingAgent = {
    prepareExecution,
    async run(prompt: string, options: any): Promise<string> {
      options.onSessionResolved?.({
        model: "test-provider/test-model",
        thinkingLevel: "medium",
        toolNames: ["find", "grep", "ls", "read"],
        tools: ["find", "grep", "ls", "read"].map((name) => ({ name, source: "builtin" })),
      });
      return `result:${prompt}`;
    },
  };
  const result = await runWorkflow(
    `export const meta = {
  name: 'loop_only_demo',
  description: 'Use only the durable loop primitive',
  durable: {
    loop: {
      stateVersion: 'v1',
      stateSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'done'] },
          output: { type: 'string' }
        },
        required: ['status', 'output'],
        additionalProperties: false
      }
    }
  }
}

return await loop({
  key: 'workflow-loop-only',
  initialState: { status: 'pending', output: '' },
  route(state) {
    if (state.status === 'done') return { type: 'complete', result: { output: state.output } }
    return { type: 'agent', key: 'extract', kind: 'custom-kind', mode: 'read', prompt: 'extract data' }
  },
  reduce(state, event) {
    if (event.type === 'agent.completed') return { status: 'done', output: event.result }
    return state
  }
})
`,
    {
      agent: resolvingAgent,
      cwd: root,
      loopStoreRoot: path.join(root, ".pdw", "loops"),
      artifactRoot: path.join(root, ".pdw", "runs"),
      runId: "durable-resolution",
      onAgentResolved(event) {
        resolvedEvents.push(event);
      },
    },
  );

  assert.equal(result.agentCount, 1);
  assert.equal(result.loopCount, 1);
  assert.equal(result.loopActionCount, 1);
  assert.equal(result.loopExecutedActionCount, 1);
  assert.equal(result.loopCachedActionCount, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(result.result)), {
    key: "workflow-loop-only",
    status: "complete",
    revision: 1,
    result: { output: "result:extract data" },
    actionCount: 1,
    executedActionCount: 1,
    cachedActionCount: 0,
    iterationCount: 2,
  });
  assert.deepEqual(
    resolvedEvents.map((event) => event.execution.effective),
    [
      {
        model: "test-provider/test-model",
        thinkingLevel: "medium",
        toolNames: ["find", "grep", "ls", "read"],
        tools: ["find", "grep", "ls", "read"].map((name) => ({ name, source: "builtin" })),
      },
    ],
  );
  assert.ok(result.artifactManifestPath);
  const manifest = JSON.parse(await readFile(result.artifactManifestPath, "utf8"));
  assert.deepEqual(manifest.agents[0].execution.effective, resolvedEvents[0].execution.effective);

  const persisted = (
    await readFile(path.join(root, ".pdw", "loops", safeKey("workflow-loop-only"), "events.jsonl"), "utf8")
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line).event)
    .filter((event) => event.type.startsWith("agent."));
  assert.deepEqual(
    persisted.map((event) => event.type),
    ["agent.started", "agent.resolved", "agent.completed"],
  );
  assert.equal(persisted[0].execution.effective, null);
  assert.deepEqual(persisted[1].execution.effective, resolvedEvents[0].execution.effective);
  assert.deepEqual(persisted[2].execution, persisted[1].execution);
});

test("runWorkflow accepts loop-only resumes without launching a new subagent", async () => {
  const root = await tempLoopRoot();
  const script = `export const meta = {
  name: 'loop_resume_demo',
  description: 'Resume a completed durable loop',
  durable: {
    loop: {
      stateVersion: 'v1',
      stateSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'done'] },
          output: { type: 'string' }
        },
        required: ['status', 'output'],
        additionalProperties: false
      }
    }
  }
}

return await loop({
  key: 'workflow-loop-resume',
  initialState: { status: 'pending', output: '' },
  route(state) {
    if (state.status === 'done') return { type: 'complete', result: { output: state.output } }
    return { type: 'agent', key: 'extract', kind: 'custom-kind', mode: 'read', prompt: 'extract data' }
  },
  reduce(state, event) {
    if (event.type === 'agent.completed') return { status: 'done', output: event.result }
    return state
  }
})
`;

  await runWorkflow(script, { agent: fakeAgent, cwd: root, loopStoreRoot: path.join(root, ".pdw", "loops") });
  const second = await runWorkflow(script, {
    agent: {
      async run() {
        throw new Error("should not run");
      },
    },
    cwd: root,
    loopStoreRoot: path.join(root, ".pdw", "loops"),
  });

  assert.equal(second.agentCount, 0);
  assert.equal(second.loopCount, 1);
  assert.equal(second.loopActionCount, 0);
  assert.deepEqual(JSON.parse(JSON.stringify((second.result as { result?: unknown }).result)), {
    output: "result:extract data",
  });
});

test("runWorkflow rejects unawaited nested agent promises before returning details", async () => {
  let ended = 0;

  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = {
  name: 'promise_leak',
  description: 'Return an unawaited agent promise'
}

phase('Leak promise')
const scan = agent('scan', { label: 'scan' })
return { scan }
`,
        {
          agent: fakeAgent,
          onAgentEnd() {
            ended++;
          },
        },
      ),
    /workflow result must be structured-cloneable; did you forget to await agent\(\), loop\(\), parallel\(\), or pipeline\(\)\?.*(Promise.*cloned|can not be cloned)/,
  );

  assert.equal(ended, 1);
});

test("runWorkflow rejects non-string runtime phase titles", async () => {
  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = {
  name: 'bad_phase',
  description: 'Use a non-string phase title'
}

phase(Promise.resolve('Scan'))
return { ok: true }
`,
        { agent: fakeAgent },
      ),
    /phase title must be a string/,
  );
});

test("runWorkflow allows prompts that mention nondeterministic API names", async () => {
  const result = await runWorkflow(
    `export const meta = {
  name: 'prompt_mentions',
  description: 'Ask about Date.now(), Math.random(), and new Date() usage'
}

phase('Catalog mentions')
const scan = await agent('Catalog Date.now(), Math.random(), and new Date() usage', { label: 'scan' })
return { scan }
`,
    { agent: fakeAgent },
  );

  assert.equal(
    (result.result as { scan: string }).scan,
    "result:Catalog Date.now(), Math.random(), and new Date() usage",
  );
});

test("runWorkflow persists direct agent artifacts and exposes artifacts global", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  const agent = {
    async run(prompt: string, options: any = {}): Promise<string> {
      options.onSessionEvent?.({ at: 1, type: "text_delta", text: "session text" });
      options.onSessionEvent?.({ at: 2, type: "thinking_delta", text: "private thought" });
      options.onSessionEvent?.({ at: 3, type: "tool_start", toolCallId: "tool-1", toolName: "read" });
      return `artifact:${prompt}`;
    },
  };

  const result = await runWorkflow(
    `export const meta = {
  name: 'artifact_runtime',
  description: 'Persist direct artifacts'
}

phase('Scan')
const scan = await agent('scan prompt', { key: 'repo-inventory', label: 'repo inventory', mode: 'read' })
const refs = await artifacts.list()
const resultRef = refs.find((ref) => ref.endsWith('/result.md'))
const eventsRef = refs.find((ref) => ref.endsWith('/events.jsonl'))
const text = await artifacts.read(resultRef)
const events = await artifacts.read(eventsRef)
const summary = await artifacts.summary()
return { scan, resultRef, text, events, summary, manifestPath: artifacts.manifestPath, runDir: artifacts.runDir }
`,
    { agent, cwd: root, artifactRoot, runId: "runtime-artifacts-1" },
  );

  const value = result.result as any;
  assert.equal(value.scan, "artifact:scan prompt");
  assert.equal(value.text, "artifact:scan prompt");
  assert.match(value.resultRef, /^agents\/001-/);
  assert.match(value.events, /text_delta/);
  assert.match(value.events, /textOmitted/);
  assert.doesNotMatch(value.events, /private thought/);
  assert.equal(value.summary.agentCount, 1);
  assert.equal(value.summary.agents[0].resultRef, value.resultRef);
  assert.equal(value.manifestPath, result.artifactManifestPath);
  assert.equal(value.runDir, result.artifactRunDir);
  assert.equal(result.workflowResultRef, "workflow-result.json");
});

test("runWorkflow writes structured direct agent results to result.json", async () => {
  const root = await tempLoopRoot();
  const result = await runWorkflow(
    `export const meta = {
  name: 'structured_artifact_runtime',
  description: 'Persist structured artifacts'
}

const data = await agent('return data', {
  key: 'structured',
  label: 'structured',
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }
})
const summary = await artifacts.summary()
return { data, resultRef: summary.agents[0].resultRef, json: await artifacts.read(summary.agents[0].resultRef) }
`,
    {
      cwd: root,
      artifactRoot: path.join(root, "artifacts"),
      runId: "runtime-artifacts-json",
      agent: {
        async run(): Promise<any> {
          return { ok: true };
        },
      },
    },
  );

  const value = result.result as any;
  assert.equal(value.resultRef.endsWith("/result.json"), true);
  assert.deepEqual(JSON.parse(value.json), { ok: true });
});

test("runWorkflow validates direct agent key mode and reuse options", async () => {
  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'bad_agent_options', description: 'bad options' }
await agent('scan', { label: 'scan', mode: 'audit' })
return { ok: true }
`,
        { agent: fakeAgent },
      ),
    /agent mode must be one of/,
  );

  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'bad_reuse_options', description: 'bad reuse' }
await agent('scan', { label: 'scan', mode: 'write', reuse: 'required' })
return { ok: true }
`,
        { agent: fakeAgent },
      ),
    /requires mode: 'read'/,
  );
});

test("runWorkflow rejects generated raw-tool and recursive-workflow option bypasses", async () => {
  const invalidOptions = [
    { requiredTools: ["safe_search"] },
    { tools: ["read"] },
    { tools: ["workflow"] },
    { replaceTools: true },
    { isolation: "worktree" },
    { agentType: "reviewer" },
  ];
  for (const options of invalidOptions) {
    await assert.rejects(
      () =>
        runWorkflow(
          `export const meta = { name: 'raw_option_rejection', description: 'reject raw tools' }
await agent('inspect', ${JSON.stringify(options)})
return { ok: true }`,
          { agent: fakeAgent },
        ),
      /agent options contains unsupported field/,
    );
  }
});

test("runWorkflow validates the staged thinking-level contract and preserves legacy calls", async () => {
  const accepted: string[] = [];
  for (const thinkingLevel of WORKFLOW_THINKING_LEVELS) {
    const result = await runWorkflow(
      `export const meta = { name: 'thinking_${thinkingLevel}', description: 'validate thinking' }
const value = await agent('scan', { label: 'scan', thinkingLevel: '${thinkingLevel}' })
return { value }
`,
      {
        agent: {
          async run(): Promise<string> {
            accepted.push(thinkingLevel);
            return "ok";
          },
        },
      },
    );
    assert.equal((result.result as { value: string }).value, "ok");
  }
  assert.deepEqual(accepted, [...WORKFLOW_THINKING_LEVELS]);

  let legacyModel = "";
  const legacy = await runWorkflow(
    `export const meta = { name: 'legacy_execution_options', description: 'keep old scripts valid' }
const value = await agent('scan', { label: 'scan', model: 'openai/gpt-5.6-sol' })
return { value }
`,
    {
      agent: {
        async run(_prompt: string, options: { model?: string }): Promise<string> {
          legacyModel = options.model ?? "";
          return "legacy";
        },
      },
    },
  );
  assert.equal((legacy.result as { value: string }).value, "legacy");
  assert.equal(legacyModel, "openai/gpt-5.6-sol");

  let invalidCalls = 0;
  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'invalid_thinking', description: 'reject unsupported thinking' }
await agent('scan', { label: 'scan', thinkingLevel: 'max' })
return { ok: true }
`,
        {
          agent: {
            async run(): Promise<string> {
              invalidCalls++;
              return "unexpected";
            },
          },
        },
      ),
    /agent thinkingLevel must be one of: off, minimal, low, medium, high, xhigh/,
  );
  assert.equal(invalidCalls, 0);
});

test("runWorkflow passes read-mode tools when direct agent mode is specified", async () => {
  const calls: any[] = [];
  const result = await runWorkflow(
    `export const meta = { name: 'read_mode_tools', description: 'read mode tools' }
const scan = await agent('scan', { label: 'scan', mode: 'read' })
return { scan }
`,
    {
      agent: {
        async run(prompt: string, options: any = {}): Promise<string> {
          calls.push(options);
          return `ok:${prompt}`;
        },
      },
    },
  );

  assert.equal((result.result as any).scan, "ok:scan");
  assert.equal(calls[0].replaceTools, true);
  assert.equal(calls[0].mode, "read");
  assert.ok(Array.isArray(calls[0].tools));
});

test("runWorkflow reuses read-mode direct agents with reuse auto", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let calls = 0;
  const script = `export const meta = { name: 'direct_reuse_auto', description: 'reuse direct reads' }
const scan = await agent('scan repo', { key: 'scan', label: 'scan', mode: 'read', reuse: 'auto' })
return { scan }
`;

  const first = await runWorkflow(script, {
    cwd: root,
    artifactRoot,
    runId: "direct-reuse-1",
    agent: {
      async run(prompt: string): Promise<string> {
        calls++;
        return `fresh:${prompt}`;
      },
    },
  });
  assert.equal((first.result as any).scan, "fresh:scan repo");
  assert.equal(calls, 1);

  const second = await runWorkflow(script, {
    cwd: root,
    artifactRoot,
    runId: "direct-reuse-2",
    agent: {
      async run(): Promise<string> {
        throw new Error("should not run on cache hit");
      },
    },
  });

  assert.equal((second.result as any).scan, "fresh:scan repo");
  assert.equal(second.artifactSummary?.agents[0]?.status, "cached");
});

test("runWorkflow cache identity includes declared execution and tool environment", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let calls = 0;
  const run = (thinkingLevel: string) =>
    runWorkflow(
      `export const meta = { name: 'execution_cache_identity', description: 'cache execution identity' }
const scan = await agent('scan repo', { key: 'scan', label: 'scan', mode: 'read', reuse: 'auto', executionProfile: 'scout', thinkingLevel: '${thinkingLevel}' })
return { scan }
`,
      {
        cwd: root,
        artifactRoot,
        runId: `execution-cache-${thinkingLevel}`,
        agent: {
          async run(): Promise<string> {
            calls++;
            return `run-${calls}`;
          },
        },
        executionProfiles: { scout: {} },
      },
    );

  const low = await run("low");
  const high = await run("high");
  assert.equal((low.result as any).scan, "run-1");
  assert.equal((high.result as any).scan, "run-2");
  assert.equal(calls, 2);

  const manifest = JSON.parse(
    await readFile(path.join(artifactRoot, "runs", "execution-cache-high", "manifest.json"), "utf8"),
  );
  assert.equal(manifest.agents[0].execution.requested.executionProfile, "scout");
  assert.equal(manifest.agents[0].execution.requested.thinkingLevel, "high");
  assert.deepEqual(manifest.agents[0].execution.effectiveToolNames, ["find", "grep", "ls", "read"]);
  assert.match(manifest.agents[0].execution.toolEnvironmentFingerprint, /^[a-f0-9]{64}$/);
});

test("runWorkflow cache identity normalizes equivalent reordered catalog requirements", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let calls = 0;
  const catalog = {
    version: "cache-normalization-v1",
    entries: {
      alpha_search: { modes: ["read" as const] },
      beta_search: { modes: ["read" as const] },
    },
  };
  const makeAgent = (requiredTools: string[]) => ({
    prepareExecution(options: any) {
      return {
        resolution: resolveExecution(
          { executionProfile: options.executionProfile, mode: options.mode },
          {
            profiles: { scout: { requiredTools } },
            catalog,
            availableTools: [
              { name: "alpha_search", source: "sdk" },
              { name: "beta_search", source: "sdk" },
            ],
          },
        ),
        modelRegistry: {} as any,
      };
    },
    async run(): Promise<string> {
      calls++;
      return `run-${calls}`;
    },
  });
  const script = `export const meta = { name: 'normalized_execution_cache', description: 'normalize execution identity' }
return await agent('scan repo', { key: 'scan', label: 'scan', mode: 'read', reuse: 'auto', executionProfile: 'scout' })`;

  const first = await runWorkflow(script, {
    cwd: root,
    artifactRoot,
    runId: "normalized-cache-first",
    agent: makeAgent(["beta_search", "alpha_search"]),
    executionProfiles: { scout: {} },
  });
  const second = await runWorkflow(script, {
    cwd: root,
    artifactRoot,
    runId: "normalized-cache-second",
    agent: makeAgent(["alpha_search", "beta_search"]),
    executionProfiles: { scout: {} },
  });

  assert.equal(first.result, "run-1");
  assert.equal(second.result, "run-1");
  assert.equal(calls, 1);
  assert.equal(second.artifactSummary?.agents[0]?.status, "cached");
});

test("runWorkflow resolves execution before artifact reservation, cache lookup, and start events", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let starts = 0;
  let runs = 0;

  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'preflight_ordering', description: 'resolve before side effects' }
await agent('scan', { key: 'scan', label: 'scan', mode: 'read', reuse: 'auto' })
return { ok: true }
`,
        {
          cwd: root,
          artifactRoot,
          runId: "preflight-ordering",
          agent: {
            prepareExecution() {
              throw new Error("preflight failed");
            },
            async run(): Promise<string> {
              runs++;
              return "unexpected";
            },
          },
          onAgentStart() {
            starts++;
          },
        },
      ),
    /preflight failed/,
  );

  assert.equal(starts, 0);
  assert.equal(runs, 0);
  const manifest = JSON.parse(
    await readFile(path.join(artifactRoot, "runs", "preflight-ordering", "manifest.json"), "utf8"),
  );
  assert.deepEqual(manifest.agents, []);
});

test("runWorkflow returns null for required read reuse cache misses", async () => {
  const root = await tempLoopRoot();
  let calls = 0;
  const result = await runWorkflow(
    `export const meta = { name: 'direct_reuse_required_miss', description: 'required miss' }
const scan = await agent('scan repo', { key: 'scan', label: 'scan', mode: 'read', reuse: 'required' })
return { scan }
`,
    {
      cwd: root,
      artifactRoot: path.join(root, "artifacts"),
      runId: "direct-reuse-required-miss",
      agent: {
        async run(): Promise<string> {
          calls++;
          return "should not run";
        },
      },
    },
  );

  assert.equal(calls, 0);
  assert.equal((result.result as any).scan, null);
  assert.match(result.logs.join("\n"), /required cache miss/);
  assert.equal(result.artifactSummary?.agents[0]?.status, "failed");
});

test("runWorkflow does not reuse write-mode direct agents", async () => {
  const root = await tempLoopRoot();
  const artifactRoot = path.join(root, "artifacts");
  let calls = 0;
  const script = `export const meta = { name: 'direct_write_no_reuse', description: 'write no reuse' }
const edit = await agent('edit files', { key: 'edit', label: 'edit', mode: 'write', reuse: 'auto' })
return { edit }
`;
  const agent = {
    async run(prompt: string): Promise<string> {
      calls++;
      return `run-${calls}:${prompt}`;
    },
  };

  const first = await runWorkflow(script, { cwd: root, artifactRoot, runId: "write-no-reuse-1", agent });
  const second = await runWorkflow(script, { cwd: root, artifactRoot, runId: "write-no-reuse-2", agent });

  assert.equal((first.result as any).edit, "run-1:edit files");
  assert.equal((second.result as any).edit, "run-2:edit files");
  assert.equal(calls, 2);
});
