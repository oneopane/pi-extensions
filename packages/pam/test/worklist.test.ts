import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, DurableWorklistService, InMemoryPamExecutionLog } from "../src/kernel";
import { createFlow, pamWorklist, projectPamWorklist, z } from "../src/sdk";
import * as sdk from "../src/sdk";

describe("durable worklist primitive and pamWorklist", () => {
  test("DurableWorklistService emits explicit lifecycle events and projections", async () => {
    const log = new InMemoryPamExecutionLog();
    const service = new DurableWorklistService(log);
    await service.createWorklist("program-1", { worklistId: "wl-1", label: "Work", strategy: "fifo" });
    await service.enqueueItem("program-1", { worklistId: "wl-1", itemId: "root", depth: 0, ordinal: 0, summary: "root", payload: { prompt: "root" } });
    await service.startItem("program-1", { worklistId: "wl-1", itemId: "root", nodeRunId: "node-1", contextHandleId: "ctx-1" });
    await service.completeItem("program-1", { worklistId: "wl-1", itemId: "root", nodeRunId: "node-1", childItemIds: ["root.1"], summary: "done", artifactRefs: ["artifact:root"] });

    const events = await log.read({ eventTypePrefix: "pam.worklist." });
    expect(events.map(event => event.eventType).sort()).toEqual(["pam.worklist.created", "pam.worklist.item_completed", "pam.worklist.item_enqueued", "pam.worklist.item_started"].sort());

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.worklistsById.get("wl-1")?.completedItemIds).toEqual(["root"]);
    expect(index.worklistItemsById.get("wl-1:root")).toMatchObject({ itemId: "root", status: "completed", contextHandleId: "ctx-1", childItemIds: ["root.1"] });
    expect(index.objectsByRef.get("worklist:wl-1")).toBeTruthy();
    expect(index.objectsByRef.get("worklistItem:wl-1:root")).toBeTruthy();
  });

  test("pamWorklist processes FIFO root and child expansion with durable projection", async () => {
    const log = new InMemoryPamExecutionLog();
    const flow = createFlow({ flowId: "worklist-run-1", executionLog: log, programId: "std.pam.worklist", budget: { loopIterations: 10 } });
    const result = await pamWorklist({
      flow,
      input: { task: "expand" },
      worklistId: "wl-run-1",
      maxItems: 5,
      maxFanout: 2,
      observation: "summary",
      checkpoint: "each-item",
      initialAccumulator: () => ({ seen: [] as string[] }),
      seed: ({ input }) => ({ itemId: "root", item: { prompt: input.task }, summary: input.task }),
      map: ({ item }) => ({ prompt: item.item.prompt }),
      run: ({ item }) => ({ status: "succeeded", output: { prompt: item.item.prompt, expand: item.depth === 0 } }),
      expand: ({ result }) => ({ summary: `processed ${result.output!.prompt}`, artifactRefs: [`artifact:${result.output!.prompt}`], children: result.output!.expand ? [{ item: { prompt: "A" }, summary: "A" }, { item: { prompt: "B" }, summary: "B" }] : [] }),
      reduce: ({ accumulator, item }) => ({ accumulator: { seen: [...accumulator.seen, item.itemId] } }),
      finalize: ({ accumulator }) => accumulator
    });

    expect(result.status).toBe("succeeded");
    expect(result.processed).toBe(3);
    expect(result.completed.map(item => item.itemId)).toEqual(["root", "root.1", "root.2"]);
    expect(result.output.seen).toEqual(["root", "root.1", "root.2"]);
    expect(result.observationIds).toHaveLength(3);
    expect(result.checkpointIds).toHaveLength(3);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const projection = projectPamWorklist<{ prompt: string }>(index, "wl-run-1", "worklist-run-1");
    expect(projection.completed.map(item => item.itemId)).toEqual(["root", "root.1", "root.2"]);
    expect(projection.frontier).toEqual([]);
    expect(index.events.filter(event => event.eventType.startsWith("pam.worklist.")).length).toBeGreaterThanOrEqual(8);
    expect(index.programRunsById.get("worklist-run-1")?.status).toBe("succeeded");
  });

  test("maxItems returns exhausted and preserves pending frontier", async () => {
    const log = new InMemoryPamExecutionLog();
    const flow = createFlow({ flowId: "worklist-exhausted", executionLog: log, programId: "std.pam.worklist" });
    const result = await pamWorklist({
      flow,
      input: {},
      worklistId: "wl-exhausted",
      maxItems: 1,
      maxFanout: 3,
      initialAccumulator: () => ({}),
      seed: () => ({ itemId: "root", item: { prompt: "root" } }),
      map: ({ item }) => item.item,
      run: () => ({ status: "succeeded", output: {} }),
      expand: () => ({ children: [{ item: { prompt: "A" } }, { item: { prompt: "B" } }, { item: { prompt: "C" } }] })
    });

    expect(result.status).toBe("exhausted");
    expect(result.processed).toBe(1);
    expect(result.frontier.map(item => item.itemId)).toEqual(["root.1", "root.2", "root.3"]);
    const projection = projectPamWorklist(buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), "wl-exhausted", "worklist-exhausted");
    expect(projection.frontier.map(item => item.itemId)).toEqual(["root.1", "root.2", "root.3"]);
  });

  test("depth and fanout limits skip over-depth work and truncate children", async () => {
    const log = new InMemoryPamExecutionLog();
    const flow = createFlow({ flowId: "worklist-limits", executionLog: log, programId: "std.pam.worklist" });
    const result = await pamWorklist({
      flow,
      input: {},
      worklistId: "wl-limits",
      maxItems: 5,
      maxDepth: 0,
      maxFanout: 1,
      initialAccumulator: () => ({}),
      seed: () => ({ itemId: "root", item: { prompt: "root" } }),
      map: ({ item }) => item.item,
      run: () => ({ status: "succeeded", output: {} }),
      expand: () => ({ children: [{ item: { prompt: "A" } }, { item: { prompt: "B" } }] })
    });

    expect(result.status).toBe("succeeded");
    expect(result.completed.map(item => item.itemId)).toEqual(["root"]);
    expect(result.skipped.map(item => item.itemId)).toEqual(["root.1"]);
    expect(result.frontier).toEqual([]);
    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.worklistItemsById.get("wl-limits:root.1")?.status).toBe("skipped");
    expect(index.worklistItemsById.has("wl-limits:root.2")).toBe(false);
  });

  test("fail-fast records failed item and schema invalidity maps to output_invalid", async () => {
    const failedLog = new InMemoryPamExecutionLog();
    const failed = await pamWorklist({
      flow: createFlow({ flowId: "worklist-failed", executionLog: failedLog, programId: "std.pam.worklist" }),
      input: {},
      worklistId: "wl-failed",
      maxItems: 2,
      initialAccumulator: () => ({}),
      seed: () => ({ itemId: "root", item: { prompt: "root" } }),
      map: ({ item }) => item.item,
      run: () => ({ status: "failed", error: { message: "boom" } }),
      expand: () => ({})
    });
    expect(failed.status).toBe("failed");
    expect(failed.failed.map(item => item.itemId)).toEqual(["root"]);

    const invalidLog = new InMemoryPamExecutionLog();
    const invalid = await pamWorklist({
      flow: createFlow({ flowId: "worklist-invalid", executionLog: invalidLog, programId: "std.pam.worklist" }),
      input: {},
      worklistId: "wl-invalid",
      maxItems: 1,
      schemas: { programOutput: z.object({ ok: z.boolean() }) },
      initialAccumulator: () => ({}),
      seed: () => ({ itemId: "root", item: { prompt: "root" } }),
      map: ({ item }) => item.item,
      run: () => ({ status: "succeeded", output: { ok: "no" } as any }),
      expand: () => ({})
    });
    expect(invalid.status).toBe("output_invalid");
    expect(invalid.failed[0]).toMatchObject({ itemId: "root", status: "output_invalid" });
    expect(projectPamWorklist(buildDurableExecutionIndex(await invalidLog.read({ eventTypePrefix: "pam." })), "wl-invalid", "worklist-invalid").failed[0]).toMatchObject({ itemId: "root", status: "output_invalid" });
  });

  test("is exported through the additive SDK surface", () => {
    expect(typeof sdk.pamWorklist).toBe("function");
    expect(typeof sdk.projectPamWorklist).toBe("function");
  });
});
