import assert from "node:assert/strict";
import test from "node:test";
import {
  createWorkflowSnapshot,
  recomputeWorkflowSnapshot,
  renderWorkflowLines,
  renderWorkflowText,
  type WorkflowAgentSnapshot,
  type WorkflowSnapshot,
} from "../src/display.js";

function snapshot(overrides: Partial<WorkflowSnapshot> = {}): WorkflowSnapshot {
  return recomputeWorkflowSnapshot({
    name: "demo_workflow",
    phases: [],
    logs: [],
    agents: [],
    loops: [],
    agentCount: 0,
    runningCount: 0,
    doneCount: 0,
    errorCount: 0,
    ...overrides,
  });
}

function agent(overrides: Partial<WorkflowAgentSnapshot> = {}): WorkflowAgentSnapshot {
  return {
    id: 1,
    label: "scan repo",
    phase: "Scan",
    prompt: "Scan the repo",
    status: "done",
    ...overrides,
  };
}

test("createWorkflowSnapshot does not pre-render declared phases", () => {
  const value = createWorkflowSnapshot({
    name: "demo_workflow",
    description: "A useful workflow",
    phases: [{ title: "Scan" }, { title: "Review" }],
  });

  assert.deepEqual(value.phases, []);
});

test("renderWorkflowLines hides empty phase rows", () => {
  const lines = renderWorkflowLines(
    snapshot({
      phases: ["Scan", "Review"],
      agents: [agent()],
    }),
  );

  assert.ok(lines.some((line) => line.includes("Scan 1/1")));
  assert.ok(!lines.some((line) => line.includes("Review 0/0")));
});

test("renderWorkflowLines keeps the current empty phase visible", () => {
  const lines = renderWorkflowLines(
    snapshot({
      phases: ["Scan"],
      currentPhase: "Scan",
    }),
  );

  assert.ok(lines.some((line) => line.includes("▶ Scan 0/0")));
});

test("renderWorkflowLines groups agents by phase even when the phase was not pre-recorded", () => {
  const lines = renderWorkflowLines(
    snapshot({
      phases: ["Scan"],
      agents: [agent({ id: 2, label: "review diff", phase: "Review" })],
    }),
  );

  assert.ok(lines.some((line) => line.includes("Review 1/1")));
  assert.ok(!lines.some((line) => line.trim() === "Unphased"));
});

test("renderWorkflowLines renders runtime-created phases from the phase list", () => {
  const lines = renderWorkflowLines(
    snapshot({
      phases: ["Inspect API"],
      agents: [agent({ label: "inspect api", phase: "Inspect API" })],
    }),
  );

  assert.ok(lines.some((line) => line.includes("Inspect API 1/1")));
});

test("renderWorkflowText respects log limits", () => {
  const text = renderWorkflowText(
    snapshot({
      logs: ["first", "second", "third"],
    }),
    true,
    { maxLogs: 1 },
  );

  assert.doesNotMatch(text, /log: first/);
  assert.doesNotMatch(text, /log: second/);
  assert.match(text, /log: third/);
});

test("renderWorkflowText includes final response after completion", () => {
  const text = renderWorkflowText(
    snapshot({
      finalResponse: "Workflow demo_workflow completed.\n\nResult:\n{}",
    }),
    true,
  );

  assert.match(text, /Final response to parent agent:/);
  assert.match(text, /Workflow demo_workflow completed/);
});

test("renderWorkflowLines includes run id and dashboard URL metadata", () => {
  const lines = renderWorkflowLines(
    snapshot({
      runId: "run_123",
      dashboardUrl: "http://127.0.0.1:1234/workflows?token=secret",
      agents: [agent()],
    }),
  );

  assert.match(lines[0] ?? "", /run run_123/);
  assert.match(lines[0] ?? "", /web dashboard/);
  assert.ok(lines.some((line) => line.includes("dashboard: http://127.0.0.1:1234/workflows?token=secret")));
});

test("renderWorkflowLines separates logs from progress", () => {
  const lines = renderWorkflowLines(
    snapshot({
      agents: [agent()],
      logs: ["finished scan"],
    }),
  );

  const logIndex = lines.findIndex((line) => line.includes("log: finished scan"));
  assert.ok(logIndex > 0);
  assert.equal(lines[logIndex - 1], "");
});

test("renderWorkflowLines renders loop actions and cached reuse", () => {
  const lines = renderWorkflowLines(
    snapshot({
      loops: [
        {
          key: "implementation-plan",
          revision: 4,
          status: "running",
          actions: [
            {
              id: 1,
              key: "extract-plan",
              kind: "extract",
              mode: "read",
              status: "cached",
            },
            {
              id: 2,
              key: "apply-change",
              kind: "write-step",
              mode: "write",
              status: "running",
            },
          ],
        },
      ],
    }),
  );

  assert.ok(lines.some((line) => line.includes("◆ Loop: implementation-plan (rev 4, active)")));
  assert.ok(lines.some((line) => line.includes("↻ extract: extract-plan · cached")));
  assert.ok(lines.some((line) => line.includes("● write-step: apply-change")));
});

test("renderWorkflowLines renders blocked loop status", () => {
  const lines = renderWorkflowLines(
    snapshot({
      loops: [
        {
          key: "write-loop",
          revision: 1,
          status: "blocked",
          actions: [
            {
              id: 1,
              key: "apply-change",
              kind: "mutation",
              mode: "write",
              status: "blocked",
            },
          ],
        },
      ],
    }),
  );

  assert.ok(lines.some((line) => line.includes("◆ Loop: write-loop (rev 1, blocked)")));
  assert.ok(lines.some((line) => line.includes("! mutation: apply-change · blocked")));
});

test("renderWorkflowLines renders direct agent artifact refs and cached status", () => {
  const lines = renderWorkflowLines(
    snapshot({
      agents: [
        agent({
          cached: true,
          mode: "read",
          resultRef: "agents/001-scan/result.md",
          execution: {
            version: 1,
            requested: { executionProfile: "fast-scout" },
            selected: { model: "openai/gpt-5.6-sol", thinkingLevel: "low", mode: "read", requiredTools: [] },
            selectionReason: "test precedence",
            toolPolicy: "explicit-mode-v1",
            effective: null,
            toolEnvironmentFingerprint: "1234567890abcdef",
          },
        }),
      ],
    }),
  );

  assert.ok(lines.some((line) => line.includes("cached")));
  assert.ok(lines.some((line) => line.includes("agents/001-scan/result.md")));
  assert.ok(lines.some((line) => line.includes("requested")));
  assert.ok(lines.some((line) => line.includes("selected")));
  assert.ok(lines.some((line) => line.includes("actual unresolved")));
  assert.ok(lines.some((line) => line.includes("fp 1234567890ab")));
});
