import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runWorkflow, WORKFLOW_THINKING_LEVELS } from "../src/workflow.js";

const fakeAgent = {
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

test("runWorkflow injects loop and accepts loop-only workflows", async () => {
  const root = await tempLoopRoot();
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
    { agent: fakeAgent, cwd: root, loopStoreRoot: path.join(root, ".pdw", "loops") },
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

  let legacyInstructions = "";
  const legacy = await runWorkflow(
    `export const meta = { name: 'legacy_execution_options', description: 'keep old scripts valid' }
const value = await agent('scan', { label: 'scan', model: 'openai/gpt-5.6-sol' })
return { value }
`,
    {
      agent: {
        async run(_prompt: string, options: { instructions?: string }): Promise<string> {
          legacyInstructions = options.instructions ?? "";
          return "legacy";
        },
      },
    },
  );
  assert.equal((legacy.result as { value: string }).value, "legacy");
  assert.match(legacyInstructions, /Requested model: openai\/gpt-5\.6-sol/);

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
