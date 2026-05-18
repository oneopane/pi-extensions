import { randomUUID } from "node:crypto";
import type { Json } from "../types";
import {
  DurableBudgetService,
  DurableObservationService,
  DurableRuntimeControlService,
  type BudgetLimits,
  type PamExecutionLog
} from "../kernel";

export type RalphLikeLoopStatus = "succeeded" | "exhausted" | "failed" | "paused" | "cancelled";

export interface RalphLikeTaskSpec {
  title: string;
  artifactRef?: string;
  checklist?: Array<{ id: string; text: string; done?: boolean }>;
}

export interface RalphLikeIterationInput<TState> {
  programRunId: string;
  iteration: number;
  state: TState;
  task: RalphLikeTaskSpec;
}

export interface RalphLikeIterationResult<TState> {
  state: TState;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  checklist?: RalphLikeTaskSpec["checklist"];
  completed?: boolean;
  metadata?: Json;
}

export interface RalphLikeReflectionResult {
  summary: string;
  refs?: string[];
  metadata?: Json;
}

export interface RunRalphLikeLoopOptions<TState> {
  log: PamExecutionLog;
  programRunId?: string;
  parentProgramRunId?: string;
  programId?: string;
  task: RalphLikeTaskSpec;
  initialState: TState;
  maxIterations: number;
  reflectEvery?: number;
  budget?: BudgetLimits;
  budgetLedgerId?: string;
  parentBudgetLedgerId?: string;
  step(input: RalphLikeIterationInput<TState>): Promise<RalphLikeIterationResult<TState>> | RalphLikeIterationResult<TState>;
  shouldComplete?(state: TState, input: { iteration: number; task: RalphLikeTaskSpec }): Promise<boolean> | boolean;
  reflect?(input: { programRunId: string; iteration: number; state: TState; task: RalphLikeTaskSpec }): Promise<RalphLikeReflectionResult | undefined> | RalphLikeReflectionResult | undefined;
}

export interface RalphLikeLoopRunResult<TState> {
  programRunId: string;
  status: RalphLikeLoopStatus;
  iterations: number;
  state: TState;
  checkpointIds: string[];
  observationIds: string[];
  error?: string;
}

export interface RalphLikeLoopController {
  programRunId: string;
  status(): Promise<{ paused: boolean; cancelled: boolean; runningNodeRunIds: string[] }>;
  pause(reason?: string): Promise<void>;
  resume(reason?: string): Promise<void>;
  cancel(reason?: string): Promise<void>;
}

function json(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)) as Json; }
function taskMetadata(task: RalphLikeTaskSpec, extra: Record<string, unknown> = {}): Json { return json({ taskTitle: task.title, taskArtifactRef: task.artifactRef, checklist: task.checklist, ...extra }); }
function nodeRunId(programRunId: string, kind: string, iteration: number): string { return `${programRunId}:${kind}:${iteration}`; }

export function createRalphLikeLoopController(log: PamExecutionLog, programRunId: string): RalphLikeLoopController {
  const control = new DurableRuntimeControlService(log);
  return {
    programRunId,
    async status() {
      const state = await control.readState(programRunId);
      return { paused: state.paused, cancelled: state.cancelled, runningNodeRunIds: state.runningNodeRunIds };
    },
    pause: reason => control.pauseProgramRun(programRunId, { reason }),
    resume: reason => control.resumeProgramRun(programRunId, { reason }),
    cancel: reason => control.cancelProgramRun(programRunId, { reason })
  };
}

async function boundaryStatus<TState>(control: DurableRuntimeControlService, programRunId: string, state: TState, checkpointIds: string[], observationIds: string[], iterations: number): Promise<RalphLikeLoopRunResult<TState> | undefined> {
  const controlState = await control.readState(programRunId);
  if (controlState.cancelled) return { programRunId, status: "cancelled", iterations, state, checkpointIds, observationIds };
  if (controlState.paused) return { programRunId, status: "paused", iterations, state, checkpointIds, observationIds };
  return undefined;
}

