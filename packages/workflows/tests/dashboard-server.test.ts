import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ensureWorkflowDashboardServer } from "../src/dashboard-server.js";
import type { WorkflowSnapshot } from "../src/display.js";
import { workflowRunRegistry } from "../src/run-registry.js";

let opened: Awaited<ReturnType<typeof ensureWorkflowDashboardServer>> | undefined;
after(async () => {
  await opened?.close();
});

async function server() {
  opened ??= await ensureWorkflowDashboardServer();
  return opened;
}

function snapshot(name = "dashboard_test", value: unknown = "ok"): WorkflowSnapshot {
  return {
    name,
    description: "dashboard test",
    phases: [],
    logs: [String(value)],
    agents: [
      {
        id: 1,
        label: "agent",
        prompt: "secret prompt".repeat(100),
        status: "done",
        result: value,
        resultPreview: "preview",
      },
    ],
    loops: [],
    agentCount: 1,
    runningCount: 0,
    doneCount: 1,
    errorCount: 0,
    result: value,
  };
}

function traceSnapshot(): WorkflowSnapshot {
  return {
    name: "dashboard_trace",
    description: "dashboard trace test",
    phases: ["Inspect"],
    logs: [],
    agents: [
      {
        id: 1,
        label: "reader",
        phase: "Inspect",
        prompt: "Read README",
        status: "running",
        model: "dummy-rule-stream",
        thinkingLevel: "medium",
        cwd: "/repo",
        sessionText: "Reading the file.",
        thinkingText: "Need to inspect first.",
        execution: {
          version: 1,
          requested: { executionProfile: "fast-scout" },
          selected: { model: "openai/gpt-5.6-sol", thinkingLevel: "low", mode: "read", requiredTools: [] },
          selectionReason: "test",
          toolPolicy: "explicit-mode-v1",
          expectedTools: [{ name: "read", source: "builtin" }],
          effective: {
            model: "openai/gpt-5.6-sol",
            thinkingLevel: "low",
            toolNames: ["read"],
            tools: [{ name: "read", source: "builtin" }],
          },
          toolEnvironmentFingerprint: "abc123",
        },
        activeTools: [
          {
            id: 1,
            toolCallId: "call-1",
            toolName: "read",
            status: "running",
            startedAt: 1,
            updatedAt: 2,
            argsPreview: JSON.stringify({ path: "README.md", offset: 0, limit: 20 }),
          },
        ],
        completedTools: [
          {
            id: 2,
            toolCallId: "call-2",
            toolName: "read",
            status: "done",
            startedAt: 3,
            updatedAt: 4,
            resultPreview: JSON.stringify({ content: [{ type: "text", text: "Readable file body" }] }),
          },
        ],
        notices: [{ id: 1, at: 5, type: "turn_start" }],
      },
    ],
    loops: [],
    agentCount: 1,
    runningCount: 1,
    doneCount: 0,
    errorCount: 0,
  };
}

test("dashboard serves tokenized HTML and rejects missing/wrong API tokens", async () => {
  const app = await server();
  const html = await fetch(app.url);
  assert.equal(html.status, 200);
  assert.match(html.headers.get("content-type") ?? "", /text\/html/);
  const body = await html.text();
  assert.match(body, /Pi Workflow Dashboard/);
  assert.match(body, /requested:/);
  assert.match(body, /selected:/);
  assert.match(body, /actual: unresolved/);
  assert.match(body, /fingerprint:/);
  assert.match(body, /function renderToolPreview/);
  assert.match(body, /function toolCards/);
  assert.match(body, /content\[0\]\.type==='text'/);
  assert.match(body, /No assistant response yet; the subagent may still be thinking or using tools\./);

  for (const url of [`http://127.0.0.1:${app.port}/api/runs`, `http://127.0.0.1:${app.port}/api/runs?token=wrong`]) {
    const res = await fetch(url);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "forbidden" });
  }
});

test("dashboard API preserves bounded semantic trace fields for renderer consumption", async () => {
  const app = await server();
  const run = workflowRunRegistry.start(traceSnapshot());

  const res = await fetch(
    `http://127.0.0.1:${app.port}/api/runs/${encodeURIComponent(run.runId)}?token=${encodeURIComponent(app.token)}`,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  const agent = body.run.snapshot.agents[0];

  assert.equal(agent.model, "dummy-rule-stream");
  assert.equal(agent.thinkingLevel, "medium");
  assert.equal(agent.cwd, "/repo");
  assert.equal(agent.sessionText, "Reading the file.");
  assert.equal(agent.thinkingText, undefined);
  assert.equal(JSON.stringify(body).includes("Need to inspect first."), false);
  assert.equal(agent.execution.requested.executionProfile, "fast-scout");
  assert.equal(agent.execution.selected.model, "openai/gpt-5.6-sol");
  assert.equal(agent.execution.effective.tools[0].source, "builtin");
  assert.equal(agent.execution.toolEnvironmentFingerprint, "abc123");
  assert.equal(agent.activeTools[0].argsPreview, JSON.stringify({ path: "README.md", offset: 0, limit: 20 }));
  assert.equal(
    agent.completedTools[0].resultPreview,
    JSON.stringify({ content: [{ type: "text", text: "Readable file body" }] }),
  );
  assert.equal(agent.notices[0].type, "turn_start");
});

test("dashboard API returns sanitized runs and single-run 404", async () => {
  const app = await server();
  const run = workflowRunRegistry.start(snapshot("dashboard_api"));

  const list = await fetch(`http://127.0.0.1:${app.port}/api/runs?token=${encodeURIComponent(app.token)}`);
  assert.equal(list.status, 200);
  const body = (await list.json()) as any;
  assert.ok(body.runs.some((item: any) => item.runId === run.runId && item.snapshot.name === "dashboard_api"));

  const one = await fetch(
    `http://127.0.0.1:${app.port}/api/runs/${encodeURIComponent(run.runId)}?token=${encodeURIComponent(app.token)}`,
  );
  assert.equal(one.status, 200);
  const oneBody = (await one.json()) as any;
  assert.equal(oneBody.run.runId, run.runId);
  assert.match(oneBody.run.snapshot.agents[0].prompt, /preview truncated/);

  const missing = await fetch(`http://127.0.0.1:${app.port}/api/runs/missing?token=${encodeURIComponent(app.token)}`);
  assert.equal(missing.status, 404);
});

test("dashboard API caps large and deep values", async () => {
  const app = await server();
  const deep = { a: { b: { c: { d: { e: "too deep" } } } } };
  const run = workflowRunRegistry.start(
    snapshot("dashboard_limits", { text: "x".repeat(25000), deep, many: Array.from({ length: 250 }, (_, i) => i) }),
  );
  const res = await fetch(
    `http://127.0.0.1:${app.port}/api/runs/${encodeURIComponent(run.runId)}?token=${encodeURIComponent(app.token)}`,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  assert.match(body.run.snapshot.result.text, /preview truncated|truncated/);
  assert.equal(body.run.snapshot.result.many.length, 200);
  assert.deepEqual(body.run.snapshot.result.deep.a.b.c.d, { e: "too deep" });
});

test("dashboard singleton can close and reopen", async () => {
  const first = await server();
  await first.close();
  opened = undefined;
  const second = await server();
  const res = await fetch(second.url);
  assert.equal(res.status, 200);
});
