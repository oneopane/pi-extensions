import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { inspectPamObject, topologyProjectionService } from "../src/services/projections";
import { MeshStore } from "../src/store";
import { MeshStoreExecutionLog } from "../src/kernel";
import { runRalphLikeLoop, runRlmWorkspace } from "../src/std";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-loop-rlm-projections-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

function sectionContent(projection: Awaited<ReturnType<typeof inspectPamObject>>, title: string): any {
  return projection.sections?.find(section => section.title === title)?.content;
}

describe("loop and RLM specialized durable projections", () => {
  test("Ralph-like ProgramRun projection surfaces loop status, checkpoints, budgets, artifacts, and controls", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    await runRalphLikeLoop({
      log,
      programRunId: "loop-view",
      task: { title: "Inspect loop", artifactRef: "artifact:task", checklist: [{ id: "one", text: "do one" }] },
      initialState: { count: 0 },
      maxIterations: 3,
      reflectEvery: 2,
      budget: { loopIterations: 10 },
      step: ({ iteration, state }) => ({ state: { count: state.count + 1 }, summary: `iteration ${iteration}`, artifactRefs: [`artifact:iteration-${iteration}`], checklist: [{ id: "one", text: "do one", done: iteration >= 1 }], completed: iteration === 1 }),
      reflect: ({ iteration }) => ({ summary: `reflection ${iteration}`, refs: ["artifact:reflection"] })
    });
    const projection = await inspectPamObject(serviceContext(store), { type: "programRun", id: "loop-view" });

    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["Loop status", "Loop iterations", "Loop reflections", "Loop checkpoints", "Loop budget summary", "Loop artifact refs"]));
    expect(sectionContent(projection, "Loop status")).toMatchObject({ programRunId: "loop-view", status: "succeeded", iterations: 2, task: "Inspect loop" });
    expect(sectionContent(projection, "Loop iterations")).toHaveLength(2);
    expect(sectionContent(projection, "Loop reflections")).toHaveLength(1);
    expect(sectionContent(projection, "Loop checkpoints").map((row: any) => row.checkpointId)).toContain("loop-view:iteration:1:checkpoint");
    expect(sectionContent(projection, "Loop budget summary").used.loopIterations).toBe(2);
    expect(sectionContent(projection, "Loop artifact refs")).toEqual(expect.arrayContaining(["artifact:iteration-0", "artifact:iteration-1", "artifact:reflection"]));
    expect(projection.actions.some(action => action.kind === "checkpoint-program-run" && !action.enabled)).toBe(true);
  });

  test("RLM workspace projection surfaces frontier, completed work, contexts, budgets, observations, and topology", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    await runRlmWorkspace({
      log,
      workspaceId: "workspace-view",
      programRunId: "rlm-view",
      task: "Explore workspace",
      maxDepth: 2,
      maxCalls: 1,
      maxFanout: 2,
      step: ({ item, contextHandleId }) => ({
        summary: `completed ${item.itemId}`,
        refs: [`contextHandle:${contextHandleId}`],
        artifactRefs: [`artifact:${item.itemId}`],
        childItems: [{ prompt: "child a" }, { prompt: "child b" }]
      })
    });
    const projection = await inspectPamObject(serviceContext(store), { type: "programRun", id: "rlm-view" });

    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["RLM workspace", "RLM frontier", "RLM completed", "RLM failed", "RLM observations", "RLM context inspectors", "RLM budget summary", "RLM artifact refs"]));
    expect(sectionContent(projection, "RLM workspace")).toMatchObject({ workspaceId: "workspace-view", programRunId: "rlm-view", status: "exhausted", processed: 1 });
    expect(sectionContent(projection, "RLM frontier").map((item: any) => item.itemId).sort()).toEqual(["root.1", "root.2"]);
    expect(sectionContent(projection, "RLM completed").map((item: any) => item.itemId)).toEqual(["root"]);
    expect(sectionContent(projection, "RLM context inspectors")[0]).toMatchObject({ handleId: "rlm-view:rlm:context:root", kind: "rlm-work-item", operations: 1, lastOperation: "pam.context_handle.peeked" });
    expect(sectionContent(projection, "RLM budget summary").used).toMatchObject({ rlmCalls: 1, rlmFanout: 2, contextReads: 1 });
    expect(sectionContent(projection, "RLM artifact refs")).toEqual(["artifact:root"]);

    const topology = await topologyProjectionService(serviceContext(store), { type: "programRun", id: "rlm-view" });
    const lines = topology.sections?.find(section => section.title === "Topology tree")?.content as string[];
    expect(lines.some(line => line.includes("nodeRun:rlm-view:rlm:item:root std.rlm.step"))).toBe(true);
  });
});
