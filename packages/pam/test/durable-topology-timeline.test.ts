import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { lineageProjectionService, timelineProjectionService, topologyProjectionService } from "../src/services/projections";
import { lineageLines } from "../src/ui/lineageView";
import { timelineLines } from "../src/ui/timelineView";
import { topologyTreeLines } from "../src/ui/topologyView";
import { MeshStore } from "../src/store";
import { DurableObservationService, DurableSessionContextService, MeshStoreExecutionLog } from "../src/kernel";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-durable-topology-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedDurableGraph(store: MeshStore) {
  const log = new MeshStoreExecutionLog(store);
  const context = new DurableSessionContextService(log);
  const observations = new DurableObservationService(log);
  await log.append("pam.program_run.started", { programRunId: "pr-top", programId: "std.parent" }, { eventId: "evt-pr-top-start", timestamp: "2026-05-16T00:00:00.000Z", causality: { programRunId: "pr-top" } });
  await log.append("pam.flow.node_started", { programRunId: "pr-top", nodeRunId: "nr-root", nodeId: "root", nodeType: "sequence", input: { task: "root" } }, { eventId: "evt-nr-root-start", timestamp: "2026-05-16T00:00:01.000Z", causality: { programRunId: "pr-top", nodeRunId: "nr-root" } });
  await log.append("pam.flow.node_started", { programRunId: "pr-top", nodeRunId: "nr-child", nodeId: "child", nodeType: "call", invocationId: "inv-top", manifestId: "inv-top" }, { eventId: "evt-nr-child-start", timestamp: "2026-05-16T00:00:02.000Z", causality: { programRunId: "pr-top", nodeRunId: "nr-child", parentNodeRunId: "nr-root", invocationId: "inv-top" } });
  await context.createContextHandle("pr-top", { handleId: "ctx-top", nodeRunId: "nr-child", kind: "search", sourceRef: "artifact:source", eventId: "evt-context" });
  await observations.record("pr-top", { observationId: "obs-top", nodeRunId: "nr-child", summary: "topology observation", refs: ["contextHandle:ctx-top"], artifactRefs: ["artifact:result"], eventId: "evt-observation" });
  await log.append("pam.flow.node_completed", { programRunId: "pr-top", nodeRunId: "nr-child", nodeId: "child", nodeType: "call", output: { ok: true } }, { eventId: "evt-nr-child-done", timestamp: "2026-05-16T00:00:05.000Z", causality: { programRunId: "pr-top", nodeRunId: "nr-child", invocationId: "inv-top" } });
  await log.append("pam.program_run.started", { programRunId: "pr-child", programId: "std.child", parentProgramRunId: "pr-top" }, { eventId: "evt-pr-child-start", timestamp: "2026-05-16T00:00:06.000Z", causality: { programRunId: "pr-child", parentProgramRunId: "pr-top" } });
  await log.append("pam.flow.node_started", { programRunId: "pr-child", nodeRunId: "nr-grandchild", nodeId: "grandchild", nodeType: "std.ralph.iteration" }, { eventId: "evt-nr-grandchild-start", timestamp: "2026-05-16T00:00:07.000Z", causality: { programRunId: "pr-child", nodeRunId: "nr-grandchild" } });
  await log.append("pam.program_run.paused", { programRunId: "pr-child", reason: "test pause" }, { eventId: "evt-pr-child-pause", timestamp: "2026-05-16T00:00:08.000Z", causality: { programRunId: "pr-child" } });
}

describe("durable ProgramRun/NodeRun topology, timeline, and lineage", () => {
  test("topology projection renders ProgramRun and NodeRun trees", async () => {
    const store = await tempStore();
    await seedDurableGraph(store);
    const ctx = serviceContext(store);

    const programTopology = await topologyProjectionService(ctx, { type: "programRun", id: "pr-top" });
    const programLines = programTopology.sections?.find(section => section.title === "Topology tree")?.content as string[];
    expect(programLines[0]).toContain("programRun:pr-top std.parent [running]");
    expect(programLines.some(line => line.includes("nodeRun:nr-root sequence root [running]"))).toBe(true);
    expect(programLines.some(line => line.includes("child→ nodeRun:nr-child call child [succeeded]"))).toBe(true);
    expect(programLines.some(line => line.includes("child→ programRun:pr-child std.child [paused]"))).toBe(true);
    expect(topologyTreeLines(programTopology).some(line => line.includes("programRun:pr-child"))).toBe(true);

    const nodeTopology = await topologyProjectionService(ctx, { type: "nodeRun", id: "nr-root" });
    const nodeLines = nodeTopology.sections?.find(section => section.title === "Topology tree")?.content as string[];
    expect(nodeLines[0]).toContain("nodeRun:nr-root sequence root [running]");
    expect(nodeLines.some(line => line.includes("invocation:inv-top"))).toBe(true);
  });

  test("timeline projection uses durable execution events for ProgramRuns and NodeRuns", async () => {
    const store = await tempStore();
    await seedDurableGraph(store);
    const ctx = serviceContext(store);

    const programTimeline = await timelineProjectionService(ctx, { type: "programRun", id: "pr-top" });
    expect(programTimeline.map(event => event.eventType)).toEqual(expect.arrayContaining(["pam.program_run.started", "pam.flow.node_started", "pam.observation.created", "pam.flow.node_completed"]));
    expect(programTimeline.map(event => event.timestamp)).toEqual([...programTimeline.map(event => event.timestamp)].sort());
    expect(timelineLines({ type: "programRun", id: "pr-top" }, programTimeline).some(line => line.includes("pam.observation.created") && line.includes("observation:obs-top"))).toBe(true);

    const nodeTimeline = await timelineProjectionService(ctx, { type: "nodeRun", id: "nr-child" });
    expect(nodeTimeline.map(event => event.eventType)).toEqual(expect.arrayContaining(["pam.flow.node_started", "pam.flow.node_completed"]));
    expect(nodeTimeline.some(event => event.refs?.some(ref => ref.type === "nodeRun" && ref.id === "nr-child"))).toBe(true);
  });

  test("lineage traverses durable ProgramRun, NodeRun, context, and observation relations", async () => {
    const store = await tempStore();
    await seedDurableGraph(store);
    const ctx = serviceContext(store);

    const lineage = await lineageProjectionService(ctx, { type: "programRun", id: "pr-top" });
    expect(lineage.edges.some(edge => edge.from.type === "programRun" && edge.to.type === "nodeRun" && edge.to.id === "nr-root" && edge.relation === "contains")).toBe(true);
    expect(lineage.edges.some(edge => edge.from.type === "programRun" && edge.to.type === "programRun" && edge.to.id === "pr-child" && edge.relation === "caused")).toBe(true);
    expect(lineage.edges.some(edge => edge.to.type === "observation" && edge.to.id === "obs-top")).toBe(true);
    expect(lineage.nodes.some(node => node.ref.type === "contextHandle" && node.ref.id === "ctx-top")).toBe(true);
    expect(lineage.nodes.some(node => node.ref.type === "nodeRun" && node.ref.id === "nr-child" && node.status === "succeeded")).toBe(true);
    expect(lineageLines({ type: "programRun", id: "pr-top" }, lineage.edges, lineage.nodes).some(line => line.includes("programRun:pr-top -contains-> nodeRun:nr-root"))).toBe(true);
  });
});
