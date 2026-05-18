import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { topologyProjectionService } from "../src/services/projections";
import { topologyTreeLines } from "../src/ui/topologyView";
import { MeshStore, now } from "../src/store";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-topology-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedGraph(store: MeshStore) {
  const at = now();
  await store.update("seed.topology", state => {
    state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
    state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "work", status: "failed", depth: 0, remainingDepth: 3, createdAt: at, updatedAt: at };
    state.invocations ??= {};
    state.invocations["inv-1"] = { invocationId: "inv-1", runId: "run-1", targetAgentId: "agent-1", taskId: "task-1", status: "failed", createdAt: at, updatedAt: at, session: { sessionId: "s", bindingStatus: "missing", interactable: false } };
    state.invocations["inv-2"] = { invocationId: "inv-2", runId: "run-1", targetAgentId: "agent-2", taskId: "task-1", parentInvocationId: "inv-1", status: "succeeded", createdAt: at, updatedAt: at, session: { sessionId: "s2", bindingStatus: "missing", interactable: false } };
    state.flowGraphs ??= {};
    state.flowGraphs["graph-1"] = { graphId: "graph-1", flowId: "flow-1", kind: "parallel", status: "failed", createdAt: at, updatedAt: at, nodes: [{ id: "n1", type: "invocation", label: "first", invocationId: "inv-1", runId: "run-1", status: "failed" }, { id: "n2", type: "invocation", label: "second", invocationId: "inv-2", runId: "run-1", status: "succeeded" }], edges: [{ from: "n1", to: "n2", type: "next" }] };
  });
}

describe("PAM topology projection", () => {
  test("renders flow graphs as trees and highlights failed nodes", async () => {
    const store = await tempStore();
    await seedGraph(store);
    const projection = await topologyProjectionService(serviceContext(store), { type: "flowGraph", id: "graph-1" });
    const topology = projection.sections?.find(section => section.title === "Topology tree")?.content as string[];

    expect(projection.title).toContain("Topology");
    expect(topology.some(line => line.includes("! n1") && line.includes("[failed]"))).toBe(true);
    expect(topology.some(line => line.includes("✓ -next→ n2") && line.includes("[succeeded]"))).toBe(true);
  });

  test("UI tree lines expose inspectable graph nodes", async () => {
    const store = await tempStore();
    await seedGraph(store);
    const projection = await topologyProjectionService(serviceContext(store), { type: "flowGraph", id: "graph-1" });
    const lines = topologyTreeLines(projection);
    expect(lines.some(line => line.includes("! n1 first [failed]"))).toBe(true);
    expect(lines.some(line => line.includes("✓ -next→ n2 second [succeeded]"))).toBe(true);
  });

  test("run and invocation topology render inferred trees", async () => {
    const store = await tempStore();
    await seedGraph(store);
    const runProjection = await topologyProjectionService(serviceContext(store), { type: "run", id: "run-1" });
    const runLines = runProjection.sections?.find(section => section.title === "Topology tree")?.content as string[];
    expect(runLines).toContain("run run-1 [failed]");
    expect(runLines.some(line => line.includes("task:task-1") && line.includes("[failed]"))).toBe(true);
    expect(runLines.some(line => line.includes("invocation:inv-2") && line.includes("[succeeded]"))).toBe(true);

    const invocationProjection = await topologyProjectionService(serviceContext(store), { type: "invocation", id: "inv-1" });
    const invocationLines = invocationProjection.sections?.find(section => section.title === "Topology tree")?.content as string[];
    expect(invocationLines[0]).toContain("invocation:inv-1");
    expect(invocationLines.some(line => line.includes("invocation:inv-2"))).toBe(true);
  });
});
