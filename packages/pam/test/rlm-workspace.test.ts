import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, InMemoryPamExecutionLog } from "../src/kernel";
import { projectPamWorklist, projectRlmWorkspace, runRlmWorkspace } from "../src/std";
import * as sdk from "../src/sdk";

describe("RLM workspace standard behavior", () => {
  test("decomposes frontier over durable context handles, observations, fresh sessions, and budgets", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await runRlmWorkspace({
      log,
      workspaceId: "workspace-1",
      programRunId: "rlm-1",
      task: "Research the architecture",
      rootPayload: { topic: "PAM" },
      agentId: "researcher",
      maxDepth: 2,
      maxCalls: 4,
      maxFanout: 2,
      step: ({ item, contextHandleId }) => ({
        summary: `processed ${item.itemId}`,
        refs: [`contextHandle:${contextHandleId}`],
        artifactRefs: [`artifact:${item.itemId}`],
        childItems: item.depth === 0 ? ([{ prompt: "Explore branch A", payload: { branch: "A" } }, { prompt: "Explore branch B", payload: { branch: "B" } }] as any) : []
      })
    });

    expect(result.status).toBe("succeeded");
    expect(result.processed).toBe(3);
    expect(result.frontier).toEqual([]);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const projection = projectRlmWorkspace(index, "workspace-1", "rlm-1");
    expect(projection.completed.map(item => item.itemId)).toEqual(["root", "root.1", "root.2"]);
    expect(projection.frontier).toEqual([]);
    expect(index.contextHandlesByRun.get("rlm-1")?.map(handle => handle.kind)).toEqual(["rlm-work-item", "rlm-work-item", "rlm-work-item"]);
    expect(index.sessionBindingsByRun.get("rlm-1")?.every(binding => binding.mode === "fresh" && binding.agentId === "researcher")).toBe(true);
    expect(index.budgetLedgersById.get("budget:rlm-1")?.used).toMatchObject({ rlmCalls: 3, rlmFanout: 2, contextReads: 3 });
    expect(index.observationsById.get("rlm-1:rlm:root:completed")?.artifactRefs).toEqual(["artifact:root"]);
    expect(index.events.some(event => event.eventType === "pam.worklist.item_completed")).toBe(true);
    expect((index.observationsById.get("rlm-1:rlm:root:completed")?.metadata as any)?.pamWorklist?.worklistId).toBe("workspace-1");
    expect(projectPamWorklist(index, "workspace-1", "rlm-1").completed.map(item => item.itemId)).toEqual(["root", "root.1", "root.2"]);
  });

  test("preserves frontier projection when maxCalls stops recursive exploration", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await runRlmWorkspace({
      log,
      workspaceId: "workspace-frontier",
      programRunId: "rlm-frontier",
      task: "Explore",
      maxDepth: 3,
      maxCalls: 1,
      maxFanout: 3,
      step: () => ({ summary: "root only", childItems: [{ prompt: "A" }, { prompt: "B" }, { prompt: "C" }] })
    });
    expect(result.status).toBe("exhausted");
    expect(result.frontier.map(item => item.itemId)).toEqual(["root.1", "root.2", "root.3"]);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const projection = projectRlmWorkspace(index, "workspace-frontier", "rlm-frontier");
    expect(projection.completed.map(item => item.itemId)).toEqual(["root"]);
    expect(projection.frontier.map(item => item.itemId)).toEqual(["root.1", "root.2", "root.3"]);
    expect(projectPamWorklist(index, "workspace-frontier", "rlm-frontier").frontier.map(item => item.itemId)).toEqual(["root.1", "root.2", "root.3"]);
  });

  test("is exported through the additive SDK surface", () => {
    expect(typeof sdk.runRlmWorkspace).toBe("function");
    expect(typeof sdk.projectRlmWorkspace).toBe("function");
  });
});
