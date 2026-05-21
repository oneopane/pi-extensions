import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, DurableRuntimeControlService, InMemoryPamExecutionLog, MeshStoreExecutionLog } from "../src/kernel";
import { serviceContext } from "../src/services/context";
import { runProgramService } from "../src/services/programs";
import { createRalphLikeLoopController, runRalphLikeLoop, runRalphLikePamLoop } from "../src/std";
import { tempDurableStore } from "./helpers";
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
    expect(nodes.map(node => node.nodeType)).toEqual(["loop.iteration", "loop.iteration"]);
    expect(index.events.filter(event => event.eventType === "pam.loop.iteration_completed").every(event => (event.payload as any).loopKind === "pamLoop")).toBe(true);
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

  test("Ralph profile runs over pamLoop with durable generic loop nodes", async () => {
    const { store } = await tempDurableStore("pam-ralph-profile-test-");
    const log = new MeshStoreExecutionLog(store);
    const flow = sdk.createFlow({ store, executionLog: log, flowId: "ralph-profile", programId: "std.ralph.loop", budget: { loopIterations: 10 } });
    const result = await runRalphLikePamLoop({
      flow,
      log,
      programRunId: "ralph-profile",
      task: { title: "Profile over pamLoop", artifactRef: "artifact:task" },
      initialState: { count: 0 },
      maxIterations: 5,
      reflectEvery: 2,
      step: ({ iteration, state }) => ({ state: { count: state.count + 1 }, summary: `profile iteration ${iteration}`, artifactRefs: [`artifact:profile-${iteration}`], completed: iteration >= 1 }),
      reflect: ({ iteration }) => ({ summary: `profile reflection ${iteration}`, refs: ["artifact:reflection"] })
    });

    expect(result.status).toBe("succeeded");
    expect(result.iterations).toBe(2);
    expect(result.state).toEqual({ count: 2 });
    expect(result.checkpointIds).toHaveLength(2);
    expect(result.observationIds).toHaveLength(3);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const nodes = index.nodeRunsByProgramRun.get("ralph-profile") ?? [];
    expect(nodes.map(node => node.nodeType)).toEqual(["loop.iteration", "loop.iteration"]);
    expect(index.events.filter(event => event.eventType === "pam.loop.iteration_completed").every(event => (event.payload as any).status === "succeeded")).toBe(true);
    expect(index.budgetLedgersById.get("budget:ralph-profile")?.used.loopIterations).toBe(2);
  });

  test("std.ralph.loop standard program is implemented by the pamLoop profile", async () => {
    const { store } = await tempDurableStore("pam-std-ralph-profile-test-");
    const result = await runProgramService(serviceContext(store), { program: "std.ralph.loop", input: { task: "standard profile", maxIterations: 2, reflectEvery: 0 } });
    expect(result.status).toBe("succeeded");
    expect((result.output as any).state).toEqual({ lastIteration: 1 });

    const index = buildDurableExecutionIndex(await new MeshStoreExecutionLog(store).read({ eventTypePrefix: "pam." }));
    const nodes = index.nodeRunsByProgramRun.get(result.programRunId) ?? [];
    expect(nodes.filter(node => node.nodeType === "loop.iteration")).toHaveLength(2);
    expect(nodes.some(node => node.nodeType === "std.ralph.iteration")).toBe(false);
  });

  test("is exported through the additive standard behavior surface", () => {
    expect(typeof sdk.runRalphLikeLoop).toBe("function");
    expect(typeof sdk.runRalphLikePamLoop).toBe("function");
    expect(typeof sdk.createRalphLikeLoopController).toBe("function");
  });
});
