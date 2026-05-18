import { describe, expect, test } from "bun:test";
import { buildDurableExecutionIndex, DurableRuntimeControlService, InMemoryPamExecutionLog } from "../src/kernel";
import { cancelRecursiveLoopSubtree, deriveRecursiveLoopAttentionCandidates, runRalphLikeLoop, spawnRecursiveRalphChildLoop } from "../src/std";
import * as sdk from "../src/sdk";

describe("recursive Ralph-like loop behavior", () => {
  test("parent loops spawn child ProgramRuns, inherit budgets, and reduce child observations", async () => {
    const log = new InMemoryPamExecutionLog();
    const parent = await runRalphLikeLoop({
      log,
      programRunId: "parent-loop",
      task: { title: "Parent" },
      initialState: { childStatus: "none", childSummaries: [] as string[] },
      maxIterations: 1,
      budget: { loopIterations: 10 },
      step: async ({ programRunId, state }) => {
        const child = await spawnRecursiveRalphChildLoop({ log, parentProgramRunId: programRunId }, {
          childProgramRunId: "child-loop",
          task: { title: "Child", checklist: [{ id: "c1", text: "do child work" }] },
          initialState: { count: 0 },
          maxIterations: 2,
          inheritedBudget: { loopIterations: 4 },
          step: ({ iteration, state }) => ({ state: { count: state.count + 1 }, summary: `child iteration ${iteration}`, refs: [`artifact:child-${iteration}`], completed: iteration === 1 })
        });
        return { state: { childStatus: child.child.status, childSummaries: child.reduction.summaries }, summary: "parent reduced child", refs: [`observation:${child.parentObservationId}`], completed: true };
      }
    });

    expect(parent.status).toBe("succeeded");
    expect(parent.state.childStatus).toBe("succeeded");
    expect(parent.state.childSummaries).toEqual(["child iteration 0", "child iteration 1"]);

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get("child-loop")?.parentProgramRunId).toBe("parent-loop");
    expect(index.budgetLedgersById.get("budget:child-loop")?.parentLedgerId).toBe("budget:parent-loop");
    expect(index.budgetBySubtree.get("programRun:parent-loop")?.used.loopIterations).toBe(3);
    expect(index.observationsById.get("parent-loop:child:child-loop:reduction")?.refs).toContain("programRun:child-loop");
    expect(index.observationsById.get("parent-loop:child:child-loop:reduction")?.refs).toContain("artifact:child-1");
  });

  test("recursive loop subtree cancellation reaches child ProgramRuns and NodeRuns", async () => {
    const log = new InMemoryPamExecutionLog();
    const control = new DurableRuntimeControlService(log);
    await runRalphLikeLoop({
      log,
      programRunId: "parent-cancel",
      task: { title: "Parent cancel" },
      initialState: {},
      maxIterations: 1,
      step: async ({ programRunId, state }) => {
        await spawnRecursiveRalphChildLoop({ log, parentProgramRunId: programRunId }, {
          childProgramRunId: "child-cancel",
          task: { title: "Child cancel" },
          initialState: { count: 0 },
          maxIterations: 2,
          step: async ({ programRunId: childProgramRunId, state }) => {
            await control.pauseProgramRun(childProgramRunId, { reason: "waiting for parent" });
            return { state: { count: state.count + 1 }, summary: "child paused" };
          }
        });
        await cancelRecursiveLoopSubtree(log, programRunId, "operator subtree cancel");
        return { state, completed: true };
      }
    });

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.programRunsById.get("parent-cancel")?.status).toBe("cancelled");
    expect(index.programRunsById.get("child-cancel")?.status).toBe("cancelled");
  });

  test("derives attention candidates for failed or stalled child loops", async () => {
    const log = new InMemoryPamExecutionLog();
    await runRalphLikeLoop({
      log,
      programRunId: "parent-attn",
      task: { title: "Parent attention" },
      initialState: {},
      maxIterations: 1,
      step: async ({ programRunId, state }) => {
        await spawnRecursiveRalphChildLoop({ log, parentProgramRunId: programRunId }, {
          childProgramRunId: "child-failed",
          task: { title: "Child failed" },
          initialState: {},
          maxIterations: 1,
          step: () => { throw new Error("child boom"); }
        });
        return { state, completed: true };
      }
    });

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const candidates = deriveRecursiveLoopAttentionCandidates(index, { now: "2026-01-01T00:00:00.000Z", staleRunningMs: 1 });
    expect(candidates.some(candidate => candidate.kind === "run-failed" && candidate.objectRefs.some(ref => ref.type === "programRun" && ref.id === "child-failed"))).toBe(true);
    expect(typeof sdk.spawnRecursiveRalphChildLoop).toBe("function");
  });
});
