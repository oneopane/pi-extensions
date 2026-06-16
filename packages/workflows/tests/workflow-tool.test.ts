import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { workflowRunRegistry } from "../src/run-registry.js";
import { createWorkflowTool } from "../src/workflow-tool.js";

test("createWorkflowTool describes phases as optional and dynamic", () => {
  const tool = createWorkflowTool();

  assert.match(tool.promptSnippet ?? "", /export const meta = \{ name: 'short_snake_case', description:/);
  assert.doesNotMatch(tool.promptSnippet ?? "", /phases: \[/);
  assert.ok(tool.promptGuidelines?.some((line) => line.includes("meta.phases is optional metadata")));
  assert.ok(tool.promptGuidelines?.some((line) => line.includes("Phase names may be conditional or built in a loop")));
  assert.ok(tool.promptGuidelines?.some((line) => line.includes("loop(spec)")));
  assert.ok(tool.promptGuidelines?.some((line) => line.includes("agent() or loop()")));
  assert.ok(tool.promptGuidelines?.some((line) => line.includes("meta.durable.loop.stateVersion")));
});

test("createWorkflowTool accepts a loop-only workflow with no direct agent calls", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdw-workflow-tool-"));
  const tool = createWorkflowTool({
    cwd: root,
    loopStoreRoot: path.join(root, ".pdw", "loops"),
    agent: {
      async run(prompt: string): Promise<string> {
        return `result:${prompt}`;
      },
    },
  });
  const updates: string[] = [];
  const result = await tool.execute(
    "tool-call",
    { script: loopOnlyScript("tool-loop-only") },
    undefined,
    (update) => updates.push(update.content[0]?.text ?? ""),
    {
      cwd: root,
    } as any,
  );

  assert.ok(updates.some((update) => update.includes("◆ Loop: tool-loop-only")));
  assert.ok(updates.some((update) => update.includes("tool-kind: extract")));
  assert.match(result.content[0]?.type === "text" ? result.content[0].text : "", /1 agent\(s\) and 1 loop\(s\)/);
  assert.equal((result.details as any).agentCount, 1);
  assert.equal((result.details as any).loopCount, 1);
  assert.equal((result.details as any).loopActionCount, 1);
});

test("createWorkflowTool accepts a cached loop-only resume with zero agent launches", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdw-workflow-tool-"));
  const loopStoreRoot = path.join(root, ".pdw", "loops");
  await createWorkflowTool({
    cwd: root,
    loopStoreRoot,
    agent: {
      async run(prompt: string): Promise<string> {
        return `result:${prompt}`;
      },
    },
  }).execute("tool-call-1", { script: loopOnlyScript("tool-loop-resume") }, undefined, undefined, { cwd: root } as any);

  const result = await createWorkflowTool({
    cwd: root,
    loopStoreRoot,
    agent: {
      async run(): Promise<string> {
        throw new Error("should not run");
      },
    },
  }).execute("tool-call-2", { script: loopOnlyScript("tool-loop-resume") }, undefined, undefined, { cwd: root } as any);

  assert.match(result.content[0]?.type === "text" ? result.content[0].text : "", /0 agent\(s\) and 1 loop\(s\)/);
  assert.equal((result.details as any).agentCount, 0);
  assert.equal((result.details as any).loopCount, 1);
});

test("createWorkflowTool still rejects scripts with no agent or loop work", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdw-workflow-tool-"));
  const tool = createWorkflowTool({ cwd: root });

  await assert.rejects(
    () =>
      tool.execute(
        "tool-call",
        { script: "export const meta = { name: 'noop_registry_failure', description: 'No work' }\nreturn { ok: true }" },
        undefined,
        undefined,
        { cwd: root } as any,
      ),
    /must call agent\(\) or loop\(\) at least once/,
  );
  const run = workflowRunRegistry.list().find((item) => item.snapshot.name === "noop_registry_failure");
  assert.ok(run);
  assert.equal(run.status, "failed");
  assert.match(run.error ?? "", /must call agent\(\) or loop\(\)/);
});

function loopOnlyScript(key: string): string {
  return `export const meta = {
  name: 'tool_loop_only',
  description: 'Use only loop',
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
  key: '${key}',
  initialState: { status: 'pending', output: '' },
  route(state) {
    if (state.status === 'done') return { type: 'complete', result: { output: state.output } }
    return { type: 'agent', key: 'extract', kind: 'tool-kind', mode: 'read', prompt: 'extract tool data' }
  },
  reduce(state, event) {
    if (event.type === 'agent.completed') return { status: 'done', output: event.result }
    return state
  }
})`;
}
