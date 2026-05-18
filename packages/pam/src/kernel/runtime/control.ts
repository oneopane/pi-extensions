import { randomUUID } from "node:crypto";
import type { Json } from "../../types";
import type { PamExecutionEvent } from "../events";
import type { PamExecutionLog } from "../execution-log";
import { buildDurableExecutionIndex } from "./projectors";
import type { CheckpointProjection, DurableExecutionIndex, DurableNodeStatus, DurableRunStatus, NodeRunProjection } from "./types";

export type DurableControlErrorKind = "paused" | "cancelled";

export class DurableRuntimeControlError extends Error {
  constructor(readonly kind: DurableControlErrorKind, readonly programRunId: string, message?: string) {
    super(message ?? `ProgramRun ${programRunId} is ${kind}`);
    this.name = "DurableRuntimeControlError";
  }
}

export interface CreateCheckpointOptions {
  checkpointId?: string;
  nodeRunId?: string;
  label?: string;
  stateRef?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface DurableTransitionOptions {
  reason?: string;
  requestedBy?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface DurableControlState {
  programRunId: string;
  status?: DurableRunStatus;
  paused: boolean;
  cancelled: boolean;
  latestCheckpoint?: CheckpointProjection;
  runningNodeRunIds: string[];
  lastEventId?: string;
}

export interface ResumeProgramRunResult {
  programRunId: string;
  checkpoint?: CheckpointProjection;
  runningNodeRunIds: string[];
}

function transitionPayload(programRunId: string, options: DurableTransitionOptions = {}): Json {
  return {
    programRunId,
    reason: options.reason,
    requestedBy: options.requestedBy,
    metadata: options.metadata
  } as Json;
}

function nodeCancelPayload(programRunId: string, node: NodeRunProjection, options: DurableTransitionOptions = {}): Json {
  return {
    programRunId,
    nodeRunId: node.nodeRunId,
    nodeId: node.nodeId,
    nodeType: node.nodeType,
    status: "cancelled",
    reason: options.reason,
    requestedBy: options.requestedBy,
    metadata: options.metadata
  } as Json;
}

function terminalRun(status?: DurableRunStatus): boolean { return status === "succeeded" || status === "failed" || status === "cancelled" || status === "exhausted"; }
function terminalNode(status?: DurableNodeStatus): boolean { return status === "succeeded" || status === "failed" || status === "cancelled"; }

function eventAfter(a?: PamExecutionEvent, b?: PamExecutionEvent): PamExecutionEvent | undefined {
  if (!a) return b;
  if (!b) return a;
  return a.timestamp.localeCompare(b.timestamp) > 0 || (a.timestamp === b.timestamp && a.eventId.localeCompare(b.eventId) > 0) ? a : b;
}

function descendantsOfProgram(index: DurableExecutionIndex, rootProgramRunId: string): Set<string> {
  const ids = new Set<string>([rootProgramRunId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const run of index.programRunsById.values()) {
      if (run.parentProgramRunId && ids.has(run.parentProgramRunId) && !ids.has(run.programRunId)) {
        ids.add(run.programRunId);
        changed = true;
      }
    }
  }
  return ids;
}

function descendantsOfNode(index: DurableExecutionIndex, rootNodeRunId: string): Set<string> {
  const ids = new Set<string>([rootNodeRunId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of index.nodeRunsById.values()) {
      if (node.parentNodeRunId && ids.has(node.parentNodeRunId) && !ids.has(node.nodeRunId)) {
        ids.add(node.nodeRunId);
        changed = true;
      }
    }
  }
  return ids;
}

export class DurableRuntimeControlService {
  constructor(private readonly log: PamExecutionLog) {}

  async checkpoint(programRunId: string, options: CreateCheckpointOptions = {}): Promise<CheckpointProjection> {
    const checkpointId = options.checkpointId ?? `checkpoint-${randomUUID()}`;
    const payload = {
      programRunId,
      checkpointId,
      label: options.label,
      stateRef: options.stateRef,
      metadata: options.metadata
    } as Json;
    const eventId = options.eventId ?? `${programRunId}:checkpoint:${checkpointId}`;
    await this.log.append("pam.checkpoint.created", payload, {
      eventId,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId, checkpointId }
    });
    return { checkpointId, programRunId, nodeRunId: options.nodeRunId, label: options.label, stateRef: options.stateRef, metadata: options.metadata, createdAt: options.timestamp ?? new Date().toISOString(), eventId };
  }

  async pauseProgramRun(programRunId: string, options: DurableTransitionOptions = {}): Promise<void> {
    const state = await this.readState(programRunId);
    if (state.cancelled) throw new DurableRuntimeControlError("cancelled", programRunId, `Cannot pause cancelled ProgramRun ${programRunId}`);
    await this.log.append("pam.program_run.paused", transitionPayload(programRunId, options), {
      eventId: options.eventId ?? `${programRunId}:program_run.paused:${randomUUID()}`,
      timestamp: options.timestamp,
      causality: { programRunId }
    });
  }

  async resumeProgramRun(programRunId: string, options: DurableTransitionOptions = {}): Promise<void> {
    const state = await this.readState(programRunId);
    if (state.cancelled) throw new DurableRuntimeControlError("cancelled", programRunId, `Cannot resume cancelled ProgramRun ${programRunId}`);
    await this.log.append("pam.program_run.resumed", transitionPayload(programRunId, options), {
      eventId: options.eventId ?? `${programRunId}:program_run.resumed:${randomUUID()}`,
      timestamp: options.timestamp,
      causality: { programRunId }
    });
  }

  async resumeProgramRunFromCheckpoint(programRunId: string, options: DurableTransitionOptions = {}): Promise<ResumeProgramRunResult> {
    const state = await this.readState(programRunId);
    await this.resumeProgramRun(programRunId, {
      ...options,
      metadata: {
        ...(options.metadata && typeof options.metadata === "object" && !Array.isArray(options.metadata) ? options.metadata : {}),
        checkpointId: state.latestCheckpoint?.checkpointId,
        stateRef: state.latestCheckpoint?.stateRef,
        frontierNodeRunIds: state.runningNodeRunIds
      } as Json
    });
    return { programRunId, checkpoint: state.latestCheckpoint, runningNodeRunIds: state.runningNodeRunIds };
  }

  async cancelProgramRun(programRunId: string, options: DurableTransitionOptions = {}): Promise<void> {
    await this.log.append("pam.program_run.cancelled", transitionPayload(programRunId, options), {
      eventId: options.eventId ?? `${programRunId}:program_run.cancelled`,
      timestamp: options.timestamp,
      causality: { programRunId }
    });
  }

  async cancelNodeRun(programRunId: string, nodeRunId: string, options: DurableTransitionOptions = {}): Promise<void> {
    const index = await this.rebuildIndex();
    const node = index.nodeRunsById.get(nodeRunId) ?? { nodeRunId, programRunId, status: "running", startedAt: options.timestamp ?? new Date().toISOString(), updatedAt: options.timestamp ?? new Date().toISOString(), childNodeRunIds: [], lastEventId: options.eventId ?? nodeRunId } satisfies NodeRunProjection;
    await this.log.append("pam.flow.node_failed", nodeCancelPayload(programRunId, node, options), {
      eventId: options.eventId ?? `${programRunId}:${nodeRunId}:flow.node_cancelled`,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId }
    });
  }

