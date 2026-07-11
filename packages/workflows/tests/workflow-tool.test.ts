import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { ensureWorkflowDashboardServer } from "../src/dashboard-server.js";
import type { WorkflowSnapshot } from "../src/display.js";
import { resolveExecution } from "../src/execution-resolution.js";
import { workflowRunRegistry } from "../src/run-registry.js";
import { appendAgentSessionEvent, createWorkflowTool } from "../src/workflow-tool.js";

after(async () => {
  const dashboard = await ensureWorkflowDashboardServer();
  await dashboard.close();
});

function prepareExecution(options: any) {
  return {
    resolution: resolveExecution(
      { model: options.model, thinkingLevel: options.thinkingLevel, mode: options.mode },
      { schemaPresent: options.schema !== undefined, phaseDefaults: options.phaseExecutionDefaults },
    ),
    modelRegistry: {} as any,
  };
}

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
    artifactRoot: path.join(root, "artifacts"),
    agent: {
      prepareExecution,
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
  const finalResponse = result.content[0]?.type === "text" ? result.content[0].text : "";
  assert.match(finalResponse, /1 agent\(s\) and 1 loop\(s\)/);
  assert.equal((result.details as any).finalResponse, finalResponse);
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
    artifactRoot: path.join(root, "artifacts"),
    agent: {
      prepareExecution,
      async run(prompt: string): Promise<string> {
        return `result:${prompt}`;
      },
    },
  }).execute("tool-call-1", { script: loopOnlyScript("tool-loop-resume") }, undefined, undefined, { cwd: root } as any);

  const result = await createWorkflowTool({
    cwd: root,
    loopStoreRoot,
    artifactRoot: path.join(root, "artifacts"),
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
  const tool = createWorkflowTool({ cwd: root, artifactRoot: path.join(root, "artifacts") });

  await assert.rejects(
    () =>
      tool.execute(
        "tool-call",
        {
          script: "export const meta = { name: 'noop_registry_failure', description: 'No work' }\nreturn { ok: true }",
        },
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

test("createWorkflowTool returns compact artifact refs without embedding large agent results", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdw-workflow-tool-"));
  const large = "x".repeat(5000);
  const tool = createWorkflowTool({
    cwd: root,
    artifactRoot: path.join(root, "artifacts"),
    agent: {
      async run(): Promise<string> {
        return large;
      },
    },
  });

  const result = await tool.execute(
    "tool-call",
    {
      script: `export const meta = { name: 'compact_artifacts', description: 'compact artifacts' }
const scan = await agent('scan', { key: 'scan', label: 'scan', mode: 'read' })
return { ok: true, scan }
`,
    },
    undefined,
    undefined,
    { cwd: root } as any,
  );

  const text = result.content[0]?.type === "text" ? result.content[0].text : "";
  const details = result.details as any;
  assert.match(text, /Artifacts:/);
  assert.match(text, /Agent artifacts:/);
  assert.match(text, /agents\/001-/);
  assert.ok(details.artifactManifestPath);
  assert.equal(details.resultRef, "workflow-result.json");
  assert.equal(details.agents[0].resultRef.endsWith("/result.md"), true);
  assert.equal(details.agents[0].result, undefined);
  assert.equal(JSON.stringify(details).includes(large), false);
});
test("appendAgentSessionEvent coalesces visible text and excludes hidden thinking", () => {
  const value = traceSnapshot();

  appendAgentSessionEvent(value, "trace agent", { at: 1, type: "text_delta", text: "hello " });
  appendAgentSessionEvent(value, "trace agent", { at: 2, type: "text_delta", text: "world" });
  appendAgentSessionEvent(value, "trace agent", { at: 3, type: "thinking_delta", text: "checking" });
  appendAgentSessionEvent(value, "trace agent", { at: 4, type: "thinking_delta", text: " files" });

  assert.equal(value.agents[0]?.sessionText, "hello world");
  assert.equal(value.agents[0]?.thinkingText, undefined);
  assert.equal(JSON.stringify(value).includes("checking files"), false);

  appendAgentSessionEvent(value, "trace agent", { at: 5, type: "text_delta", text: "x".repeat(21000) });
  assert.ok((value.agents[0]?.sessionText?.length ?? 0) < 21050);
  assert.match(value.agents[0]?.sessionText ?? "", /older live text truncated/);
});

test("appendAgentSessionEvent tracks active and completed tools without raw toolcall rows", () => {
  const value = traceSnapshot();

  appendAgentSessionEvent(value, "trace agent", {
    at: 1,
    type: "tool_start",
    toolCallId: "tool-1",
    toolName: "read",
    argsPreview: JSON.stringify({ path: "README.md" }),
  });
  appendAgentSessionEvent(value, "trace agent", {
    at: 2,
    type: "message_update.toolcall_delta",
    resultPreview: "raw fragment",
  });
  appendAgentSessionEvent(value, "trace agent", {
    at: 3,
    type: "tool_update",
    toolCallId: "tool-1",
    resultPreview: JSON.stringify({ content: [{ type: "text", text: "file body" }] }),
  });
  appendAgentSessionEvent(value, "trace agent", {
    at: 4,
    type: "tool_end",
    toolCallId: "tool-1",
    toolName: "read",
    resultPreview: JSON.stringify({ content: [{ type: "text", text: "file body" }] }),
  });

  assert.deepEqual(value.agents[0]?.activeTools, []);
  assert.equal(value.agents[0]?.completedTools?.length, 1);
  assert.equal(value.agents[0]?.completedTools?.[0]?.toolName, "read");
  assert.equal(value.agents[0]?.completedTools?.[0]?.status, "done");
  assert.equal(value.agents[0]?.notices?.length ?? 0, 0);
});

test("appendAgentSessionEvent bounds tool and notice history", () => {
  const value = traceSnapshot();

  for (let i = 0; i < 25; i++) {
    appendAgentSessionEvent(value, "trace agent", {
      at: i,
      type: "tool_start",
      toolCallId: `active-${i}`,
      toolName: "bash",
    });
  }
  for (let i = 0; i < 55; i++) {
    appendAgentSessionEvent(value, "trace agent", {
      at: i,
      type: "tool_end",
      toolCallId: `completed-${i}`,
      toolName: "read",
    });
    appendAgentSessionEvent(value, "trace agent", { at: i, type: "turn_start" });
  }

  assert.equal(value.agents[0]?.activeTools?.length, 20);
  assert.equal(value.agents[0]?.completedTools?.length, 50);
  assert.equal(value.agents[0]?.notices?.length, 50);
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

function traceSnapshot(): WorkflowSnapshot {
  return {
    name: "trace_workflow",
    phases: [],
    logs: [],
    agents: [
      {
        id: 1,
        label: "trace agent",
        prompt: "trace",
        status: "running",
      },
    ],
    loops: [],
    agentCount: 1,
    runningCount: 1,
    doneCount: 0,
    errorCount: 0,
  };
}
