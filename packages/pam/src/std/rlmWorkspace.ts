import { randomUUID } from "node:crypto";
import type { Json } from "../types";
import {
  DurableBudgetService,
  DurableObservationService,
  DurableRuntimeControlError,
  DurableRuntimeControlService,
  DurableSessionContextService,
  buildDurableExecutionIndex,
  defaultRlmChildSessionSelection,
  type BudgetLimits,
  type DurableExecutionIndex,
  type PamExecutionLog
} from "../kernel";

export type RlmWorkspaceStatus = "succeeded" | "exhausted" | "failed" | "paused" | "cancelled";
export type RlmWorkItemStatus = "pending" | "running" | "completed" | "failed" | "skipped";

export interface RlmWorkItem<TPayload = Json> {
  itemId: string;
  parentItemId?: string;
  depth: number;
  prompt: string;
  payload?: TPayload;
  contextHandleId?: string;
  status: RlmWorkItemStatus;
}

export interface RlmStepInput<TPayload = Json> {
  workspaceId: string;
  programRunId: string;
  item: RlmWorkItem<TPayload>;
  contextHandleId: string;
}

export interface RlmStepResult<TPayload = Json> {
  summary: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  confidence?: number;
  childItems?: Array<{ prompt: string; payload?: TPayload }>;
  metadata?: Json;
}

export interface RunRlmWorkspaceOptions<TPayload = Json> {
  log: PamExecutionLog;
  workspaceId?: string;
  programRunId?: string;
  task: string;
  rootPayload?: TPayload;
  agentId?: string;
  maxDepth: number;
  maxCalls: number;
  maxFanout: number;
  budget?: BudgetLimits;
  step(input: RlmStepInput<TPayload>): Promise<RlmStepResult<TPayload>> | RlmStepResult<TPayload>;
}

export interface RlmWorkspaceRunResult<TPayload = Json> {
  workspaceId: string;
  programRunId: string;
  status: RlmWorkspaceStatus;
  processed: number;
  frontier: RlmWorkItem<TPayload>[];
  observations: string[];
  error?: string;
}

export interface RlmWorkspaceProjection<TPayload = Json> {
  workspaceId: string;
  programRunId: string;
  status?: string;
  frontier: RlmWorkItem<TPayload>[];
  completed: RlmWorkItem<TPayload>[];
  failed: RlmWorkItem<TPayload>[];
  observations: string[];
}

function json(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)) as Json; }
function itemNodeRunId(programRunId: string, itemId: string): string { return `${programRunId}:rlm:item:${itemId}`; }
function itemContextHandleId(programRunId: string, itemId: string): string { return `${programRunId}:rlm:context:${itemId}`; }
function childItemId(parentId: string, index: number): string { return `${parentId}.${index + 1}`; }
function cloneItem<TPayload>(item: RlmWorkItem<TPayload>, status = item.status): RlmWorkItem<TPayload> { return { ...item, status, payload: json(item.payload) as TPayload | undefined }; }
function itemPhaseRank(status: RlmWorkItemStatus): number { return status === "failed" ? 5 : status === "completed" ? 4 : status === "skipped" ? 3 : status === "running" ? 2 : 1; }

function rlmMetadata<TPayload>(workspaceId: string, item: RlmWorkItem<TPayload>, phase: "frontier" | "completed" | "failed" | "skipped", extra: Record<string, unknown> = {}): Json {
  return json({ rlmWorkspace: { workspaceId, phase, item: cloneItem(item), ...extra } });
}

