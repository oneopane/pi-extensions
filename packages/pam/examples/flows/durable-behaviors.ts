import {
  buildDurableExecutionIndex,
  DurableObservationService,
  DurableRuntimeControlService,
  InMemoryPamExecutionLog,
  type DurableExecutionIndex,
  type PamExecutionLog,
} from "../../src/kernel";
import {
  runRalphLikeLoop,
  runRlmWorkspace,
  spawnRecursiveRalphChildLoop,
} from "../../src/sdk";

export interface DurableExampleResult {
  log: PamExecutionLog;
  index: DurableExecutionIndex;
  programRunIds: string[];
}

export async function durableKernelProgramExample(): Promise<DurableExampleResult> {
  const log = new InMemoryPamExecutionLog();
  const control = new DurableRuntimeControlService(log);
  const observations = new DurableObservationService(log);
  const programRunId = "example-kernel-program";
  const nodeRunId = "example-kernel-program:node:plan";

  await log.append("pam.program_run.started", { programRunId, programId: "examples.kernel.program", input: { task: "Demonstrate durable primitives" } }, { eventId: `${programRunId}:started`, causality: { programRunId } });
  await log.append("pam.flow.node_started", { programRunId, nodeRunId, nodeId: "plan", nodeType: "example.plan", input: { prompt: "Make a tiny plan" } }, { eventId: `${nodeRunId}:started`, causality: { programRunId, nodeRunId } });
  await observations.record(programRunId, { observationId: `${programRunId}:observation:plan`, nodeRunId, summary: "Plan recorded as a durable observation.", artifactRefs: ["artifact:example-plan"] });
  await control.checkpoint(programRunId, { checkpointId: `${programRunId}:checkpoint:plan`, nodeRunId, label: "plan complete", stateRef: "artifact:example-plan" });
  await log.append("pam.flow.node_completed", { programRunId, nodeRunId, nodeId: "plan", nodeType: "example.plan", output: { ok: true } }, { eventId: `${nodeRunId}:completed`, causality: { programRunId, nodeRunId } });
  await log.append("pam.program_run.completed", { programRunId, output: { status: "succeeded" } }, { eventId: `${programRunId}:completed`, causality: { programRunId } });

  return { log, index: buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), programRunIds: [programRunId] };
}

export async function ralphLikeLoopExample(): Promise<DurableExampleResult> {
  const log = new InMemoryPamExecutionLog();
  const result = await runRalphLikeLoop({
    log,
    programRunId: "example-ralph-loop",
    task: { title: "Write and verify a tiny changelog", artifactRef: "artifact:task" },
    initialState: { changelogLines: [] as string[] },
    maxIterations: 3,
    reflectEvery: 2,
    budget: { loopIterations: 5 },
    step: ({ iteration, state }) => ({
      state: { changelogLines: [...state.changelogLines, `iteration ${iteration}: noted durable progress`] },
      summary: `Recorded changelog line ${iteration}.`,
      artifactRefs: [`artifact:changelog-${iteration}`],
      completed: iteration >= 1,
    }),
    reflect: ({ iteration }) => ({ summary: `Reflection after iteration ${iteration}.` }),
  });
  return { log, index: buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), programRunIds: [result.programRunId] };
}

export async function recursiveRalphExample(): Promise<DurableExampleResult> {
  const log = new InMemoryPamExecutionLog();
  await runRalphLikeLoop({
    log,
    programRunId: "example-parent-loop",
    task: { title: "Parent coordinates child durable loop" },
    initialState: { childStatus: "pending" },
    maxIterations: 1,
    step: async ({ programRunId, state }) => {
      const child = await spawnRecursiveRalphChildLoop({ log, parentProgramRunId: programRunId }, {
        childProgramRunId: "example-child-loop",
        task: { title: "Child loop does scoped work" },
        initialState: { done: false },
        maxIterations: 1,
        step: () => ({ state: { done: true }, summary: "Child completed scoped work.", artifactRefs: ["artifact:child-result"], completed: true }),
      });
      return { state: { childStatus: child.child.status }, summary: "Parent reduced child loop.", refs: [`observation:${child.parentObservationId}`], completed: true };
    },
  });
  return { log, index: buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), programRunIds: ["example-parent-loop", "example-child-loop"] };
}

export async function rlmWorkspaceExample(): Promise<DurableExampleResult> {
  const log = new InMemoryPamExecutionLog();
  const result = await runRlmWorkspace({
    log,
    workspaceId: "example-rlm-workspace",
    programRunId: "example-rlm-program",
    task: "Decompose a docs update into small work items",
    maxDepth: 2,
    maxCalls: 3,
    maxFanout: 2,
    step: ({ item, contextHandleId }) => ({
      summary: `Processed ${item.itemId}.`,
      refs: [`contextHandle:${contextHandleId}`],
      artifactRefs: [`artifact:${item.itemId}:notes`],
      childItems: item.depth === 0 ? [{ prompt: "Update README" }, { prompt: "Add examples" }] : [],
    }),
  });
  return { log, index: buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), programRunIds: [result.programRunId] };
}
