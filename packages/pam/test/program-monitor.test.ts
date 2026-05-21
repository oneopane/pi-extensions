import { describe, expect, test } from "bun:test";
import { tempDurableStore } from "./helpers";
import { serviceContext } from "../src/services/context";
import { MeshStoreExecutionLog, DurableSessionContextService } from "../src/kernel";
import { programMonitorProjection } from "../src/ui/programMonitorView";
import { inspectPamObject } from "../src/services/projections";

async function tempStore() { return (await tempDurableStore("pam-program-monitor-test-")).store; }

describe("program monitor projections", () => {
  test("renders monitor projection for ProgramRun and agentSessionBinding refs", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    await log.append("pam.program_run.started", { programRunId: "pr-monitor", programId: "std.test" }, { eventId: "pr-monitor-start", causality: { programRunId: "pr-monitor" } });
    await new DurableSessionContextService(log).selectAgentSession("pr-monitor", { bindingId: "binding-monitor", agentId: "agent-monitor", mode: "fresh", sessionId: "sess", sessionPath: "/tmp/monitor.jsonl" });
    const ctx = serviceContext(store);
    const monitor = await programMonitorProjection(ctx, "pr-monitor");
    expect(monitor.title).toContain("Monitor");
    expect(monitor.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["Overview", "Agent sessions", "Recent durable events"]));
    const binding = await inspectPamObject(ctx, { type: "agentSessionBinding", id: "binding-monitor" });
    expect(binding.summary).toBe("/tmp/monitor.jsonl");
  });

  test("keeps pamLoop ProgramRun monitor projection-based instead of transcript watcher UI", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    await log.append("pam.program_run.started", { programRunId: "pr-loop-monitor", programId: "std.loop" }, { eventId: "pr-loop-monitor-start", causality: { programRunId: "pr-loop-monitor" } });
    await log.append("pam.flow.node_started", { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor", nodeId: "loop:0", nodeType: "loop.iteration" }, { eventId: "pr-loop-monitor-node", causality: { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor" } });
    await log.append("pam.loop.iteration_started", { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor", nodeId: "loop:0", iteration: 0, maxIterations: 2 }, { eventId: "pr-loop-monitor-iter-start", causality: { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor" } });
    await log.append("pam.loop.iteration_completed", { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor", nodeId: "loop:0", iteration: 0, status: "succeeded", loopKind: "pamLoop", summary: "loop monitor state" }, { eventId: "pr-loop-monitor-iter-complete", causality: { programRunId: "pr-loop-monitor", nodeRunId: "loop-node-monitor" } });

    const monitor = await programMonitorProjection(serviceContext(store), "pr-loop-monitor");
    expect(monitor.title).toContain("Monitor");
    expect(monitor.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["Overview", "PamLoop status", "Recent durable events"]));
    expect(monitor.sections?.map(section => section.title)).not.toContain("Transcript");
    expect(monitor.actions?.some(action => String(action.kind) === "watch-loop")).not.toBe(true);
  });
});