export function projectRlmWorkspace<TPayload = Json>(index: DurableExecutionIndex, workspaceId: string, programRunId = workspaceId): RlmWorkspaceProjection<TPayload> {
  const latestByItem = new Map<string, RlmWorkItem<TPayload>>();
  const observations: string[] = [];
  for (const observation of index.observationsById.values()) {
    const metadata = observation.metadata && typeof observation.metadata === "object" ? observation.metadata as Record<string, any> : undefined;
    const rlm = metadata?.rlmWorkspace;
    if (!rlm || rlm.workspaceId !== workspaceId || !rlm.item?.itemId) continue;
    observations.push(observation.observationId);
    const next = rlm.item as RlmWorkItem<TPayload>;
    const existing = latestByItem.get(String(next.itemId));
    if (!existing || itemPhaseRank(next.status) >= itemPhaseRank(existing.status)) latestByItem.set(String(next.itemId), next);
  }
  const items = [...latestByItem.values()].sort((a, b) => a.depth - b.depth || a.itemId.localeCompare(b.itemId));
  return {
    workspaceId,
    programRunId,
    status: index.programRunsById.get(programRunId)?.status,
    frontier: items.filter(item => item.status === "pending" || item.status === "running"),
    completed: items.filter(item => item.status === "completed"),
    failed: items.filter(item => item.status === "failed"),
    observations
  };
}

