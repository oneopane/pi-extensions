import { describe, expect, test } from "bun:test";
import { tempDurableStore } from "./helpers";
import { serviceContext } from "../src/services/context";
import { inspectPamObject, topologyProjectionService } from "../src/services/projections";
import { MeshStoreExecutionLog } from "../src/kernel";
import { createFlow, pamLoop, pamWorklist } from "../src/sdk";
import { runRalphLikeLoop, runRlmWorkspace } from "../src/std";

async function tempStore() {
  return (await tempDurableStore("pam-loop-rlm-projections-test-")).store;
}

function sectionContent(projection: Awaited<ReturnType<typeof inspectPamObject>>, title: string): any {
  return projection.sections?.find(section => section.title === title)?.content;
}

describe("loop and RLM specialized durable projections", () => {
  test("generic pamLoop ProgramRun projection surfaces status, work items, checkpoints, observations, budgets, and artifacts", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    const flow = createFlow({ store, executionLog: log, flowId: "pam-loop-view", programId: "std.pam.loop", budget: { loopIterations: 10 } });
    await pamLoop({
      flow,
      input: { queue: [1, 2] },
      maxIterations: 5,
      checkpoint: "each-iteration",
      observation: "summary",
      initialState: ({ input }) => ({ queue: [...input.queue], processed: [] as number[] }),
      next: ({ state }) => state.queue.length ? { kind: "item", item: state.queue[0], itemId: `item-${state.queue[0]}`, summary: `process ${state.queue[0]}` } : { kind: "done" },
      map: ({ item }) => ({ value: item }),
      run: ({ programInput }) => ({ status: "succeeded", output: { value: programInput.value * 2 } }),
      reduce: ({ state, item, result }) => ({ state: { queue: state.queue.slice(1), processed: [...state.processed, result.output!.value] }, summary: `processed ${item}`, artifactRefs: [`artifact:item-${item}`], done: state.queue.length === 1 })
    });
    const projection = await inspectPamObject(serviceContext(store), { type: "programRun", id: "pam-loop-view" });

    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["PamLoop status", "PamLoop work items", "PamLoop checkpoints", "PamLoop observations", "PamLoop budget summary", "PamLoop artifact refs"]));
    expect(sectionContent(projection, "PamLoop status")).toMatchObject({ programRunId: "pam-loop-view", programId: "std.pam.loop", status: "succeeded", iterations: 2, checkpoints: 2, observations: 2 });
    expect(sectionContent(projection, "PamLoop work items").map((row: any) => row.itemId)).toEqual(["item-1", "item-2"]);
    expect(sectionContent(projection, "PamLoop work items").every((row: any) => row.nodeRunId?.startsWith("node-"))).toBe(true);
    expect(sectionContent(projection, "PamLoop checkpoints")).toHaveLength(2);
    expect(sectionContent(projection, "PamLoop observations")).toHaveLength(2);
    expect(sectionContent(projection, "PamLoop budget summary").used.loopIterations).toBe(2);
    expect(sectionContent(projection, "PamLoop artifact refs")).toEqual(["artifact:item-1", "artifact:item-2"]);
  });

  test("generic pamWorklist ProgramRun projection surfaces frontier topology and artifacts", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    const flow = createFlow({ store, executionLog: log, flowId: "pam-worklist-view", programId: "std.pam.worklist", budget: { loopIterations: 10 } });
    await pamWorklist({
      flow,
      input: { task: "inspect worklist" },
      worklistId: "view-worklist",
      maxItems: 1,
      maxFanout: 2,
      observation: "summary",
      initialAccumulator: () => ({}),
      seed: ({ input }) => ({ itemId: "root", item: { prompt: input.task }, summary: input.task }),
      map: ({ item }) => item.item,
      run: () => ({ status: "succeeded", output: {} }),
      expand: () => ({ summary: "expanded root", artifactRefs: ["artifact:root"], children: [{ item: { prompt: "child a" } }, { item: { prompt: "child b" } }] })
    });
    const projection = await inspectPamObject(serviceContext(store), { type: "programRun", id: "pam-worklist-view" });

    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["PamWorklist", "PamWorklist frontier", "PamWorklist completed", "PamWorklist observations", "PamWorklist budget summary", "PamWorklist artifact refs"]));
    expect(sectionContent(projection, "PamWorklist")).toMatchObject({ programRunId: "pam-worklist-view", worklistIds: ["view-worklist"], completed: 1, frontier: 2 });
    expect(sectionContent(projection, "PamWorklist frontier").map((row: any) => row.itemId)).toEqual(["root.1", "root.2"]);
    expect(sectionContent(projection, "PamWorklist completed").map((row: any) => row.itemId)).toEqual(["root"]);
    expect(sectionContent(projection, "PamWorklist artifact refs")).toEqual(["artifact:root"]);
  });

  test("Ralph profile ProgramRun projection surfaces generic pamLoop status, checkpoints, budgets, artifacts, and controls", async () => {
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

    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["PamLoop status", "PamLoop work items", "PamLoop checkpoints", "PamLoop observations", "PamLoop budget summary", "PamLoop artifact refs"]));
    expect(sectionContent(projection, "PamLoop status")).toMatchObject({ programRunId: "loop-view", status: "succeeded", iterations: 2, checkpoints: 3, observations: 3 });
    expect(sectionContent(projection, "PamLoop work items")).toHaveLength(2);
    expect(sectionContent(projection, "PamLoop checkpoints").map((row: any) => row.checkpointId)).toContain("loop-view:iteration:1:checkpoint");
    expect(sectionContent(projection, "PamLoop budget summary").used.loopIterations).toBe(2);
    expect(sectionContent(projection, "PamLoop artifact refs")).toEqual(expect.arrayContaining(["artifact:iteration-0", "artifact:iteration-1", "artifact:reflection"]));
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
