import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ensureWorkflowDashboardServer } from "../src/dashboard-server.js";
import { workflowRunRegistry } from "../src/run-registry.js";
import type { WorkflowSnapshot } from "../src/display.js";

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
    agents: [{ id: 1, label: "agent", prompt: "secret prompt".repeat(100), status: "done", result: value, resultPreview: "preview" }],
    loops: [],
    agentCount: 1,
    runningCount: 0,
    doneCount: 1,
    errorCount: 0,
    result: value,
  };
}

test("dashboard serves tokenized HTML and rejects missing/wrong API tokens", async () => {
  const app = await server();
  const html = await fetch(app.url);
  assert.equal(html.status, 200);
  assert.match(html.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await html.text(), /Pi Workflow Dashboard/);

  for (const url of [`http://127.0.0.1:${app.port}/api/runs`, `http://127.0.0.1:${app.port}/api/runs?token=wrong`]) {
    const res = await fetch(url);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "forbidden" });
  }
});

test("dashboard API returns sanitized runs and single-run 404", async () => {
  const app = await server();
  const run = workflowRunRegistry.start(snapshot("dashboard_api"));

  const list = await fetch(`http://127.0.0.1:${app.port}/api/runs?token=${encodeURIComponent(app.token)}`);
  assert.equal(list.status, 200);
  const body = await list.json() as any;
  assert.ok(body.runs.some((item: any) => item.runId === run.runId && item.snapshot.name === "dashboard_api"));

  const one = await fetch(`http://127.0.0.1:${app.port}/api/runs/${encodeURIComponent(run.runId)}?token=${encodeURIComponent(app.token)}`);
  assert.equal(one.status, 200);
  const oneBody = await one.json() as any;
  assert.equal(oneBody.run.runId, run.runId);
  assert.match(oneBody.run.snapshot.agents[0].prompt, /preview truncated/);

  const missing = await fetch(`http://127.0.0.1:${app.port}/api/runs/missing?token=${encodeURIComponent(app.token)}`);
  assert.equal(missing.status, 404);
});

test("dashboard API caps large and deep values", async () => {
  const app = await server();
  const deep = { a: { b: { c: { d: { e: "too deep" } } } } };
  const run = workflowRunRegistry.start(snapshot("dashboard_limits", { text: "x".repeat(25000), deep, many: Array.from({ length: 250 }, (_, i) => i) }));
  const res = await fetch(`http://127.0.0.1:${app.port}/api/runs/${encodeURIComponent(run.runId)}?token=${encodeURIComponent(app.token)}`);
  assert.equal(res.status, 200);
  const body = await res.json() as any;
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