export async function runRlmWorkspace<TPayload = Json>(options: RunRlmWorkspaceOptions<TPayload>): Promise<RlmWorkspaceRunResult<TPayload>> {
  const workspaceId = options.workspaceId ?? `rlm-${randomUUID()}`;
  const programRunId = options.programRunId ?? workspaceId;
  const maxDepth = Math.max(0, options.maxDepth);
  const maxCalls = Math.max(0, options.maxCalls);
  const maxFanout = Math.max(0, options.maxFanout);
  const budgetLedgerId = `budget:${programRunId}`;
  const budgets = new DurableBudgetService(options.log);
  const observations = new DurableObservationService(options.log);
  const control = new DurableRuntimeControlService(options.log);
  const sessionContext = new DurableSessionContextService(options.log, budgets);
  const observationIds: string[] = [];
  const queue: RlmWorkItem<TPayload>[] = [{ itemId: "root", depth: 0, prompt: options.task, payload: options.rootPayload, status: "pending" }];
  let processed = 0;

  await options.log.append("pam.program_run.started", { programRunId, programId: "std.rlm.workspace", input: { workspaceId, task: options.task, maxDepth, maxCalls, maxFanout } }, { eventId: `${programRunId}:program_run.started`, causality: { programRunId } });
  await budgets.allocate(programRunId, { rlmCalls: maxCalls, rlmDepth: maxDepth, rlmFanout: maxFanout * Math.max(1, maxCalls), ...(options.budget ?? {}) }, { ledgerId: budgetLedgerId, scopeRef: `programRun:${programRunId}` });

  while (queue.length && processed < maxCalls) {
    try {
      await control.assertRunnable(programRunId);
    } catch (error) {
      if (error instanceof DurableRuntimeControlError) return { workspaceId, programRunId, status: error.kind, processed, frontier: queue.map(item => cloneItem(item)), observations: observationIds, error: error.message };
      throw error;
    }
    const item = queue.shift()!;
    if (item.depth > maxDepth) {
      const skipped = cloneItem(item, "skipped");
      const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:skipped`, summary: `Skipped ${item.itemId}; depth ${item.depth} exceeds maxDepth ${maxDepth}.`, metadata: rlmMetadata(workspaceId, skipped, "skipped") });
      observationIds.push(observation.observationId);
      continue;
    }

    const running = cloneItem(item, "running");
    const nodeRunId = itemNodeRunId(programRunId, item.itemId);
    const contextHandleId = item.contextHandleId ?? itemContextHandleId(programRunId, item.itemId);
    running.contextHandleId = contextHandleId;
    await budgets.consume(programRunId, { rlmCalls: 1, rlmDepth: item.depth }, { ledgerId: budgetLedgerId, nodeRunId, primitive: "rlm.step" });
    await options.log.append("pam.flow.node_started", { programRunId, nodeRunId, nodeId: `rlm:${item.itemId}`, nodeType: "std.rlm.step", input: { workspaceId, item: running } }, { causality: { programRunId, nodeRunId } });
    await sessionContext.createContextHandle(programRunId, { handleId: contextHandleId, nodeRunId, kind: "rlm-work-item", sourceRef: `rlm:${workspaceId}:${item.itemId}`, metadata: { workspaceId, itemId: item.itemId } as Json });
    await sessionContext.peekContext(programRunId, contextHandleId, { nodeRunId, bytesRead: JSON.stringify(item.payload ?? item.prompt).length, as: "rlm-step-input", budgetLedgerId });
    await sessionContext.selectAgentSession(programRunId, { ...defaultRlmChildSessionSelection(options.agentId), bindingId: `${programRunId}:rlm:${item.itemId}:session`, nodeRunId });
    const frontierObservation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:frontier`, nodeRunId, summary: `RLM work item ${item.itemId} started.`, refs: [`contextHandle:${contextHandleId}`], metadata: rlmMetadata(workspaceId, running, "frontier") });
    observationIds.push(frontierObservation.observationId);

    try {
      const result = await options.step({ workspaceId, programRunId, item: running, contextHandleId });
      const children = (result.childItems ?? []).slice(0, maxFanout);
      await budgets.consume(programRunId, { rlmFanout: children.length }, { ledgerId: budgetLedgerId, nodeRunId, primitive: "rlm.fanout" });
      for (let i = 0; i < children.length; i++) {
        const child: RlmWorkItem<TPayload> = { itemId: childItemId(item.itemId, i), parentItemId: item.itemId, depth: item.depth + 1, prompt: children[i].prompt, payload: children[i].payload, status: "pending" };
        queue.push(child);
        const childObservation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${child.itemId}:frontier`, nodeRunId, summary: `RLM work item ${child.itemId} added to frontier.`, metadata: rlmMetadata(workspaceId, child, "frontier") });
        observationIds.push(childObservation.observationId);
      }
      const completed = cloneItem(running, "completed");
      const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:completed`, nodeRunId, summary: result.summary, refs: [`contextHandle:${contextHandleId}`, ...(result.refs ?? [])], artifactRefs: result.artifactRefs, contextRefs: result.contextRefs, rawOutputRefs: result.rawOutputRefs, confidence: result.confidence, metadata: rlmMetadata(workspaceId, completed, "completed", { childCount: children.length, stepMetadata: result.metadata }) });
      observationIds.push(observation.observationId);
      await options.log.append("pam.flow.node_completed", { programRunId, nodeRunId, nodeId: `rlm:${item.itemId}`, nodeType: "std.rlm.step", output: { summary: result.summary, childCount: children.length } }, { causality: { programRunId, nodeRunId } });
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failed = cloneItem(running, "failed");
      const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:failed`, nodeRunId, status: "failed", summary: message, metadata: rlmMetadata(workspaceId, failed, "failed") });
      observationIds.push(observation.observationId);
      await options.log.append("pam.flow.node_failed", { programRunId, nodeRunId, nodeId: `rlm:${item.itemId}`, nodeType: "std.rlm.step", error: message }, { causality: { programRunId, nodeRunId } });
      await options.log.append("pam.program_run.failed", { programRunId, error: message }, { eventId: `${programRunId}:program_run.failed`, causality: { programRunId } });
      return { workspaceId, programRunId, status: "failed", processed, frontier: queue, observations: observationIds, error: message };
    }
  }

  const status: RlmWorkspaceStatus = queue.length ? "exhausted" : "succeeded";
  await options.log.append("pam.program_run.completed", { programRunId, output: { status, processed, remainingFrontier: queue.map(item => cloneItem(item)) } }, { eventId: `${programRunId}:program_run.completed`, causality: { programRunId } });
  return { workspaceId, programRunId, status, processed, frontier: queue.map(item => cloneItem(item)), observations: observationIds };
}
