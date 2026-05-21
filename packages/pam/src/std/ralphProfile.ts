import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFlow, type FlowRuntime } from "../flow";
import { MeshStore } from "../store";
import type { Json } from "../types";
import { pamLoop } from "./pamLoop";
import type {
  RalphLikeIterationResult,
  RalphLikeLoopRunResult,
  RalphLikeLoopStatus,
  RalphLikeTaskSpec,
  RunRalphLikeLoopOptions
} from "./autonomousLoop";

export interface RunRalphLikePamLoopOptions<TState> extends RunRalphLikeLoopOptions<TState> {
  /**
   * Existing program-bound flow to host the profile. Standard/trusted programs should pass ctx.flow.
   * When omitted, a new flow is created from the durable log and identifiers in the options.
   */
  flow?: FlowRuntime;
}

interface RalphProfileState<TState> {
  state: TState;
  checklist?: RalphLikeTaskSpec["checklist"];
}

interface RalphProfileWorkItem {
  kind: "iteration";
}

function json(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)) as Json; }
function taskMetadata(task: RalphLikeTaskSpec, extra: Record<string, unknown> = {}): Json { return json({ taskTitle: task.title, taskArtifactRef: task.artifactRef, checklist: task.checklist, ...extra }); }
function ralphStatus(status: string): RalphLikeLoopStatus { return status === "succeeded" || status === "exhausted" || status === "failed" || status === "paused" || status === "cancelled" ? status : "failed"; }
function programInput(task: RalphLikeTaskSpec, checklist: RalphLikeTaskSpec["checklist"]): Json { return json({ task: task.title, taskArtifactRef: task.artifactRef, checklist }); }
async function fallbackStoreForLog(log: RunRalphLikeLoopOptions<unknown>["log"]): Promise<MeshStore> {
  const existing = (log as unknown as { store?: MeshStore }).store;
  if (existing instanceof MeshStore) return existing;
  return new MeshStore(await mkdtemp(join(tmpdir(), "pam-ralph-profile-")));
}

export async function runRalphLikePamLoop<TState>(options: RunRalphLikePamLoopOptions<TState>): Promise<RalphLikeLoopRunResult<TState>> {
  const programRunId = options.programRunId ?? `ralph-loop-${randomUUID()}`;
  const programId = options.programId ?? "std.ralph.loop";
  const maxIterations = Math.max(0, options.maxIterations);
  const reflectEvery = Math.max(0, options.reflectEvery ?? 0);
  const iterationCheckpointIds: string[] = [];
  const iterationObservationIds: string[] = [];
  const reflectionObservationIds: string[] = [];
  let latestChecklist = options.task.checklist;
  const flow = options.flow ?? createFlow({
    store: await fallbackStoreForLog(options.log),
    flowId: programRunId,
    executionLog: options.log,
    programId,
    programInput: programInput(options.task, latestChecklist),
    parentProgramRunId: options.parentProgramRunId,
    budget: options.budget,
    budgetLedgerId: options.budgetLedgerId,
    parentBudgetLedgerId: options.parentBudgetLedgerId
  });

  const loop = await pamLoop<
    { task: RalphLikeTaskSpec; initialState: TState },
    RalphProfileState<TState>,
    RalphProfileWorkItem,
    { iteration: number },
    RalphLikeIterationResult<TState>,
    RalphProfileState<TState>
  >({
    flow,
    input: { task: options.task, initialState: options.initialState },
    maxIterations,
    label: "Ralph profile",
    checkpoint: "none",
    observation: "none",
    snapshot: "summary",
    initialState: ({ input }) => ({ state: input.initialState, checklist: input.task.checklist }),
    next: ({ iteration }) => ({ kind: "item", item: { kind: "iteration" }, itemId: `iteration:${iteration}`, summary: `Ralph iteration ${iteration}` }),
    map: ({ iteration }) => ({ iteration }),
    run: async ({ iteration, state }) => {
      const output = await options.step({ programRunId, iteration, state: state.state, task: { ...options.task, checklist: state.checklist } });
      return {
        status: "succeeded",
        output,
        refs: output.refs,
        artifactRefs: output.artifactRefs,
        contextRefs: output.contextRefs,
        rawOutputRefs: output.rawOutputRefs
      };
    },
    reduce: async ({ flow, iteration, nodeRunId, state, result }) => {
      if (result.status !== "succeeded" || !result.output) {
        return { state, status: result.status, done: true, summary: result.error?.message };
      }
      const step = result.output;
      const checklist = step.checklist ?? state.checklist;
      const nextState: RalphProfileState<TState> = { state: step.state, checklist };
      latestChecklist = checklist;

      if (step.summary || step.refs?.length || step.artifactRefs?.length || step.contextRefs?.length || step.rawOutputRefs?.length) {
        const observation = await flow.observe({
          observationId: `${programRunId}:iteration:${iteration}:observation`,
          nodeRunId,
          summary: step.summary,
          refs: step.refs,
          artifactRefs: step.artifactRefs,
          contextRefs: step.contextRefs,
          rawOutputRefs: step.rawOutputRefs,
          metadata: step.metadata
        });
        iterationObservationIds.push(observation.observationId);
      }

      const checkpointId = await flow.checkpoint(
        `iteration ${iteration}`,
        taskMetadata({ ...options.task, checklist }, { iteration, state: step.state }),
        { nodeRunId, checkpointId: `${programRunId}:iteration:${iteration}:checkpoint` }
      );
      iterationCheckpointIds.push(checkpointId);

      if (reflectEvery > 0 && (iteration + 1) % reflectEvery === 0) {
        const reflection = await options.reflect?.({ programRunId, iteration, state: step.state, task: { ...options.task, checklist } });
        if (reflection?.summary) {
          const observation = await flow.observe({
            observationId: `${programRunId}:reflection:${iteration}:observation`,
            nodeRunId,
            summary: reflection.summary,
            refs: reflection.refs,
            metadata: reflection.metadata ?? taskMetadata({ ...options.task, checklist }, { iteration, reflection: true })
          });
          reflectionObservationIds.push(observation.observationId);
        }
        await flow.checkpoint(
          `reflection ${iteration}`,
          taskMetadata({ ...options.task, checklist }, { iteration, reflection: true }),
          { nodeRunId, checkpointId: `${programRunId}:reflection:${iteration}:checkpoint` }
        );
      }

      const completed = Boolean(step.completed || await options.shouldComplete?.(step.state, { iteration, task: { ...options.task, checklist } }));
      return {
        state: nextState,
        done: completed,
        summary: step.summary,
        refs: step.refs,
        artifactRefs: step.artifactRefs,
        contextRefs: step.contextRefs,
        rawOutputRefs: step.rawOutputRefs,
        metadata: step.metadata
      };
    },
    finalize: ({ state }) => state
  });

  return {
    programRunId,
    status: ralphStatus(loop.status),
    iterations: loop.iterations,
    state: loop.state.state,
    checkpointIds: iterationCheckpointIds,
    observationIds: [...iterationObservationIds, ...reflectionObservationIds],
    error: loop.error
  };
}
