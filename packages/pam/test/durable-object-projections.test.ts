import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deriveActionsForObject, executePamObjectAction } from "../src/services/actions";
import { serviceContext } from "../src/services/context";
import { inspectPamObject, listPamObjects, searchPamObjects } from "../src/services/projections";
import { MeshStore } from "../src/store";
import { DurableBudgetService, DurableObservationService, DurableRuntimeControlService, DurableSessionContextService, MeshStoreExecutionLog } from "../src/kernel";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-durable-objects-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}

async function seedDurableObjects(store: MeshStore) {
  const log = new MeshStoreExecutionLog(store);
  const control = new DurableRuntimeControlService(log);
  const budgets = new DurableBudgetService(log);
  const context = new DurableSessionContextService(log);
  const observations = new DurableObservationService(log);

  await log.append("pam.program_run.started", { programRunId: "pr-objects", programId: "std.test", input: { task: "inspect durable objects" } }, { eventId: "evt-pr-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-objects" } });
  await log.append("pam.flow.node_started", { programRunId: "pr-objects", nodeRunId: "nr-objects", nodeId: "node-1", nodeType: "call", input: { prompt: "hello" }, invocationId: "inv-objects", manifestId: "inv-objects" }, { eventId: "evt-node-start", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "pr-objects", nodeRunId: "nr-objects", invocationId: "inv-objects" } });
  await budgets.allocate("pr-objects", { calls: 4, tokens: 100 }, { ledgerId: "budget:pr-objects", scopeRef: "programRun:pr-objects", eventId: "evt-budget-alloc", threshold: 0.5 });
  await budgets.consume("pr-objects", { calls: 2, tokens: 60 }, { ledgerId: "budget:pr-objects", nodeRunId: "nr-objects", primitive: "test", eventId: "evt-budget-consume", enforce: false });
  await control.checkpoint("pr-objects", { checkpointId: "cp-objects", nodeRunId: "nr-objects", label: "safe point", stateRef: "artifact:state", eventId: "evt-checkpoint", timestamp: "2026-01-01T00:00:02.000Z" });
  await context.createContextHandle("pr-objects", { handleId: "ctx-objects", nodeRunId: "nr-objects", kind: "slice", sourceRef: "artifact:source", eventId: "evt-context-create" });
  await context.peekContext("pr-objects", "ctx-objects", { nodeRunId: "nr-objects", bytesRead: 42, resultRef: "artifact:peek", eventId: "evt-context-peek" });
  await context.selectAgentSession("pr-objects", { bindingId: "session-objects", nodeRunId: "nr-objects", agentId: "agent-objects", mode: "fresh", sessionId: "sess-objects", sessionPath: "/tmp/session-objects.jsonl", eventId: "evt-session" });
  await observations.record("pr-objects", { observationId: "obs-objects", nodeRunId: "nr-objects", summary: "durable observation", refs: ["contextHandle:ctx-objects"], artifactRefs: ["artifact:result"], rawOutputRefs: ["artifact:raw"], eventId: "evt-observation" });
  return log;
}

describe("durable PAM object projection and actions", () => {
  test("inspects durable-flow object refs, lists them, and searches projection text", async () => {
    const { store } = await tempStore();
    await seedDurableObjects(store);
    const ctx = serviceContext(store);

    const refs = [
      { type: "programRun", id: "pr-objects" },
      { type: "nodeRun", id: "nr-objects" },
      { type: "checkpoint", id: "cp-objects" },
      { type: "budgetLedger", id: "budget:pr-objects" },
      { type: "contextHandle", id: "ctx-objects" },
      { type: "observation", id: "obs-objects" },
      { type: "agentSessionBinding", id: "session-objects" }
    ] as const;

    for (const ref of refs) {
      const projection = await inspectPamObject(ctx, ref);
      expect(projection.ref).toEqual(ref);
      expect(projection.title.length).toBeGreaterThan(0);
      expect(projection.actions.some(action => action.kind === "inspect")).toBe(true);
    }

    const program = await inspectPamObject(ctx, { type: "programRun", id: "pr-objects" });
    expect(program.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["Overview", "Nodes", "Checkpoints", "Budgets", "Context handles", "Observations", "Agent sessions"]));
    expect(program.relations.some(rel => rel.ref.type === "nodeRun" && rel.ref.id === "nr-objects")).toBe(true);
    expect(program.actions.some(action => action.kind === "checkpoint-program-run" && action.enabled)).toBe(true);

    const session = await inspectPamObject(ctx, { type: "agentSessionBinding", id: "session-objects" });
    expect(session.actions.find(action => action.kind === "open-session")?.metadata?.sessionPath).toBe("/tmp/session-objects.jsonl");

    expect((await listPamObjects(ctx, "programRun")).map(projection => projection.ref.id)).toContain("pr-objects");
    expect((await listPamObjects(ctx, "observation", { query: "durable observation" })).map(projection => projection.ref.id)).toEqual(["obs-objects"]);
    expect((await searchPamObjects(ctx, "safe point", { types: ["checkpoint"] })).map(projection => projection.ref.id)).toEqual(["cp-objects"]);
  });

  test("mutating durable object actions append runtime events through control services", async () => {
    const { store } = await tempStore();
    const log = await seedDurableObjects(store);
    const ctx = serviceContext(store);

    const checkpoint = (await deriveActionsForObject(ctx, { type: "programRun", id: "pr-objects" })).find(action => action.kind === "checkpoint-program-run")!;
    await executePamObjectAction(ctx, checkpoint, { label: "operator checkpoint", operator: "tester" });
    expect((await inspectPamObject(ctx, { type: "programRun", id: "pr-objects" })).relations.some(rel => rel.ref.type === "checkpoint")).toBe(true);

    const pause = (await deriveActionsForObject(ctx, { type: "programRun", id: "pr-objects" })).find(action => action.kind === "pause-program-run")!;
    await executePamObjectAction(ctx, pause, { operator: "tester" });
    expect((await inspectPamObject(ctx, { type: "programRun", id: "pr-objects" })).status).toBe("paused");

    const resume = (await deriveActionsForObject(ctx, { type: "programRun", id: "pr-objects" })).find(action => action.kind === "resume-program-run")!;
    expect(resume.label).toContain("event-only");
    expect(resume.metadata?.resumeSemantics).toContain("control-state-only");
    await executePamObjectAction(ctx, resume, { operator: "tester" });
    expect((await inspectPamObject(ctx, { type: "programRun", id: "pr-objects" })).status).toBe("running");

    const cancelNode = (await deriveActionsForObject(ctx, { type: "nodeRun", id: "nr-objects" })).find(action => action.kind === "cancel-node-run")!;
    await executePamObjectAction(ctx, cancelNode, { operator: "tester" });
    expect((await inspectPamObject(ctx, { type: "nodeRun", id: "nr-objects" })).status).toBe("cancelled");

    const cancelProgram = (await deriveActionsForObject(ctx, { type: "programRun", id: "pr-objects" })).find(action => action.kind === "cancel-program-run")!;
    await executePamObjectAction(ctx, cancelProgram, { operator: "tester" });
    expect((await inspectPamObject(ctx, { type: "programRun", id: "pr-objects" })).status).toBe("cancelled");

    const eventTypes = (await log.read({ eventTypePrefix: "pam." })).map(event => event.eventType);
    expect(eventTypes).toEqual(expect.arrayContaining(["pam.checkpoint.created", "pam.program_run.paused", "pam.program_run.resumed", "pam.flow.node_failed", "pam.program_run.cancelled"]));
  });
});
