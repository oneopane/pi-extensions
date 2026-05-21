import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, InMemoryPamExecutionLog } from "../src/kernel";
import { buildLoopWatchModelFromIndex, formatLoopCompletionDescription, isPamLoopProgramRun, listPamLoopRunsFromIndex } from "../src/ui/loopWatchModel";

async function loopIndex() {
  const log = new InMemoryPamExecutionLog();
  await log.append("pam.program_run.started", { programRunId: "loop-run", programId: "test.loop" }, { timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "loop-run" } });
  await log.append("pam.flow.node_started", { programRunId: "loop-run", nodeRunId: "iter-0", nodeType: "loop.iteration", nodeId: "loop:0" }, { timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0" } });
  await log.append("pam.loop.iteration_started", { programRunId: "loop-run", nodeRunId: "iter-0", nodeId: "loop:0", iteration: 0, maxIterations: 3 }, { timestamp: "2026-01-01T00:00:01.100Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0" } });
  await log.append("pam.flow.node_started", { programRunId: "loop-run", nodeRunId: "call-explicit", nodeType: "call", nodeId: "call:agent-a", agentId: "agent-a" }, { timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "loop-run", nodeRunId: "call-explicit", parentNodeRunId: "iter-0", invocationId: "inv-explicit" } });
  await log.append("pam.agent_session.selected", { programRunId: "loop-run", nodeRunId: "call-explicit", agentId: "agent-a", sessionId: "session-explicit", sessionFile: "/tmp/session-explicit.jsonl", metadata: { loopKind: "pamLoop", iteration: 0, iterationNodeRunId: "iter-0", invocationId: "inv-explicit", runId: "run-explicit", taskId: "task-explicit" } }, { timestamp: "2026-01-01T00:00:02.500Z", causality: { programRunId: "loop-run", nodeRunId: "call-explicit" } });
  await log.append("pam.checkpoint.created", { programRunId: "loop-run", nodeRunId: "iter-0", checkpointId: "cp-0", label: "iteration checkpoint" }, { timestamp: "2026-01-01T00:00:03.000Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0", checkpointId: "cp-0" } });
  await log.append("pam.observation.created", { programRunId: "loop-run", nodeRunId: "iter-0", observationId: "obs-0", status: "ok", summary: "iteration observed" }, { timestamp: "2026-01-01T00:00:03.100Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0" } });
  await log.append("pam.loop.iteration_completed", { programRunId: "loop-run", nodeRunId: "iter-0", nodeId: "loop:0", iteration: 0, status: "succeeded", loopKind: "pamLoop", itemId: "item-0", itemSummary: "first item", summary: "done first", output: { loopKind: "pamLoop", status: "succeeded", done: false, state: { count: 1 } } }, { timestamp: "2026-01-01T00:00:04.000Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0" } });
  await log.append("pam.flow.node_completed", { programRunId: "loop-run", nodeRunId: "iter-0", nodeType: "loop.iteration", nodeId: "loop:0", status: "succeeded" }, { timestamp: "2026-01-01T00:00:04.100Z", causality: { programRunId: "loop-run", nodeRunId: "iter-0" } });

  await log.append("pam.flow.node_started", { programRunId: "loop-run", nodeRunId: "iter-1", nodeType: "loop.iteration", nodeId: "loop:1" }, { timestamp: "2026-01-01T00:00:05.000Z", causality: { programRunId: "loop-run", nodeRunId: "iter-1" } });
  await log.append("pam.loop.iteration_started", { programRunId: "loop-run", nodeRunId: "iter-1", nodeId: "loop:1", iteration: 1, maxIterations: 3 }, { timestamp: "2026-01-01T00:00:05.100Z", causality: { programRunId: "loop-run", nodeRunId: "iter-1" } });
  await log.append("pam.flow.node_started", { programRunId: "loop-run", nodeRunId: "call-child", nodeType: "call", nodeId: "call:agent-b", agentId: "agent-b" }, { timestamp: "2026-01-01T00:00:06.000Z", causality: { programRunId: "loop-run", nodeRunId: "call-child", parentNodeRunId: "iter-1", invocationId: "inv-child" } });
  await log.append("pam.agent_session.selected", { programRunId: "loop-run", nodeRunId: "call-child", agentId: "agent-b", sessionId: "session-child", metadata: { invocationId: "inv-child" } }, { timestamp: "2026-01-01T00:00:06.500Z", causality: { programRunId: "loop-run", nodeRunId: "call-child" } });
  await log.append("pam.agent_session.selected", { programRunId: "loop-run", nodeRunId: "detached-node", agentId: "agent-c", sessionId: "session-fallback", metadata: { invocationId: "inv-fallback" } }, { timestamp: "2026-01-01T00:00:07.000Z", causality: { programRunId: "loop-run", nodeRunId: "detached-node" } });
  await log.append("pam.loop.iteration_completed", { programRunId: "loop-run", nodeRunId: "iter-1", nodeId: "loop:1", iteration: 1, status: "succeeded", output: { loopKind: "pamLoop", status: "succeeded", done: true, summary: "done all" } }, { timestamp: "2026-01-01T00:00:08.000Z", causality: { programRunId: "loop-run", nodeRunId: "iter-1" } });
  await log.append("pam.program_run.completed", { programRunId: "loop-run", output: { status: "succeeded" } }, { timestamp: "2026-01-01T00:00:09.000Z", causality: { programRunId: "loop-run" } });

  await log.append("pam.program_run.started", { programRunId: "plain-run", programId: "plain" }, { timestamp: "2026-01-01T00:00:10.000Z", causality: { programRunId: "plain-run" } });
  return buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
}

describe("loopWatchModel", () => {
  test("detects pamLoop runs and summarizes active/recent loops", async () => {
    const index = await loopIndex();
    expect(isPamLoopProgramRun(index, index.programRunsById.get("loop-run")!)).toBe(true);
    expect(isPamLoopProgramRun(index, index.programRunsById.get("plain-run")!)).toBe(false);

    const loops = listPamLoopRunsFromIndex(index);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toMatchObject({ programRunId: "loop-run", ref: "programRun:loop-run", status: "succeeded", iterationCount: 2, maxIterations: 3 });
    expect(formatLoopCompletionDescription(loops[0])).toContain("succeeded · 2/3");
  });

  test("builds iterations and groups sessions by explicit metadata, parentage, and timestamp fallback", async () => {
    const model = buildLoopWatchModelFromIndex(await loopIndex(), "loop-run");
    expect(model.currentIteration).toBe(1);
    expect(model.iterations.map(iteration => iteration.iteration)).toEqual([0, 1]);
    expect(model.iterations[0]).toMatchObject({ iterationNodeRunId: "iter-0", itemId: "item-0", itemSummary: "first item", summary: "done first", checkpointIds: ["cp-0"], observationIds: ["obs-0"] });
    expect(model.iterations[0].sessions).toMatchObject([{ agentId: "agent-a", grouping: "explicit", role: "primary", invocationId: "inv-explicit", sessionFile: "/tmp/session-explicit.jsonl" }]);
    expect(model.iterations[1].sessions.map(session => [session.agentId, session.grouping, session.role])).toEqual([
      ["agent-b", "node-child", "primary"],
      ["agent-c", "timestamp-fallback", "secondary"]
    ]);
    expect(model.unmatchedSessions).toEqual([]);
  });
});
