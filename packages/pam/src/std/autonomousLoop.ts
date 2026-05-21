import { randomUUID } from "node:crypto";
import type { Json } from "../types";
import {
  DurableBudgetService,
  DurableObservationService,
  DurableRuntimeControlService,
  type BudgetLimits,
  type PamExecutionLog
} from "../kernel";
import { runRalphLikePamLoop } from "./ralphProfile";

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

/**
 * @deprecated Prefer `pamLoop(...)` for generic loops or `runRalphLikePamLoop(...)` for the Ralph compatibility profile.
 * This wrapper now delegates to the Ralph profile implemented over `flow.loop(...)`.
 */
export async function runRalphLikeLoop<TState>(options: RunRalphLikeLoopOptions<TState>): Promise<RalphLikeLoopRunResult<TState>> {
  return runRalphLikePamLoop(options);
}