  async cancelSubtree(target: { programRunId: string; nodeRunId?: string }, options: DurableTransitionOptions = {}): Promise<{ programRunIds: string[]; nodeRunIds: string[] }> {
    const index = await this.rebuildIndex();
    const programRunIds = Array.from(descendantsOfProgram(index, target.programRunId));
    const nodeIds = new Set<string>();
    if (target.nodeRunId) for (const nodeId of descendantsOfNode(index, target.nodeRunId)) nodeIds.add(nodeId);
    for (const programRunId of programRunIds) {
      const run = index.programRunsById.get(programRunId);
      if (!terminalRun(run?.status)) await this.cancelProgramRun(programRunId, { ...options, eventId: `${programRunId}:program_run.cancelled` });
      for (const node of index.nodeRunsByProgramRun.get(programRunId) ?? []) {
        if (!target.nodeRunId || nodeIds.has(node.nodeRunId)) nodeIds.add(node.nodeRunId);
      }
    }
    for (const nodeRunId of nodeIds) {
      const node = index.nodeRunsById.get(nodeRunId);
      if (node && !terminalNode(node.status)) await this.cancelNodeRun(node.programRunId, node.nodeRunId, { ...options, eventId: `${node.programRunId}:${node.nodeRunId}:flow.node_cancelled` });
    }
    return { programRunIds, nodeRunIds: Array.from(nodeIds).sort() };
  }

  async readState(programRunId: string): Promise<DurableControlState> {
    const events = await this.log.read({ branch: "active", programRunId });
    const index = buildDurableExecutionIndex(events);
    const run = index.programRunsById.get(programRunId);
    const checkpoints = index.checkpointsByRun.get(programRunId) ?? [];
    const latestCheckpoint = checkpoints.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.checkpointId.localeCompare(b.checkpointId)).at(-1);
    let last: PamExecutionEvent | undefined;
    for (const event of events) last = eventAfter(last, event);
    return {
      programRunId,
      status: run?.status,
      paused: run?.status === "paused",
      cancelled: run?.status === "cancelled",
      latestCheckpoint,
      runningNodeRunIds: (index.nodeRunsByProgramRun.get(programRunId) ?? []).filter(node => node.status === "running").map(node => node.nodeRunId),
      lastEventId: last?.eventId
    };
  }

  async assertRunnable(programRunId: string): Promise<void> {
    const state = await this.readState(programRunId);
    if (state.cancelled) throw new DurableRuntimeControlError("cancelled", programRunId);
    if (state.paused) throw new DurableRuntimeControlError("paused", programRunId);
  }

  async rebuildIndex(): Promise<DurableExecutionIndex> {
    return buildDurableExecutionIndex(await this.log.read({ branch: "active", eventTypePrefix: "pam." }));
  }
}
