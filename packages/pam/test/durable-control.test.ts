import { describe, expect, test } from "bun:test";
import { DurableRuntimeControlError, DurableRuntimeControlService, InMemoryPamExecutionLog, buildDurableExecutionIndex } from "../src/kernel";

describe("durable runtime control service", () => {
  test("creates checkpoints and projects pause/resume/cancel transitions", async () => {
    const log = new InMemoryPamExecutionLog();
    const control = new DurableRuntimeControlService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-control", programId: "demo" }, { eventId: "evt-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-control" } });

    const checkpoint = await control.checkpoint("pr-control", { checkpointId: "cp-safe", label: "safe boundary", stateRef: "artifact:state", timestamp: "2026-01-01T00:00:01.000Z" });
    expect(checkpoint.checkpointId).toBe("cp-safe");

    await control.pauseProgramRun("pr-control", { reason: "operator", eventId: "evt-pause", timestamp: "2026-01-01T00:00:02.000Z" });
    await expect(control.assertRunnable("pr-control")).rejects.toBeInstanceOf(DurableRuntimeControlError);

    await control.resumeProgramRun("pr-control", { reason: "continue", eventId: "evt-resume", timestamp: "2026-01-01T00:00:03.000Z" });
    await expect(control.assertRunnable("pr-control")).resolves.toBeUndefined();

    await control.cancelProgramRun("pr-control", { reason: "stop", eventId: "evt-cancel", timestamp: "2026-01-01T00:00:04.000Z" });
    const state = await control.readState("pr-control");
    expect(state.cancelled).toBe(true);
    expect(state.latestCheckpoint?.checkpointId).toBe("cp-safe");

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get("pr-control")?.status).toBe("cancelled");
    expect(index.checkpointsByRun.get("pr-control")?.map(cp => cp.checkpointId)).toEqual(["cp-safe"]);
  });

  test("cancels program and node subtrees without resuming JS stacks", async () => {
    const log = new InMemoryPamExecutionLog();
    const control = new DurableRuntimeControlService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-root", programId: "root" }, { eventId: "evt-root", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-root" } });
    await log.append("pam.flow.node_started", { programRunId: "pr-root", nodeRunId: "node-root", nodeId: "root", nodeType: "loop" }, { eventId: "evt-node-root", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "pr-root", nodeRunId: "node-root" } });
    await log.append("pam.flow.node_started", { programRunId: "pr-root", nodeRunId: "node-child", nodeId: "child", nodeType: "call" }, { eventId: "evt-node-child", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "pr-root", nodeRunId: "node-child", parentNodeRunId: "node-root" } });
    await log.append("pam.program_run.started", { programRunId: "pr-child", programId: "child", parentProgramRunId: "pr-root" }, { eventId: "evt-child", timestamp: "2026-01-01T00:00:03.000Z", causality: { programRunId: "pr-child", parentProgramRunId: "pr-root" } });
    await log.append("pam.flow.node_started", { programRunId: "pr-child", nodeRunId: "node-grandchild", nodeId: "grandchild", nodeType: "call" }, { eventId: "evt-node-grandchild", timestamp: "2026-01-01T00:00:04.000Z", causality: { programRunId: "pr-child", nodeRunId: "node-grandchild" } });

    const cancelled = await control.cancelSubtree({ programRunId: "pr-root" }, { reason: "subtree", timestamp: "2026-01-01T00:00:05.000Z" });
    expect(cancelled.programRunIds.sort()).toEqual(["pr-child", "pr-root"]);
    expect(cancelled.nodeRunIds).toEqual(["node-child", "node-grandchild", "node-root"]);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get("pr-root")?.status).toBe("cancelled");
    expect(index.programRunsById.get("pr-child")?.status).toBe("cancelled");
    expect(index.nodeRunsById.get("node-root")?.status).toBe("cancelled");
    expect(index.nodeRunsById.get("node-child")?.status).toBe("cancelled");
    expect(index.nodeRunsById.get("node-grandchild")?.status).toBe("cancelled");
  });
});