export async function runRalphLikeLoop<TState>(options: RunRalphLikeLoopOptions<TState>): Promise<RalphLikeLoopRunResult<TState>> {
  const programRunId = options.programRunId ?? `ralph-loop-${randomUUID()}`;
  const programId = options.programId ?? "std.ralph.loop";
  const maxIterations = Math.max(0, options.maxIterations);
  const reflectEvery = Math.max(0, options.reflectEvery ?? 0);
  const control = new DurableRuntimeControlService(options.log);
  const budgets = new DurableBudgetService(options.log);
  const observations = new DurableObservationService(options.log);
  const checkpointIds: string[] = [];
  const observationIds: string[] = [];
  let state = options.initialState;
  let checklist = options.task.checklist;

  const budgetLedgerId = options.budgetLedgerId ?? `budget:${programRunId}`;
  await options.log.append("pam.program_run.started", { programRunId, parentProgramRunId: options.parentProgramRunId, programId, input: { task: options.task.title, taskArtifactRef: options.task.artifactRef, checklist } }, { eventId: `${programRunId}:program_run.started`, causality: { programRunId, parentProgramRunId: options.parentProgramRunId } });
  if (options.budget) await budgets.allocate(programRunId, options.budget, { ledgerId: budgetLedgerId, parentLedgerId: options.parentBudgetLedgerId, scopeRef: `programRun:${programRunId}` });

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const boundary = await boundaryStatus(control, programRunId, state, checkpointIds, observationIds, iteration);
    if (boundary) return boundary;

    const iterationNodeRunId = nodeRunId(programRunId, "iteration", iteration);
    await budgets.consume(programRunId, { loopIterations: 1 }, { ledgerId: budgetLedgerId, nodeRunId: iterationNodeRunId, primitive: "loop.iteration" });
    await options.log.append("pam.loop.iteration_started", { programRunId, nodeRunId: iterationNodeRunId, iteration, task: options.task.title }, { causality: { programRunId, nodeRunId: iterationNodeRunId } });
    await options.log.append("pam.flow.node_started", { programRunId, nodeRunId: iterationNodeRunId, nodeId: `iteration:${iteration}`, nodeType: "std.ralph.iteration", input: { iteration, task: options.task.title } }, { causality: { programRunId, nodeRunId: iterationNodeRunId } });

    try {
      const result = await options.step({ programRunId, iteration, state, task: { ...options.task, checklist } });
      state = result.state;
      checklist = result.checklist ?? checklist;
      if (result.summary || result.refs?.length || result.artifactRefs?.length || result.contextRefs?.length || result.rawOutputRefs?.length) {
        const observation = await observations.record(programRunId, { observationId: `${programRunId}:iteration:${iteration}:observation`, nodeRunId: iterationNodeRunId, summary: result.summary, refs: result.refs, artifactRefs: result.artifactRefs, contextRefs: result.contextRefs, rawOutputRefs: result.rawOutputRefs, metadata: result.metadata });
        observationIds.push(observation.observationId);
      }
      const checkpoint = await control.checkpoint(programRunId, { checkpointId: `${programRunId}:iteration:${iteration}:checkpoint`, nodeRunId: iterationNodeRunId, label: `iteration ${iteration}`, metadata: taskMetadata({ ...options.task, checklist }, { iteration, state }) });
      checkpointIds.push(checkpoint.checkpointId);
      await options.log.append("pam.flow.node_completed", { programRunId, nodeRunId: iterationNodeRunId, nodeId: `iteration:${iteration}`, nodeType: "std.ralph.iteration", output: { iteration, completed: Boolean(result.completed) } }, { causality: { programRunId, nodeRunId: iterationNodeRunId } });
      await options.log.append("pam.loop.iteration_completed", { programRunId, nodeRunId: iterationNodeRunId, iteration, completed: Boolean(result.completed) }, { causality: { programRunId, nodeRunId: iterationNodeRunId } });

      if (reflectEvery > 0 && (iteration + 1) % reflectEvery === 0) {
        const reflectionNodeRunId = nodeRunId(programRunId, "reflection", iteration);
        await options.log.append("pam.flow.node_started", { programRunId, nodeRunId: reflectionNodeRunId, nodeId: `reflection:${iteration}`, nodeType: "std.ralph.reflection", input: { iteration } }, { causality: { programRunId, nodeRunId: reflectionNodeRunId } });
        const reflection = await options.reflect?.({ programRunId, iteration, state, task: { ...options.task, checklist } });
        if (reflection?.summary) {
          const observation = await observations.record(programRunId, { observationId: `${programRunId}:reflection:${iteration}:observation`, nodeRunId: reflectionNodeRunId, summary: reflection.summary, refs: reflection.refs, metadata: reflection.metadata });
          observationIds.push(observation.observationId);
        }
        await control.checkpoint(programRunId, { checkpointId: `${programRunId}:reflection:${iteration}:checkpoint`, nodeRunId: reflectionNodeRunId, label: `reflection ${iteration}`, metadata: taskMetadata({ ...options.task, checklist }, { iteration, reflection: true }) });
        await options.log.append("pam.flow.node_completed", { programRunId, nodeRunId: reflectionNodeRunId, nodeId: `reflection:${iteration}`, nodeType: "std.ralph.reflection", output: { iteration } }, { causality: { programRunId, nodeRunId: reflectionNodeRunId } });
      }

      if (result.completed || await options.shouldComplete?.(state, { iteration, task: { ...options.task, checklist } })) {
        await options.log.append("pam.program_run.completed", { programRunId, output: { status: "succeeded", iterations: iteration + 1, state: json(state), checklist } }, { eventId: `${programRunId}:program_run.completed`, causality: { programRunId } });
        return { programRunId, status: "succeeded", iterations: iteration + 1, state, checkpointIds, observationIds };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await options.log.append("pam.flow.node_failed", { programRunId, nodeRunId: iterationNodeRunId, nodeId: `iteration:${iteration}`, nodeType: "std.ralph.iteration", error: message }, { causality: { programRunId, nodeRunId: iterationNodeRunId } });
      await options.log.append("pam.program_run.failed", { programRunId, error: message }, { eventId: `${programRunId}:program_run.failed`, causality: { programRunId } });
      return { programRunId, status: "failed", iterations: iteration + 1, state, checkpointIds, observationIds, error: message };
    }
  }

  await options.log.append("pam.program_run.completed", { programRunId, output: { status: "exhausted", iterations: maxIterations, state: json(state), checklist } }, { eventId: `${programRunId}:program_run.completed`, causality: { programRunId } });
  return { programRunId, status: "exhausted", iterations: maxIterations, state, checkpointIds, observationIds };
}
