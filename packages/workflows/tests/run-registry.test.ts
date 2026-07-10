import assert from "node:assert/strict";
import test from "node:test";
import type { WorkflowSnapshot } from "../src/display.js";
import { WorkflowRunRegistry } from "../src/run-registry.js";

function snapshot(name = "test_run"): WorkflowSnapshot {
  return {
    name,
    description: "test",
    phases: [],
    logs: [],
    agents: [],
    loops: [],
    agentCount: 0,
    runningCount: 0,
    doneCount: 0,
    errorCount: 0,
  };
}

test("registry start/update/complete embeds run metadata and notifies", () => {
  const registry = new WorkflowRunRegistry();
  const events: string[] = [];
  const unsubscribe = registry.subscribe((event) => events.push(`${event.type}:${event.run.status}`));

  const run = registry.start(snapshot());
  assert.equal(run.status, "running");
  assert.match(run.runId, /^wf_/);
  assert.equal(run.snapshot.runId, run.runId);
  assert.equal(run.snapshot.status, "running");

  const updated = registry.update(run.runId, { ...snapshot(), logs: ["hello"] });
  assert.ok(updated);
  assert.equal(updated.status, "running");
  assert.equal(updated.startedAt, run.startedAt);
  assert.deepEqual(updated.snapshot.logs, ["hello"]);

  const completed = registry.complete(run.runId, snapshot(), "failed", "boom");
  assert.ok(completed);
  assert.equal(completed.status, "failed");
  assert.equal(completed.error, "boom");
  assert.equal(completed.snapshot.status, "failed");
  assert.equal(completed.snapshot.error, "boom");
  assert.ok(completed.completedAt);

  unsubscribe();
  registry.update(run.runId, snapshot());
  assert.deepEqual(events, ["runs.updated:running", "runs.updated:running", "runs.updated:failed"]);
});

test("registry lists newest first, prunes old runs, and ignores unknown ids", () => {
  const registry = new WorkflowRunRegistry({ maxRuns: 2 });
  const first = registry.start(snapshot("first"));
  const _second = registry.start(snapshot("second"));
  registry.update(first.runId, snapshot("first-updated"));
  assert.equal(registry.list()[0]?.runId, first.runId);

  registry.start(snapshot("third"));
  assert.equal(registry.list().length, 2);
  assert.equal(registry.update("missing", snapshot()), undefined);
  assert.equal(registry.complete("missing", snapshot()), undefined);
});
