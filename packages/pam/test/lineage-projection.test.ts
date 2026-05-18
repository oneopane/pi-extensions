import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { serviceContext } from "../src/services/context";
import { lineageProjectionService } from "../src/services/projections";
import { lineageLines } from "../src/ui/lineageView";
import { MeshStore, now } from "../src/store";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-lineage-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedLineage(store: MeshStore) {
  const at = now();
  await store.update("seed.lineage", state => {
    state.runs["run-original"] = { runId: "run-original", status: "failed", rootTaskIds: [], createdAt: at, updatedAt: at };
    state.runs["run-retry"] = { runId: "run-retry", status: "failed", rootTaskIds: [], createdAt: at, updatedAt: at };
    state.runs["run-third"] = { runId: "run-third", status: "succeeded", rootTaskIds: [], createdAt: at, updatedAt: at };
  });
  const repo = new RuntimeRepo(store);
  await repo.recordRelation({ edgeId: "edge-1", from: { type: "run", id: "run-retry" }, to: { type: "run", id: "run-original" }, relation: "rerun-of", createdAt: at });
  await repo.recordRelation({ edgeId: "edge-2", from: { type: "run", id: "run-third" }, to: { type: "run", id: "run-retry" }, relation: "rerun-of", createdAt: at });
}

describe("PAM lineage projection", () => {
  test("uses persisted relations to build lineage nodes and edges", async () => {
    const store = await tempStore();
    await seedLineage(store);
    const lineage = await lineageProjectionService(serviceContext(store), { type: "run", id: "run-original" });

    expect(lineage.edges.filter(edge => edge.relation === "rerun-of")).toHaveLength(2);
    expect(lineage.nodes.some(node => node.ref.type === "run" && node.ref.id === "run-retry")).toBe(true);
    expect(lineage.nodes.some(node => node.ref.type === "run" && node.ref.id === "run-third")).toBe(true);
    expect(lineage.nodes.some(node => node.status === "failed")).toBe(true);
  });

  test("lineage rebuilds persisted relation edges from durable events when relation cache is empty", async () => {
    const store = await tempStore();
    await seedLineage(store);
    await store.update("clear.relation.cache", state => { state.relations = {}; });

    const lineage = await lineageProjectionService(serviceContext(store), { type: "run", id: "run-original" });

    expect(lineage.edges.filter(edge => edge.relation === "rerun-of").map(edge => edge.edgeId).sort()).toEqual(["edge-1", "edge-2"]);
    expect((await store.load()).relations).toEqual({});
  });

  test("lineage view lines highlight failed nodes and render edges", async () => {
    const store = await tempStore();
    await seedLineage(store);
    const ref = { type: "run", id: "run-original" } as const;
    const lineage = await lineageProjectionService(serviceContext(store), ref);
    const lines = lineageLines(ref, lineage.edges, lineage.nodes);

    expect(lines[0]).toBe("PAM Lineage · run:run-original");
    expect(lines.some(line => line.includes("! run:run-original") && line.includes("[failed]"))).toBe(true);
    expect(lines.some(line => line.includes("run:run-retry -rerun-of-> run:run-original"))).toBe(true);
  });
});
