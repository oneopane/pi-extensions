import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runWorkflow } from "../src/workflow.js";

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
