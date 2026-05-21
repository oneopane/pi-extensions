import { buildDurableExecutionIndex, type AgentSessionBindingProjection, type CheckpointProjection, type DurableExecutionIndex, type NodeRunProjection, type ObservationEnvelopeProjection, type ProgramRunProjection } from "../kernel";
import type { PamExecutionEvent } from "../kernel/events";
import type { ServiceContext } from "../services/context";
import { executionLogForContext } from "../services/context";
import type { Json } from "../types";

export type LoopSessionGrouping = "explicit" | "node-child" | "direct-node" | "timestamp-fallback" | "unmatched";
export type LoopSessionRole = "primary" | "secondary";

export interface LoopWatchSession {
  bindingId: string;
  agentId?: string;
  invocationId?: string;
  runId?: string;
  taskId?: string;
  sessionId?: string;
  sessionFile?: string;
  selectedAt: string;
  role: LoopSessionRole;
  grouping: LoopSessionGrouping;
  nodeRunId?: string;
  metadata?: Json;
}

export interface LoopWatchIteration {
  iteration: number;
  nodeId?: string;
  iterationNodeRunId?: string;
  status?: string;
  itemId?: string;
  itemSummary?: string;
  done?: boolean;
  summary?: string;
  error?: string;
  state?: unknown;
  startedAt?: string;
  completedAt?: string;
  checkpointIds: string[];
  observationIds: string[];
  sessions: LoopWatchSession[];
}

export interface LoopWatchModel {
  programRunId: string;
  programId?: string;
  status: string;
  startedAt?: string;
  updatedAt?: string;
  completedAt?: string;
  maxIterations?: number;
  currentIteration?: number;
  iterations: LoopWatchIteration[];
  checkpoints: CheckpointProjection[];
  observations: ObservationEnvelopeProjection[];
  sessions: AgentSessionBindingProjection[];
  unmatchedSessions: LoopWatchSession[];
  missingSessionReason?: string;
}

export interface LoopRunSummary {
  programRunId: string;
  ref: string;
  programId?: string;
  status: string;
  updatedAt?: string;
  completedAt?: string;
  currentIteration?: number;
  iterationCount: number;
  maxIterations?: number;
  summary?: string;
}

export interface ListPamLoopRunsOptions { limit?: number; includeCompleted?: boolean }

const ACTIVE_STATUSES = new Set(["queued", "running", "paused"]);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function asString(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
function asNumber(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
function stringList(values: unknown[]): string[] { return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))]; }
function refId(ref: string, prefix: string): string | undefined { return ref.startsWith(prefix) ? ref.slice(prefix.length) : undefined; }

