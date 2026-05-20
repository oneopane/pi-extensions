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
});
