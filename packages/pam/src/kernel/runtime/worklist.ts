import { randomUUID } from "node:crypto";
import type { Json } from "../../types";
import type { PamExecutionLog } from "../execution-log";

export type WorklistItemStatus = "pending" | "running" | "completed" | "failed" | "skipped" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";
export type WorklistStrategy = "fifo" | "lifo" | (string & {});

export interface WorklistLifecycleBase {
  worklistId: string;
  nodeRunId?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface CreateWorklistInput extends WorklistLifecycleBase {
  label?: string;
  strategy?: WorklistStrategy;
  profile?: string;
}

export interface EnqueueWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  summary?: string;
  payload?: Json;
  priority?: number;
}

export interface StartWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  profileNodeRunId?: string;
}

export interface CompleteWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  childItemIds?: string[];
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  contextHandleId?: string;
  sessionBindingId?: string;
  profileNodeRunId?: string;
}

export interface FailWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  error: string;
  status?: Exclude<WorklistItemStatus, "pending" | "running" | "completed" | "skipped">;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  contextHandleId?: string;
  sessionBindingId?: string;
  profileNodeRunId?: string;
}

export interface SkipWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  reason: string;
}

function cloneJson<T extends Json | undefined>(value: T): T { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as T; }
function strings(values: string[] | undefined): string[] | undefined {
  const out = [...new Set((values ?? []).filter(Boolean).map(String))];
  return out.length ? out : undefined;
}
function finiteNumber(value: number | undefined): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }

export class DurableWorklistService {
  constructor(private readonly log: PamExecutionLog) {}

  async createWorklist(programRunId: string, input: CreateWorklistInput): Promise<void> {
    await this.log.append("pam.worklist.created", {
      programRunId,
      worklistId: input.worklistId,
      label: input.label,
      strategy: input.strategy,
      profile: input.profile,
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:created`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }

  async enqueueItem(programRunId: string, input: EnqueueWorklistItemInput): Promise<void> {
    await this.log.append("pam.worklist.item_enqueued", {
      programRunId,
      worklistId: input.worklistId,
      itemId: input.itemId,
      parentItemId: input.parentItemId,
      depth: input.depth,
      ordinal: input.ordinal,
      status: "pending",
      summary: input.summary,
      payload: cloneJson(input.payload),
      priority: finiteNumber(input.priority),
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:item:${input.itemId}:enqueued:${randomUUID()}`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }

  async startItem(programRunId: string, input: StartWorklistItemInput): Promise<void> {
    await this.log.append("pam.worklist.item_started", {
      programRunId,
      worklistId: input.worklistId,
      itemId: input.itemId,
      status: "running",
      nodeRunId: input.nodeRunId,
      contextHandleId: input.contextHandleId,
      sessionBindingId: input.sessionBindingId,
      profileNodeRunId: input.profileNodeRunId,
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:item:${input.itemId}:started:${randomUUID()}`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }

  async completeItem(programRunId: string, input: CompleteWorklistItemInput): Promise<void> {
    await this.log.append("pam.worklist.item_completed", {
      programRunId,
      worklistId: input.worklistId,
      itemId: input.itemId,
      status: "completed",
      nodeRunId: input.nodeRunId,
      childItemIds: strings(input.childItemIds),
      summary: input.summary,
      refs: strings(input.refs),
      artifactRefs: strings(input.artifactRefs),
      contextRefs: strings(input.contextRefs),
      rawOutputRefs: strings(input.rawOutputRefs),
      contextHandleId: input.contextHandleId,
      sessionBindingId: input.sessionBindingId,
      profileNodeRunId: input.profileNodeRunId,
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:item:${input.itemId}:completed:${randomUUID()}`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }

  async failItem(programRunId: string, input: FailWorklistItemInput): Promise<void> {
    await this.log.append("pam.worklist.item_failed", {
      programRunId,
      worklistId: input.worklistId,
      itemId: input.itemId,
      status: input.status ?? "failed",
      nodeRunId: input.nodeRunId,
      error: input.error,
      refs: strings(input.refs),
      artifactRefs: strings(input.artifactRefs),
      contextRefs: strings(input.contextRefs),
      rawOutputRefs: strings(input.rawOutputRefs),
      contextHandleId: input.contextHandleId,
      sessionBindingId: input.sessionBindingId,
      profileNodeRunId: input.profileNodeRunId,
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:item:${input.itemId}:failed:${randomUUID()}`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }

  async skipItem(programRunId: string, input: SkipWorklistItemInput): Promise<void> {
    await this.log.append("pam.worklist.item_skipped", {
      programRunId,
      worklistId: input.worklistId,
      itemId: input.itemId,
      status: "skipped",
      nodeRunId: input.nodeRunId,
      reason: input.reason,
      metadata: cloneJson(input.metadata)
    } as Json, {
      eventId: input.eventId ?? `${programRunId}:worklist:${input.worklistId}:item:${input.itemId}:skipped:${randomUUID()}`,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
  }
}
