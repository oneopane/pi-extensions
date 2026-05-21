import { randomUUID } from "node:crypto";
import { createFlow } from "../flow";
import type { Json } from "../types";
import {
  DurableBudgetService,
  DurableObservationService,
  DurableSessionContextService,
  buildDurableExecutionIndex,
  defaultRlmChildSessionSelection,
  type BudgetLimits,
  type DurableExecutionIndex,
  type PamExecutionLog
} from "../kernel";
import { pamWorklist, pamWorklistMetadata, projectPamWorklist, type PamWorklistExpansion, type PamWorklistItem } from "./pamWorklist";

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

interface RlmPamItem<TPayload> { prompt: string; payload?: TPayload }
interface RlmAccumulator { processed: number }

function json(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)) as Json; }
function itemNodeRunId(programRunId: string, itemId: string): string { return `${programRunId}:rlm:item:${itemId}`; }
function itemContextHandleId(programRunId: string, itemId: string): string { return `${programRunId}:rlm:context:${itemId}`; }
function itemSessionBindingId(programRunId: string, itemId: string): string { return `${programRunId}:rlm:${itemId}:session`; }
function childItemId(parentId: string, index: number): string { return `${parentId}.${index + 1}`; }
function cloneItem<TPayload>(item: RlmWorkItem<TPayload>, status = item.status): RlmWorkItem<TPayload> { return { ...item, status, payload: json(item.payload) as TPayload | undefined }; }
function itemPhaseRank(status: RlmWorkItemStatus): number { return status === "failed" ? 5 : status === "completed" ? 4 : status === "skipped" ? 3 : status === "running" ? 2 : 1; }
function statusForRlm(status: string): RlmWorkItemStatus { return status === "running" || status === "completed" || status === "failed" || status === "skipped" ? status : "pending"; }
function runStatus(status: string): RlmWorkspaceStatus { return status === "succeeded" || status === "exhausted" || status === "paused" || status === "cancelled" ? status : "failed"; }

function toRlmWorkItem<TPayload>(item: PamWorklistItem<RlmPamItem<TPayload>>, status: RlmWorkItemStatus = statusForRlm(item.status)): RlmWorkItem<TPayload> {
  return { itemId: item.itemId, parentItemId: item.parentItemId, depth: item.depth, prompt: item.item.prompt, payload: item.item.payload, contextHandleId: item.contextHandleId, status };
}

function dualMetadata<TPayload>(workspaceId: string, item: RlmWorkItem<TPayload>, phase: "frontier" | "completed" | "failed" | "skipped", workItem?: PamWorklistItem<RlmPamItem<TPayload>>, extra: Record<string, unknown> = {}): Json {
  return json({
    rlmWorkspace: { workspaceId, phase, item: cloneItem(item), ...extra },
    ...(workItem ? { pamWorklist: pamWorklistMetadata(workItem, { strategy: "fifo", profile: "rlm", status: workItem.status, phase: phase === "frontier" ? (workItem.status === "running" ? "running" : "frontier") : phase }) } : {})
  });
}

