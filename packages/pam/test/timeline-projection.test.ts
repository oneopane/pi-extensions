import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { timelineProjectionService } from "../src/services/projections";
import { timelineLines } from "../src/ui/timelineView";
import { MeshStore, now } from "../src/store";
import type { InvocationManifest } from "../src/types";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-timeline-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedTimeline(store: MeshStore) {
  const at = now();
  const manifest: InvocationManifest = { invocationId: "inv-1", runId: "run-1", taskId: "task-1", agentId: "agent-1", revisionId: "rev-1", agentDefinitionHash: "hash", renderedSystemPrompt: { path: "/tmp/system", sha256: "system" }, renderedTaskPrompt: { path: "/tmp/task", sha256: "task" }, promptFragmentRefs: [], promptFragmentHashes: {}, availableTools: ["read"], toolSchemasHash: "tools", toolPromptSnippetsHash: "snippets", policyId: "read-only", policyHash: "policy", policyRenderedConfig: { readOnly: true }, modelConfig: {}, inputHash: "input", createdAt: "2026-05-15T00:01:30.000Z" };
  await mkdir(store.invocationManifestsDir, { recursive: true });
  await writeFile(`${store.invocationManifestsDir}/inv-1.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  await store.update("seed.timeline", state => {
    state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: "2026-05-15T00:00:00.000Z", updatedAt: "2026-05-15T00:03:00.000Z" };
    state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "work", status: "failed", depth: 0, remainingDepth: 3, createdAt: "2026-05-15T00:00:30.000Z", updatedAt: at };
    state.invocations ??= {};
    state.invocations["inv-1"] = { invocationId: "inv-1", runId: "run-1", targetAgentId: "agent-1", taskId: "task-1", status: "failed", createdAt: "2026-05-15T00:01:00.000Z", updatedAt: "2026-05-15T00:02:00.000Z", completedAt: "2026-05-15T00:02:00.000Z", session: { sessionId: "s", bindingStatus: "missing", interactable: false }, structuredOutput: { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts: 0 } };
    state.gateDecisions ??= {};
    state.gateDecisions["gate-1"] = { decisionId: "gate-1", gateId: "read-only", status: "block", severity: "error", reason: "write blocked", runId: "run-1", taskId: "task-1", invocationId: "inv-1", agentId: "agent-1", evidenceRefs: [], createdAt: "2026-05-15T00:01:45.000Z", metadata: { policyId: "read-only" } };
  });
  await store.record("pam.task.failed", [{ reason: "boom" }], { runId: "run-1", inputs: [{ taskId: "task-1" }], causality: { runId: "run-1", taskId: "task-1" } });
}

describe("PAM timeline projection", () => {
  test("combines object lifecycle and event-log events in order", async () => {
    const store = await tempStore();
    await seedTimeline(store);
    const ref = { type: "run", id: "run-1" } as const;
    const timeline = await timelineProjectionService(serviceContext(store), ref);

    expect(timeline.map(event => event.label)).toContain("run created");
    expect(timeline.map(event => event.label)).toContain("task failed");
    expect(timeline.map(event => event.label)).toContain("invocation failed");
    expect(timeline.map(event => event.label)).toContain("manifest created");
    expect(timeline.some(event => event.label === "policy gate block: read-only" && event.severity === "error")).toBe(true);
    expect(timeline.some(event => event.eventType === "pam.task.failed" && event.severity === "error")).toBe(true);
    expect(timeline.map(event => event.timestamp)).toEqual([...timeline.map(event => event.timestamp)].sort());
  });

  test("timeline view lines expose referenced objects", async () => {
    const store = await tempStore();
    await seedTimeline(store);
    const ref = { type: "run", id: "run-1" } as const;
    const lines = timelineLines(ref, await timelineProjectionService(serviceContext(store), ref));
    expect(lines[0]).toBe("PAM Timeline · run:run-1");
    expect(lines.some(line => line.includes("! ") && line.includes("pam.task.failed") && line.includes("task:task-1"))).toBe(true);
  });
});
