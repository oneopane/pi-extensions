import { randomUUID } from "node:crypto";
import type { AttentionItem, Json, PamObjectRef } from "../types";
import {
  DurableObservationService,
  DurableRuntimeControlService,
  buildDurableExecutionIndex,
  type BudgetLimits,
  type DurableExecutionIndex,
  type PamExecutionLog
} from "../kernel";
import { runRalphLikeLoop, type RalphLikeLoopRunResult, type RalphLikeTaskSpec, type RunRalphLikeLoopOptions } from "./autonomousLoop";

export interface ChildObservationReduction {
  childProgramRunId: string;
  summaries: string[];
  refs: string[];
  observationIds: string[];
}

export interface SpawnRecursiveRalphChildOptions<TChildState> extends Omit<RunRalphLikeLoopOptions<TChildState>, "log" | "programRunId" | "parentProgramRunId" | "budgetLedgerId" | "parentBudgetLedgerId"> {
  childProgramRunId?: string;
  childName?: string;
  inheritedBudget?: BudgetLimits;
  parentBudgetLedgerId?: string;
}

export interface SpawnRecursiveRalphChildResult<TChildState> {
  child: RalphLikeLoopRunResult<TChildState>;
  reduction: ChildObservationReduction;
  parentObservationId: string;
}

export interface RecursiveLoopAttentionCandidate {
  itemId: string;
  severity: AttentionItem["severity"];
  kind: AttentionItem["kind"];
  title: string;
  summary: string;
  objectRefs: PamObjectRef[];
  dedupeKey: string;
}

function unique(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }
function attentionId(dedupeKey: string): string { return `attn-${dedupeKey.replace(/[^a-zA-Z0-9._:-]+/g, "-").slice(0, 160)}`; }

export async function reduceChildLoopObservations(log: PamExecutionLog, childProgramRunId: string): Promise<ChildObservationReduction> {
  const index = buildDurableExecutionIndex(await log.read({ branch: "all", eventTypePrefix: "pam." }));
  const run = index.programRunsById.get(childProgramRunId);
  const observations = (run?.observationIds ?? []).map(id => index.observationsById.get(id)).filter(Boolean);
  return {
    childProgramRunId,
    summaries: observations.map(obs => obs!.summary ?? obs!.modelVisibleSummary).filter((value): value is string => Boolean(value)),
    refs: unique(observations.flatMap(obs => obs!.refs)),
    observationIds: observations.map(obs => obs!.observationId)
  };
}

export async function spawnRecursiveRalphChildLoop<TChildState>(parent: { log: PamExecutionLog; parentProgramRunId: string; parentNodeRunId?: string }, options: SpawnRecursiveRalphChildOptions<TChildState>): Promise<SpawnRecursiveRalphChildResult<TChildState>> {
  const childProgramRunId = options.childProgramRunId ?? `${parent.parentProgramRunId}:child:${options.childName ?? randomUUID()}`;
  const child = await runRalphLikeLoop({
    ...options,
    log: parent.log,
    programRunId: childProgramRunId,
    parentProgramRunId: parent.parentProgramRunId,
    budget: options.inheritedBudget ?? options.budget,
    budgetLedgerId: `budget:${childProgramRunId}`,
    parentBudgetLedgerId: options.parentBudgetLedgerId ?? `budget:${parent.parentProgramRunId}`
  });
  const reduction = await reduceChildLoopObservations(parent.log, childProgramRunId);
  const parentObservationId = `${parent.parentProgramRunId}:child:${childProgramRunId}:reduction`;
  await new DurableObservationService(parent.log).record(parent.parentProgramRunId, {
    observationId: parentObservationId,
    nodeRunId: parent.parentNodeRunId,
    status: child.status === "succeeded" ? "ok" : child.status === "failed" ? "failed" : "partial",
    summary: `Child loop ${childProgramRunId} ${child.status} after ${child.iterations} iteration(s).${reduction.summaries.length ? ` ${reduction.summaries.join(" ")}` : ""}`,
    refs: unique([`programRun:${childProgramRunId}`, ...reduction.refs]),
    metadata: { childProgramRunId, childStatus: child.status, childObservationIds: reduction.observationIds } as Json
  });
  return { child, reduction, parentObservationId };
}

export async function cancelRecursiveLoopSubtree(log: PamExecutionLog, programRunId: string, reason = "recursive loop subtree cancelled") {
  return new DurableRuntimeControlService(log).cancelSubtree({ programRunId }, { reason });
}

export function deriveRecursiveLoopAttentionCandidates(index: DurableExecutionIndex, options: { now?: string; staleRunningMs?: number } = {}): RecursiveLoopAttentionCandidate[] {
  const nowMs = Date.parse(options.now ?? new Date().toISOString());
  const staleRunningMs = options.staleRunningMs ?? 60 * 60 * 1000;
  const candidates: RecursiveLoopAttentionCandidate[] = [];
  for (const run of index.programRunsById.values()) {
    if (!run.parentProgramRunId) continue;
    const refs: PamObjectRef[] = [{ type: "programRun", id: run.programRunId } as PamObjectRef, { type: "programRun", id: run.parentProgramRunId } as PamObjectRef];
    if (run.status === "failed") {
      const dedupeKey = `recursive-child-failed:${run.programRunId}`;
      candidates.push({ itemId: attentionId(dedupeKey), severity: "error", kind: "run-failed", title: `Child loop ${run.programRunId} failed`, summary: run.error ?? `Child loop ${run.programRunId} failed and needs inspection.`, objectRefs: refs, dedupeKey });
    } else if ((run.status === "running" || run.status === "paused") && Number.isFinite(nowMs) && nowMs - Date.parse(run.updatedAt) > staleRunningMs) {
      const dedupeKey = `recursive-child-stalled:${run.programRunId}`;
      candidates.push({ itemId: attentionId(dedupeKey), severity: "warn", kind: "stale-running", title: `Child loop ${run.programRunId} appears stalled`, summary: `Child loop ${run.programRunId} has been ${run.status} since ${run.updatedAt}.`, objectRefs: refs, dedupeKey });
    }
  }
  return candidates;
}

export function recursiveRalphTask(title: string, checklist: RalphLikeTaskSpec["checklist"] = []): RalphLikeTaskSpec {
  return { title, checklist };
}
