import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, DurableRuntimeControlService, InMemoryPamExecutionLog } from "../src/kernel";
import { createRalphLikeLoopController, runRalphLikeLoop } from "../src/std";
import * as sdk from "../src/sdk";

describe("standard Ralph-like loop behavior", () => {
  test("runs trusted callback iterations with durable events, checkpoints, observations, reflection, and completion guard", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await runRalphLikeLoop({
      log,
      programRunId: "loop-1",
      task: { title: "Implement feature", artifactRef: "artifact:task-md", checklist: [{ id: "todo-1", text: "write code" }] },
      initialState: { count: 0 },
      maxIterations: 5,
      reflectEvery: 2,
      budget: { loopIterations: 10 },
      step: ({ iteration, state }) => ({
        state: { count: state.count + 1 },
        summary: `iteration ${iteration} complete`,
        refs: [`artifact:iter-${iteration}`],
        checklist: [{ id: "todo-1", text: "write code", done: iteration >= 1 }],
        completed: iteration >= 1
      }),
      reflect: ({ iteration }) => ({ summary: `reflection at ${iteration}`, refs: ["artifact:reflection"] })
    });

    expect(result.status).toBe("succeeded");
    expect(result.iterations).toBe(2);
    expect(result.checkpointIds).toEqual(["loop-1:iteration:0:checkpoint", "loop-1:iteration:1:checkpoint"]);
    expect(result.observationIds).toEqual(["loop-1:iteration:0:observation", "loop-1:iteration:1:observation", "loop-1:reflection:1:observation"]);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const run = index.programRunsById.get("loop-1")!;
    const nodes = index.nodeRunsByProgramRun.get("loop-1") ?? [];
    expect(run.status).toBe("succeeded");
    expect(run.checkpointIds).toContain("loop-1:iteration:1:checkpoint");
    expect(run.observationIds).toContain("loop-1:reflection:1:observation");
    expect(nodes.map(node => node.nodeType)).toEqual(["std.ralph.iteration", "std.ralph.iteration", "std.ralph.reflection"]);
    expect(index.budgetLedgersById.get("budget:loop-1")?.used.loopIterations).toBe(2);
  });

  test("honors pause and cancel state at checkpoint boundaries without privileged runtime hooks", async () => {
    const log = new InMemoryPamExecutionLog();
    const control = new DurableRuntimeControlService(log);
    const paused = await runRalphLikeLoop({
      log,
      programRunId: "loop-paused",
      task: { title: "Pause after checkpoint" },
      initialState: { count: 0 },
      maxIterations: 3,
      step: async ({ iteration, state, programRunId }) => {
        if (iteration === 0) await control.pauseProgramRun(programRunId, { reason: "operator" });
        return { state: { count: state.count + 1 }, summary: "paused soon" };
      }
    });
    expect(paused.status).toBe("paused");
    expect(paused.iterations).toBe(1);

    const cancelledLog = new InMemoryPamExecutionLog();
    const controller = createRalphLikeLoopController(cancelledLog, "loop-cancelled");
    const cancelled = await runRalphLikeLoop({
      log: cancelledLog,
      programRunId: "loop-cancelled",
      task: { title: "Cancel after checkpoint" },
      initialState: { count: 0 },
      maxIterations: 3,
      step: async ({ iteration, state }) => {
        if (iteration === 0) await controller.cancel("stop subtree");
        return { state: { count: state.count + 1 }, summary: "cancelled soon" };
      }
    });
    expect(cancelled.status).toBe("cancelled");
    expect((await controller.status()).cancelled).toBe(true);
  });

  test("is exported through the additive standard behavior surface", () => {
    expect(typeof sdk.runRalphLikeLoop).toBe("function");
    expect(typeof sdk.createRalphLikeLoopController).toBe("function");
  });
});