export function projectRlmWorkspace<TPayload = Json>(index: DurableExecutionIndex, workspaceId: string, programRunId = workspaceId): RlmWorkspaceProjection<TPayload> {
  const latestByItem = new Map<string, RlmWorkItem<TPayload>>();
  const observations: string[] = [];
  const projected = projectPamWorklist<RlmPamItem<TPayload>>(index, workspaceId, programRunId);

  for (const item of Object.values(projected.itemsById)) {
    const rlmItem = toRlmWorkItem<TPayload>(item, statusForRlm(item.status));
    latestByItem.set(rlmItem.itemId, rlmItem);
  }

  for (const observation of index.observationsById.values()) {
    const metadata = observation.metadata && typeof observation.metadata === "object" ? observation.metadata as Record<string, any> : undefined;
    const rlm = metadata?.rlmWorkspace;
    const pam = metadata?.pamWorklist;
    if (pam?.worklistId === workspaceId && observation.programRunId === programRunId) observations.push(observation.observationId);
    if (!rlm || rlm.workspaceId !== workspaceId || !rlm.item?.itemId) continue;
    if (!observations.includes(observation.observationId)) observations.push(observation.observationId);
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
  const sessionContext = new DurableSessionContextService(options.log, budgets);
  const observationIds: string[] = [];
  const flow = createFlow({ flowId: programRunId, executionLog: options.log, programId: "std.rlm.workspace", programInput: { workspaceId, task: options.task, maxDepth, maxCalls, maxFanout } as Json, terminalMode: "external" });

  await budgets.allocate(programRunId, { rlmCalls: maxCalls, rlmDepth: maxDepth, rlmFanout: maxFanout * Math.max(1, maxCalls), ...(options.budget ?? {}) }, { ledgerId: budgetLedgerId, scopeRef: `programRun:${programRunId}` });

  const result = await pamWorklist<{ task: string; rootPayload?: TPayload }, RlmAccumulator, RlmPamItem<TPayload>, RlmPamItem<TPayload>, RlmStepResult<TPayload>, RlmAccumulator>({
    flow,
    log: options.log,
    input: { task: options.task, rootPayload: options.rootPayload },
    worklistId: workspaceId,
    label: "RLM workspace",
    profile: "rlm",
    maxItems: maxCalls,
    maxDepth,
    maxFanout,
    maxTurns: Math.max(1, Math.min(100, maxCalls + Math.max(1, maxCalls) * Math.max(1, maxFanout) + maxDepth + 2)),
    strategy: "fifo",
    failureMode: "fail-fast",
    depthLimitMode: "skip",
    initialAccumulator: () => ({ processed: 0 }),
    seed: ({ input }) => ({ itemId: "root", depth: 0, ordinal: 0, item: { prompt: input.task, payload: input.rootPayload }, summary: input.task }),
    id: { rootItemId: "root", childItemId: ({ parent, index }) => childItemId(parent.itemId, index) },
    map: ({ item }) => ({ prompt: item.item.prompt, payload: item.item.payload }),
    run: async ({ item }) => {
      const rlmItem = toRlmWorkItem(item, "running");
      const output = await options.step({ workspaceId, programRunId, item: rlmItem, contextHandleId: item.contextHandleId ?? itemContextHandleId(programRunId, item.itemId) });
      return { status: "succeeded", output };
    },
    expand: ({ result }) => {
      const output = result.output;
      return {
        summary: output?.summary,
        refs: output?.refs,
        artifactRefs: output?.artifactRefs,
        contextRefs: output?.contextRefs,
        rawOutputRefs: output?.rawOutputRefs,
        metadata: output?.metadata,
        children: output?.childItems?.map(child => ({ item: { prompt: child.prompt, payload: child.payload }, summary: child.prompt })) ?? []
      } satisfies PamWorklistExpansion<RlmPamItem<TPayload>>;
    },
    reduce: ({ accumulator }) => ({ accumulator: { processed: accumulator.processed + 1 } }),
    hooks: {
      beforeItem: async ({ item, nodeRunId }) => {
        const legacyNodeRunId = itemNodeRunId(programRunId, item.itemId);
        const contextHandleId = item.contextHandleId ?? itemContextHandleId(programRunId, item.itemId);
        const sessionBindingId = itemSessionBindingId(programRunId, item.itemId);
        const running: PamWorklistItem<RlmPamItem<TPayload>> = { ...item, status: "running", contextHandleId, sessionBindingId, profileNodeRunId: legacyNodeRunId };
        const rlmItem = toRlmWorkItem(running, "running");
        await budgets.consume(programRunId, { rlmCalls: 1, rlmDepth: item.depth }, { ledgerId: budgetLedgerId, nodeRunId: legacyNodeRunId, primitive: "rlm.step" });
        await options.log.append("pam.flow.node_started", { programRunId, nodeRunId: legacyNodeRunId, parentNodeRunId: nodeRunId, nodeId: `rlm:${item.itemId}`, nodeType: "std.rlm.step", input: { workspaceId, item: rlmItem } }, { causality: { programRunId, nodeRunId: legacyNodeRunId, parentNodeRunId: nodeRunId } });
        await sessionContext.createContextHandle(programRunId, { handleId: contextHandleId, nodeRunId: legacyNodeRunId, kind: "rlm-work-item", sourceRef: `rlm:${workspaceId}:${item.itemId}`, metadata: { workspaceId, itemId: item.itemId } as Json });
        await sessionContext.peekContext(programRunId, contextHandleId, { nodeRunId: legacyNodeRunId, bytesRead: JSON.stringify(item.item.payload ?? item.item.prompt).length, as: "rlm-step-input", budgetLedgerId });
        await sessionContext.selectAgentSession(programRunId, { ...defaultRlmChildSessionSelection(options.agentId), bindingId: sessionBindingId, nodeRunId: legacyNodeRunId });
        const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:frontier`, nodeRunId: legacyNodeRunId, summary: `RLM work item ${item.itemId} started.`, refs: [`contextHandle:${contextHandleId}`], metadata: dualMetadata(workspaceId, rlmItem, "frontier", running) });
        observationIds.push(observation.observationId);
        return { contextHandleId, sessionBindingId, profileNodeRunId: legacyNodeRunId, metadata: dualMetadata(workspaceId, rlmItem, "frontier", running) };
      },
      afterItem: async ({ result, children, finalItem }) => {
        const legacyNodeRunId = finalItem.profileNodeRunId ?? itemNodeRunId(programRunId, finalItem.itemId);
        if (finalItem.status === "completed" && result.output) {
          await budgets.consume(programRunId, { rlmFanout: children.length }, { ledgerId: budgetLedgerId, nodeRunId: legacyNodeRunId, primitive: "rlm.fanout" });
          for (const child of children) {
            const childRlmItem = toRlmWorkItem(child, "pending");
            const childObservation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${child.itemId}:frontier`, nodeRunId: legacyNodeRunId, summary: `RLM work item ${child.itemId} added to frontier.`, metadata: dualMetadata(workspaceId, childRlmItem, "frontier", child) });
            observationIds.push(childObservation.observationId);
          }
          const completed = toRlmWorkItem(finalItem, "completed");
          const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${finalItem.itemId}:completed`, nodeRunId: legacyNodeRunId, summary: result.output.summary, refs: [`contextHandle:${finalItem.contextHandleId}`, ...(result.output.refs ?? [])].filter(Boolean) as string[], artifactRefs: result.output.artifactRefs, contextRefs: result.output.contextRefs, rawOutputRefs: result.output.rawOutputRefs, confidence: result.output.confidence, metadata: dualMetadata(workspaceId, completed, "completed", { ...finalItem, status: "completed" }, { childCount: children.length, stepMetadata: result.output.metadata }) });
          observationIds.push(observation.observationId);
          await options.log.append("pam.flow.node_completed", { programRunId, nodeRunId: legacyNodeRunId, nodeId: `rlm:${finalItem.itemId}`, nodeType: "std.rlm.step", output: { summary: result.output.summary, childCount: children.length } }, { causality: { programRunId, nodeRunId: legacyNodeRunId } });
          return;
        }
        const error = finalItem.error ?? result.error?.message ?? finalItem.status;
        const failed = toRlmWorkItem(finalItem, "failed");
        const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${finalItem.itemId}:failed`, nodeRunId: legacyNodeRunId, status: "failed", summary: error, metadata: dualMetadata(workspaceId, failed, "failed", { ...finalItem, status: "failed" }) });
        observationIds.push(observation.observationId);
        await options.log.append("pam.flow.node_failed", { programRunId, nodeRunId: legacyNodeRunId, nodeId: `rlm:${finalItem.itemId}`, nodeType: "std.rlm.step", error }, { causality: { programRunId, nodeRunId: legacyNodeRunId } });
      },
      onSkip: async ({ item, reason, nodeRunId }) => {
        const skipped = toRlmWorkItem(item, "skipped");
        const observation = await observations.record(programRunId, { observationId: `${programRunId}:rlm:${item.itemId}:skipped`, nodeRunId, summary: `Skipped ${item.itemId}; ${reason}.`, metadata: dualMetadata(workspaceId, skipped, "skipped", { ...item, status: "skipped" }) });
        observationIds.push(observation.observationId);
      }
    }
  });

  const status = runStatus(result.status);
  const frontier = result.frontier.map(item => toRlmWorkItem(item, "pending"));
  if (status === "failed") await options.log.append("pam.program_run.failed", { programRunId, error: result.error ?? "RLM workspace failed", output: { status, processed: result.processed, remainingFrontier: frontier.map(item => cloneItem(item)) } }, { eventId: `${programRunId}:program_run.failed`, causality: { programRunId } });
  else if (status !== "paused" && status !== "cancelled") await options.log.append("pam.program_run.completed", { programRunId, output: { status, processed: result.processed, remainingFrontier: frontier.map(item => cloneItem(item)) } }, { eventId: `${programRunId}:program_run.completed`, causality: { programRunId } });

  return { workspaceId, programRunId, status, processed: result.processed, frontier, observations: observationIds, error: result.error };
}