function iterationEvents(index: DurableExecutionIndex, programRunId: string): PamExecutionEvent[] {
  return index.events.filter(event => event.eventType === "pam.loop.iteration_started" || event.eventType === "pam.loop.iteration_completed")
    .filter(event => asRecord(event.payload)?.programRunId === programRunId)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

function eventIteration(event: PamExecutionEvent): number | undefined { return asNumber(asRecord(event.payload)?.iteration); }

function loopKindFromCompleted(event: PamExecutionEvent): string | undefined {
  const payload = asRecord(event.payload);
  return asString(payload?.loopKind) ?? asString(asRecord(payload?.output)?.loopKind);
}

export function isPamLoopProgramRun(index: DurableExecutionIndex, run: ProgramRunProjection): boolean {
  return iterationEvents(index, run.programRunId).some(event => event.eventType === "pam.loop.iteration_completed" && loopKindFromCompleted(event) === "pamLoop");
}

function descendantsOf(index: DurableExecutionIndex, rootNodeRunId: string): Set<string> {
  const out = new Set<string>();
  const stack = [...(index.nodeRunsById.get(rootNodeRunId)?.childNodeRunIds ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    stack.push(...(index.nodeRunsById.get(id)?.childNodeRunIds ?? []));
  }
  return out;
}

function sessionMetadata(binding: AgentSessionBindingProjection): Record<string, unknown> { return asRecord(binding.metadata) ?? {}; }
function sessionFromBinding(binding: AgentSessionBindingProjection, grouping: LoopSessionGrouping, role: LoopSessionRole): LoopWatchSession {
  const metadata = sessionMetadata(binding);
  return {
    bindingId: binding.bindingId,
    agentId: binding.agentId,
    invocationId: asString(metadata.invocationId),
    runId: asString(metadata.runId),
    taskId: asString(metadata.taskId),
    sessionId: binding.sessionId,
    sessionFile: binding.sessionFile,
    selectedAt: binding.selectedAt,
    role,
    grouping,
    nodeRunId: binding.nodeRunId,
    metadata: binding.metadata
  };
}

function sortSessions<T extends { selectedAt: string; bindingId: string }>(sessions: T[]): T[] {
  return [...sessions].sort((a, b) => a.selectedAt.localeCompare(b.selectedAt) || a.bindingId.localeCompare(b.bindingId));
}

function assignRoles(sessions: Array<Omit<LoopWatchSession, "role"> | LoopWatchSession>): LoopWatchSession[] {
  return sortSessions(sessions as LoopWatchSession[]).map((session, index) => ({ ...session, role: index === 0 ? "primary" : "secondary" }));
}

export function buildLoopWatchModelFromIndex(index: DurableExecutionIndex, programRunId: string): LoopWatchModel {
  const run = index.programRunsById.get(programRunId);
  if (!run) throw new Error(`ProgramRun not found: ${programRunId}`);
  const events = iterationEvents(index, programRunId);
  const byIteration = new Map<number, LoopWatchIteration>();
  let maxIterations: number | undefined;

  for (const event of events) {
    const payload = asRecord(event.payload) ?? {};
    const iteration = eventIteration(event);
    if (iteration === undefined) continue;
    maxIterations = asNumber(payload.maxIterations) ?? maxIterations;
    const existing = byIteration.get(iteration) ?? { iteration, checkpointIds: [], observationIds: [], sessions: [] };
    existing.nodeId = asString(payload.nodeId) ?? existing.nodeId;
    existing.iterationNodeRunId = asString(payload.nodeRunId) ?? existing.iterationNodeRunId;
    if (event.eventType === "pam.loop.iteration_started") existing.startedAt = event.timestamp;
    if (event.eventType === "pam.loop.iteration_completed") {
      const output = asRecord(payload.output) ?? {};
      existing.completedAt = event.timestamp;
      existing.status = asString(payload.status) ?? asString(output.status) ?? existing.status;
      existing.itemId = asString(payload.itemId) ?? asString(output.itemId) ?? existing.itemId;
      existing.itemSummary = asString(payload.itemSummary) ?? asString(output.itemSummary) ?? existing.itemSummary;
      existing.done = typeof payload.done === "boolean" ? payload.done : typeof output.done === "boolean" ? output.done : existing.done;
      existing.summary = asString(payload.summary) ?? asString(output.summary) ?? existing.summary;
      existing.error = asString(payload.error) ?? asString(output.error) ?? existing.error;
      existing.state = Object.prototype.hasOwnProperty.call(output, "state") ? output.state : existing.state;
      existing.checkpointIds = stringList([...(existing.checkpointIds ?? []), ...(Array.isArray(output.checkpointIds) ? output.checkpointIds : []), ...(Array.isArray(payload.checkpointIds) ? payload.checkpointIds : [])]);
      existing.observationIds = stringList([...(existing.observationIds ?? []), ...(Array.isArray(output.observationIds) ? output.observationIds : []), ...(Array.isArray(payload.observationIds) ? payload.observationIds : [])]);
    }
    byIteration.set(iteration, existing);
  }

  const checkpoints = index.checkpointsByRun.get(programRunId) ?? [];
  const observations = [...index.observationsById.values()].filter(observation => observation.programRunId === programRunId);
  for (const iteration of byIteration.values()) {
    iteration.checkpointIds = stringList([...iteration.checkpointIds, ...checkpoints.filter(checkpoint => checkpoint.nodeRunId === iteration.iterationNodeRunId).map(checkpoint => checkpoint.checkpointId)]);
    iteration.observationIds = stringList([...iteration.observationIds, ...observations.filter(observation => observation.nodeRunId === iteration.iterationNodeRunId).map(observation => observation.observationId)]);
  }

  const iterations = [...byIteration.values()].sort((a, b) => a.iteration - b.iteration);
  const assigned = new Set<string>();
  const sessions = index.sessionBindingsByRun.get(programRunId) ?? [];

  for (const iteration of iterations) {
    const explicit = sessions.filter(binding => {
      const metadata = sessionMetadata(binding);
      return metadata.loopKind === "pamLoop" && metadata.iteration === iteration.iteration && metadata.iterationNodeRunId === iteration.iterationNodeRunId;
    });
    for (const binding of explicit) assigned.add(binding.bindingId);
    iteration.sessions.push(...explicit.map(binding => sessionFromBinding(binding, "explicit", "secondary")));
  }

  for (const iteration of iterations) {
    const iterationNodeRunId = iteration.iterationNodeRunId;
    if (!iterationNodeRunId) continue;
    const descendants = descendantsOf(index, iterationNodeRunId);
    const nodeMatches = sessions.filter(binding => !assigned.has(binding.bindingId) && binding.nodeRunId && descendants.has(binding.nodeRunId));
    for (const binding of nodeMatches) assigned.add(binding.bindingId);
    iteration.sessions.push(...nodeMatches.map(binding => sessionFromBinding(binding, "node-child", "secondary")));

    const direct = sessions.filter(binding => !assigned.has(binding.bindingId) && binding.nodeRunId === iterationNodeRunId);
    for (const binding of direct) assigned.add(binding.bindingId);
    iteration.sessions.push(...direct.map(binding => sessionFromBinding(binding, "direct-node", "secondary")));
  }

  for (let indexOfIteration = 0; indexOfIteration < iterations.length; indexOfIteration++) {
    const iteration = iterations[indexOfIteration];
    if (!iteration.startedAt) continue;
    const nextStarted = iterations[indexOfIteration + 1]?.startedAt;
    const end = nextStarted ?? iteration.completedAt;
    const fallback = sessions.filter(binding => !assigned.has(binding.bindingId) && binding.selectedAt >= iteration.startedAt! && (!end || binding.selectedAt <= end));
    for (const binding of fallback) assigned.add(binding.bindingId);
    iteration.sessions.push(...fallback.map(binding => sessionFromBinding(binding, "timestamp-fallback", "secondary")));
  }

  for (const iteration of iterations) iteration.sessions = assignRoles(iteration.sessions);
  const unmatchedSessions = assignRoles(sessions.filter(binding => !assigned.has(binding.bindingId)).map(binding => sessionFromBinding(binding, "unmatched", "secondary")));
  const currentIteration = iterations.length ? iterations[iterations.length - 1].iteration : undefined;
  return {
    programRunId,
    programId: run.programId,
    status: run.status,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    completedAt: run.completedAt,
    maxIterations,
    currentIteration,
    iterations,
    checkpoints,
    observations,
    sessions,
    unmatchedSessions,
    missingSessionReason: sessions.length ? undefined : "No agent sessions are bound to this loop ProgramRun yet."
  };
}

export async function buildLoopWatchModel(ctx: ServiceContext, programRunId: string): Promise<LoopWatchModel> {
  const events = await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." });
  return buildLoopWatchModelFromIndex(buildDurableExecutionIndex(events), programRunId);
}

function loopSummaryFromModel(model: LoopWatchModel): LoopRunSummary {
  const latest = model.iterations[model.iterations.length - 1];
  return {
    programRunId: model.programRunId,
    ref: `programRun:${model.programRunId}`,
    programId: model.programId,
    status: model.status,
    updatedAt: model.updatedAt,
    completedAt: model.completedAt,
    currentIteration: model.currentIteration,
    iterationCount: model.iterations.length,
    maxIterations: model.maxIterations,
    summary: latest?.summary ?? latest?.itemSummary
  };
}

export function listPamLoopRunsFromIndex(index: DurableExecutionIndex, options: ListPamLoopRunsOptions = {}): LoopRunSummary[] {
  const includeCompleted = options.includeCompleted ?? true;
  const summaries = [...index.programRunsById.values()]
    .filter(run => includeCompleted || ACTIVE_STATUSES.has(run.status))
    .filter(run => isPamLoopProgramRun(index, run))
    .map(run => loopSummaryFromModel(buildLoopWatchModelFromIndex(index, run.programRunId)));
  summaries.sort((a, b) => {
    const active = Number(ACTIVE_STATUSES.has(b.status)) - Number(ACTIVE_STATUSES.has(a.status));
    if (active) return active;
    return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.programRunId.localeCompare(b.programRunId);
  });
  return summaries.slice(0, options.limit ?? 20);
}

export async function listPamLoopRuns(ctx: ServiceContext, options: ListPamLoopRunsOptions = {}): Promise<LoopRunSummary[]> {
  const events = await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." });
  return listPamLoopRunsFromIndex(buildDurableExecutionIndex(events), options);
}

export function formatLoopCompletionDescription(summary: LoopRunSummary): string {
  const iteration = summary.currentIteration === undefined ? `${summary.iterationCount}` : `${summary.currentIteration + 1}`;
  const max = summary.maxIterations ? `/${summary.maxIterations}` : "";
  return `${summary.status} · ${iteration}${max}${summary.summary ? ` · ${summary.summary}` : ""}`;
}

export function formatLoopListRow(summary: LoopRunSummary): string {
  return `${summary.ref}\t${formatLoopCompletionDescription(summary)}`;
}
