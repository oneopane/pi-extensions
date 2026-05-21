import type { Json } from "../../types";
import { dedupePamExecutionEvents, type PamExecutionEvent } from "../events";
import type {
  AgentSessionBindingProjection,
  BudgetLedgerProjection,
  CheckpointProjection,
  ContextHandleProjection,
  DurableExecutionIndex,
  DurableNodeStatus,
  DurableRunStatus,
  DurableTimelineEvent,
  NodeRunProjection,
  ObservationEnvelopeProjection,
  ProgramRunProjection,
  WorklistItemProjection,
  WorklistItemProjectionStatus,
  WorklistProjection
} from "./types";

function payload(event: PamExecutionEvent): Record<string, unknown> {
  return event.payload && typeof event.payload === "object" && !Array.isArray(event.payload) ? event.payload as Record<string, unknown> : {};
}
function str(value: unknown): string | undefined { return typeof value === "string" && value ? value : undefined; }
function num(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
function json(value: unknown): Json | undefined { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as Json; }
function programRunId(event: PamExecutionEvent): string | undefined { const p = payload(event); return event.causality?.programRunId ?? str(p.programRunId) ?? str(p.runId); }
function nodeRunId(event: PamExecutionEvent): string | undefined { const p = payload(event); return event.causality?.nodeRunId ?? str(p.nodeRunId); }
function parentProgramRunId(event: PamExecutionEvent): string | undefined { const p = payload(event); return event.causality?.parentProgramRunId ?? str(p.parentProgramRunId); }
function parentNodeRunId(event: PamExecutionEvent): string | undefined { const p = payload(event); return event.causality?.parentNodeRunId ?? str(p.parentNodeRunId); }
function ref(type: string, id: string): string { return `${type}:${id}`; }
function pushUnique<T>(array: T[], value: T | undefined): void { if (value !== undefined && !array.includes(value)) array.push(value); }
function setTimeline(index: DurableExecutionIndex, refText: string, event: PamExecutionEvent): void {
  const item: DurableTimelineEvent = { id: event.eventId, timestamp: event.timestamp, eventType: event.eventType, refs: [], payload: event.payload };
  const list = index.timelineByRef.get(refText) ?? [];
  if (!list.some(existing => existing.id === item.id)) list.push(item);
  index.timelineByRef.set(refText, list.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id)));
}
function addObject(index: DurableExecutionIndex, refText: string, value: unknown): void { index.objectsByRef.set(refText, value); }
function deltaFrom(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  for (const [key, raw] of Object.entries(source)) if (typeof raw === "number" && Number.isFinite(raw)) out[key] = raw;
  return out;
}
function addDelta(target: Record<string, number>, delta: Record<string, number>): void {
  for (const [key, value] of Object.entries(delta)) target[key] = (target[key] ?? 0) + value;
}
function budgetStatus(used: Record<string, number>, max: Record<string, number> | undefined, threshold = 0.8): Pick<BudgetLedgerProjection, "remaining" | "percentUsed" | "status" | "exhaustedKeys" | "nearExhaustedKeys"> {
  const remaining: Record<string, number> = {};
  const percentUsed: Record<string, number> = {};
  const exhaustedKeys: string[] = [];
  const nearExhaustedKeys: string[] = [];
  for (const [key, limit] of Object.entries(max ?? {})) {
    if (!Number.isFinite(limit) || limit < 0) continue;
    const value = used[key] ?? 0;
    remaining[key] = Math.max(0, limit - value);
    percentUsed[key] = limit === 0 ? (value > 0 ? Infinity : 0) : value / limit;
    if (value >= limit) exhaustedKeys.push(key);
    else if (percentUsed[key] >= threshold) nearExhaustedKeys.push(key);
  }
  return { remaining, percentUsed, exhaustedKeys: exhaustedKeys.sort(), nearExhaustedKeys: nearExhaustedKeys.sort(), status: exhaustedKeys.length ? "exhausted" : nearExhaustedKeys.length ? "near_exhausted" : "ok" };
}
function combineLedgers(ledgerId: string, ledgers: BudgetLedgerProjection[]): BudgetLedgerProjection {
  const used: Record<string, number> = {};
  const max: Record<string, number> = {};
  const eventIds: string[] = [];
  for (const ledger of ledgers) {
    addDelta(used, ledger.used);
    if (ledger.max) addDelta(max, ledger.max);
    for (const eventId of ledger.eventIds) pushUnique(eventIds, eventId);
  }
  const threshold = ledgers.map(ledger => ledger.threshold).find(value => value !== undefined) ?? 0.8;
  return { ledgerId, used, max: Object.keys(max).length ? max : undefined, eventIds, updatedAt: ledgers.map(ledger => ledger.updatedAt).sort().at(-1) ?? "", threshold, ...budgetStatus(used, Object.keys(max).length ? max : undefined, threshold) };
}

export function createEmptyDurableExecutionIndex(events: PamExecutionEvent[] = []): DurableExecutionIndex {
  return {
    events,
    programRunsById: new Map(),
    nodeRunsById: new Map(),
    nodeRunsByProgramRun: new Map(),
    checkpointsByRun: new Map(),
    contextHandlesByRun: new Map(),
    sessionBindingsByRun: new Map(),
    budgetLedgersById: new Map(),
    budgetBySubtree: new Map(),
    observationsById: new Map(),
    worklistsById: new Map(),
    worklistItemsById: new Map(),
    worklistItemsByRun: new Map(),
    objectsByRef: new Map(),
    timelineByRef: new Map()
  };
}

function ensureProgramRun(index: DurableExecutionIndex, event: PamExecutionEvent, id: string): ProgramRunProjection {
  const p = payload(event);
  const existing = index.programRunsById.get(id);
  if (existing) return existing;
  const run: ProgramRunProjection = {
    programRunId: id,
    programId: str(p.programId) ?? str(p.program),
    status: "running",
    startedAt: event.timestamp,
    updatedAt: event.timestamp,
    parentProgramRunId: parentProgramRunId(event),
    rootNodeRunIds: [],
    nodeRunIds: [],
    checkpointIds: [],
    contextHandleIds: [],
    observationIds: [],
    sessionBindingIds: [],
    input: json(p.input),
    lastEventId: event.eventId
  };
  index.programRunsById.set(id, run);
  return run;
}

function updateProgramRun(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const id = programRunId(event);
  if (!id) return;
  const p = payload(event);
  const run = ensureProgramRun(index, event, id);
  const terminal: Record<string, DurableRunStatus> = {
    "pam.program_run.completed": "succeeded",
    "pam.program_run.failed": "failed",
    "pam.program_run.paused": "paused",
    "pam.program_run.resumed": "running",
    "pam.program_run.cancelled": "cancelled"
  };
  if (event.eventType === "pam.program_run.started" && run.lastEventId === event.eventId) run.status = "running";
  else if (terminal[event.eventType]) {
    const failedStatus = str(p.status) ?? str(p.error);
    const next = event.eventType === "pam.program_run.failed" && failedStatus === "output_invalid" ? "output_invalid" as DurableRunStatus : terminal[event.eventType];
    if (!(run.status === "cancelled" && next !== "cancelled")) run.status = next;
    if (next === "running") run.completedAt = undefined;
  }
  if (event.eventType === "pam.program_run.completed") {
    const output = payload(event).output;
    if (output && typeof output === "object" && !Array.isArray(output) && (output as Record<string, unknown>).status === "exhausted") run.status = "exhausted" as DurableRunStatus;
  }
  run.parentProgramRunId = parentProgramRunId(event) ?? run.parentProgramRunId;
  run.programId = str(p.programId) ?? str(p.program) ?? run.programId;
  run.input = json(p.input) ?? run.input;
  run.output = json(p.output) ?? run.output;
  run.error = str(p.error) ?? str(p.message) ?? run.error;
  run.updatedAt = event.timestamp;
  if (["pam.program_run.completed", "pam.program_run.failed", "pam.program_run.cancelled"].includes(event.eventType)) run.completedAt = event.timestamp;
  run.lastEventId = event.eventId;
  addObject(index, ref("programRun", id), run);
  setTimeline(index, ref("programRun", id), event);
}

function ensureNodeRun(index: DurableExecutionIndex, event: PamExecutionEvent, id: string, runId: string): NodeRunProjection {
  const p = payload(event);
  const existing = index.nodeRunsById.get(id);
  if (existing) return existing;
  const node: NodeRunProjection = {
    nodeRunId: id,
    programRunId: runId,
    nodeId: str(p.nodeId),
    nodeType: str(p.nodeType) ?? str(p.kind),
    parentNodeRunId: parentNodeRunId(event),
    status: "running",
    startedAt: event.timestamp,
    updatedAt: event.timestamp,
    childNodeRunIds: [],
    invocationId: event.causality?.invocationId ?? str(p.invocationId),
    manifestId: str(p.manifestId),
    input: json(p.input),
    lastEventId: event.eventId
  };
  index.nodeRunsById.set(id, node);
  return node;
}

function updateNodeRun(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const id = nodeRunId(event);
  const runId = programRunId(event);
  if (!id || !runId) return;
  const p = payload(event);
  const node = ensureNodeRun(index, event, id, runId);
  const status: Record<string, DurableNodeStatus> = {
    "pam.flow.node_started": "running",
    "pam.flow.node_completed": "succeeded",
    "pam.flow.node_failed": str(p.status) === "cancelled" ? "cancelled" : "failed"
  };
  node.status = status[event.eventType] ?? node.status;
  node.nodeId = str(p.nodeId) ?? node.nodeId;
  node.nodeType = str(p.nodeType) ?? str(p.kind) ?? node.nodeType;
  node.invocationId = event.causality?.invocationId ?? str(p.invocationId) ?? node.invocationId;
  node.manifestId = str(p.manifestId) ?? node.manifestId;
  node.output = json(p.output) ?? node.output;
  node.error = str(p.error) ?? str(p.message) ?? node.error;
  node.updatedAt = event.timestamp;
  if (event.eventType === "pam.flow.node_completed" || event.eventType === "pam.flow.node_failed") node.completedAt = event.timestamp;
  node.lastEventId = event.eventId;

  const run = ensureProgramRun(index, event, runId);
  pushUnique(run.nodeRunIds, id);
  if (node.parentNodeRunId) {
    const parent = index.nodeRunsById.get(node.parentNodeRunId);
    if (parent) pushUnique(parent.childNodeRunIds, id);
  } else pushUnique(run.rootNodeRunIds, id);
  addObject(index, ref("nodeRun", id), node);
  setTimeline(index, ref("nodeRun", id), event);
  setTimeline(index, ref("programRun", runId), event);
}

function addCheckpoint(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const checkpointId = str(p.checkpointId) ?? str(p.id) ?? event.eventId;
  const checkpoint: CheckpointProjection = { checkpointId, programRunId: programRunId(event), nodeRunId: nodeRunId(event), label: str(p.label), createdAt: event.timestamp, stateRef: str(p.stateRef), metadata: json(p.metadata), eventId: event.eventId };
  if (checkpoint.programRunId) {
    const run = ensureProgramRun(index, event, checkpoint.programRunId);
    pushUnique(run.checkpointIds, checkpointId);
    const list = index.checkpointsByRun.get(checkpoint.programRunId) ?? [];
    if (!list.some(existing => existing.checkpointId === checkpointId)) list.push(checkpoint);
    index.checkpointsByRun.set(checkpoint.programRunId, list);
    setTimeline(index, ref("programRun", checkpoint.programRunId), event);
  }
  addObject(index, ref("checkpoint", checkpointId), checkpoint);
}

function addBudget(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const runId = programRunId(event);
  const nId = nodeRunId(event);
  const ledgerId = str(p.ledgerId) ?? (runId ? `budget:${runId}` : nId ? `budget:${nId}` : `budget:${event.eventId}`);
  const threshold = num(p.threshold) ?? 0.8;
  const ledger = index.budgetLedgersById.get(ledgerId) ?? { ledgerId, programRunId: runId, nodeRunId: nId, max: deltaFrom(p.max), used: {}, eventIds: [], updatedAt: event.timestamp, threshold } satisfies BudgetLedgerProjection;
  ledger.programRunId = runId ?? ledger.programRunId;
  ledger.nodeRunId = nId ?? ledger.nodeRunId;
  ledger.parentLedgerId = str(p.parentLedgerId) ?? ledger.parentLedgerId;
  ledger.scopeRef = str(p.scopeRef) ?? ledger.scopeRef;
  ledger.threshold = num(p.threshold) ?? ledger.threshold ?? threshold;
  ledger.metadata = json(p.metadata) ?? ledger.metadata;
  if (p.max) ledger.max = { ...(ledger.max ?? {}), ...deltaFrom(p.max) };
  addDelta(ledger.used, deltaFrom(p.delta ?? p.used ?? p.consumed));
  pushUnique(ledger.eventIds, event.eventId);
  ledger.updatedAt = event.timestamp;
  Object.assign(ledger, budgetStatus(ledger.used, ledger.max, ledger.threshold));
  const exhaustedKeys = p.metadata && typeof p.metadata === "object" && !Array.isArray(p.metadata) ? (p.metadata as Record<string, unknown>).exhaustedKeys : undefined;
  const blockedKeys = Array.isArray(exhaustedKeys) ? exhaustedKeys.map(String) : [];
  if (blockedKeys.length) {
    ledger.exhaustedKeys = [...new Set([...(ledger.exhaustedKeys ?? []), ...blockedKeys])].sort();
    ledger.status = "exhausted";
  }
  index.budgetLedgersById.set(ledgerId, ledger);
  if (runId) {
    const run = ensureProgramRun(index, event, runId);
    run.budgetLedgerId ??= ledgerId;
    setTimeline(index, ref("programRun", runId), event);
  }
  if (nId) setTimeline(index, ref("nodeRun", nId), event);
  addObject(index, ref("budgetLedger", ledgerId), ledger);
}

function addContext(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const handleId = str(p.handleId) ?? str(p.contextHandleId) ?? event.eventId;
  const runId = programRunId(event);
  const handle = index.objectsByRef.get(ref("contextHandle", handleId)) as ContextHandleProjection | undefined ?? { handleId, programRunId: runId, nodeRunId: nodeRunId(event), kind: str(p.kind), sourceRef: str(p.sourceRef), createdAt: event.timestamp, updatedAt: event.timestamp, operations: [], metadata: json(p.metadata) };
  handle.programRunId = runId ?? handle.programRunId;
  handle.nodeRunId = nodeRunId(event) ?? handle.nodeRunId;
  handle.kind = str(p.kind) ?? handle.kind;
  handle.sourceRef = str(p.sourceRef) ?? handle.sourceRef;
  handle.metadata = json(p.metadata) ?? handle.metadata;
  handle.updatedAt = event.timestamp;
  if (event.eventType !== "pam.context_handle.created") handle.operations.push({ eventId: event.eventId, eventType: event.eventType, timestamp: event.timestamp, as: str(p.as), query: str(p.query), range: json(p.range), chunkId: str(p.chunkId), resultRef: str(p.resultRef), resultRefs: Array.isArray(p.resultRefs) ? p.resultRefs.map(String) : undefined, bytesRead: num(p.bytesRead), metadata: json(p.metadata) });
  if (handle.programRunId) {
    const run = ensureProgramRun(index, event, handle.programRunId);
    pushUnique(run.contextHandleIds, handleId);
    const list = index.contextHandlesByRun.get(handle.programRunId) ?? [];
    if (!list.some(existing => existing.handleId === handleId)) list.push(handle);
    index.contextHandlesByRun.set(handle.programRunId, list);
    setTimeline(index, ref("programRun", handle.programRunId), event);
  }
  addObject(index, ref("contextHandle", handleId), handle);
  setTimeline(index, ref("contextHandle", handleId), event);
}

function addObservation(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const observationId = str(p.observationId) ?? event.eventId;
  const runId = programRunId(event);
  const refs = Array.isArray(p.refs) ? p.refs.map(String) : [];
  const artifactRefs = Array.isArray(p.artifactRefs) ? p.artifactRefs.map(String) : refs.filter(item => item.startsWith("artifact:"));
  const contextRefs = Array.isArray(p.contextRefs) ? p.contextRefs.map(String) : refs.filter(item => item.startsWith("context") || item.startsWith("contextHandle:"));
  const rawOutputRefs = Array.isArray(p.rawOutputRefs) ? p.rawOutputRefs.map(String) : [];
  const observation: ObservationEnvelopeProjection = { observationId, programRunId: runId, nodeRunId: nodeRunId(event), status: str(p.status) ?? "ok", summary: str(p.summary), modelVisibleSummary: str(p.modelVisibleSummary), refs, artifactRefs, contextRefs, rawOutputRefs, childInvocationIds: Array.isArray(p.childInvocationIds) ? p.childInvocationIds.map(String) : [], omittedBytes: num(p.omittedBytes) ?? 0, costDelta: num(p.costDelta), confidence: num(p.confidence), createdAt: event.timestamp, eventId: event.eventId, metadata: json(p.metadata) };
  index.observationsById.set(observationId, observation);
  if (runId) {
    pushUnique(ensureProgramRun(index, event, runId).observationIds, observationId);
    setTimeline(index, ref("programRun", runId), event);
  }
  addObject(index, ref("observation", observationId), observation);
  setTimeline(index, ref("observation", observationId), event);
}

function addSessionBinding(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const bindingId = str(p.bindingId) ?? event.eventId;
  const runId = programRunId(event);
  const binding: AgentSessionBindingProjection = { bindingId, programRunId: runId, nodeRunId: nodeRunId(event), agentId: str(p.agentId), mode: str(p.mode) ?? "auto", sessionId: str(p.sessionId), sessionFile: str(p.sessionFile) ?? str(p.sessionPath), forkedFromSessionId: str(p.forkedFromSessionId), selectedAt: event.timestamp, eventId: event.eventId, metadata: json(p.metadata) };
  if (runId) {
    const run = ensureProgramRun(index, event, runId);
    pushUnique(run.sessionBindingIds, bindingId);
    const list = index.sessionBindingsByRun.get(runId) ?? [];
    if (!list.some(existing => existing.bindingId === bindingId)) list.push(binding);
    index.sessionBindingsByRun.set(runId, list);
  }
  addObject(index, ref("agentSessionBinding", bindingId), binding);
  setTimeline(index, ref("agentSessionBinding", bindingId), event);
}

function addActionOrAttention(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const refs = [str(p.targetRef), str(p.attentionItemId) ? ref("attentionItem", str(p.attentionItemId)!) : undefined].filter((value): value is string => Boolean(value));
  for (const refText of refs) setTimeline(index, refText, event);
  const runId = programRunId(event);
  if (runId) setTimeline(index, ref("programRun", runId), event);
}

function addRelation(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  for (const value of [str(p.from), str(p.to)]) if (value) setTimeline(index, value, event);
  const runId = programRunId(event);
  if (runId) setTimeline(index, ref("programRun", runId), event);
}

function addPrimitiveTimeline(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const runId = programRunId(event);
  const nId = nodeRunId(event);
  if (runId) setTimeline(index, ref("programRun", runId), event);
  if (nId) setTimeline(index, ref("nodeRun", nId), event);
}

function worklistItemKey(worklistId: string, itemId: string): string { return `${worklistId}:${itemId}`; }
function worklistItemRef(worklistId: string, itemId: string): string { return `worklistItem:${worklistId}:${itemId}`; }
function stringList(value: unknown): string[] { return Array.isArray(value) ? [...new Set(value.filter(Boolean).map(String))] : []; }
function worklistStatus(value: unknown): WorklistItemProjectionStatus | undefined {
  return value === "pending" || value === "running" || value === "completed" || value === "failed" || value === "skipped" || value === "blocked" || value === "cancelled" || value === "paused" || value === "output_invalid" || value === "timeout" ? value : undefined;
}
function worklistStatusRank(status: WorklistItemProjectionStatus): number {
  if (status === "pending") return 1;
  if (status === "running") return 2;
  if (status === "skipped") return 3;
  if (status === "completed") return 4;
  return 5;
}
function ensureWorklist(index: DurableExecutionIndex, event: PamExecutionEvent, worklistId: string, runId: string): WorklistProjection {
  const p = payload(event);
  const existing = index.worklistsById.get(worklistId);
  if (existing) return existing;
  const worklist: WorklistProjection = {
    worklistId,
    programRunId: runId,
    label: str(p.label),
    strategy: str(p.strategy),
    profile: str(p.profile),
    createdAt: event.timestamp,
    updatedAt: event.timestamp,
    rootItemIds: [],
    itemIds: [],
    frontierItemIds: [],
    runningItemIds: [],
    completedItemIds: [],
    failedItemIds: [],
    skippedItemIds: [],
    metadata: json(p.metadata),
    lastEventId: event.eventId
  };
  index.worklistsById.set(worklistId, worklist);
  return worklist;
}
function ensureWorklistItem(index: DurableExecutionIndex, event: PamExecutionEvent, worklist: WorklistProjection, itemId: string): WorklistItemProjection {
  const p = payload(event);
  const key = worklistItemKey(worklist.worklistId, itemId);
  const existing = index.worklistItemsById.get(key);
  if (existing) return existing;
  const item: WorklistItemProjection = {
    worklistId: worklist.worklistId,
    itemId,
    programRunId: worklist.programRunId,
    parentItemId: str(p.parentItemId),
    depth: num(p.depth) ?? 0,
    ordinal: num(p.ordinal) ?? worklist.itemIds.length,
    status: worklistStatus(p.status) ?? "pending",
    summary: str(p.summary),
    payload: json(p.payload),
    priority: num(p.priority),
    nodeRunId: nodeRunId(event) ?? str(p.nodeRunId),
    profileNodeRunId: str(p.profileNodeRunId),
    contextHandleId: str(p.contextHandleId),
    sessionBindingId: str(p.sessionBindingId),
    childItemIds: stringList(p.childItemIds),
    refs: stringList(p.refs),
    artifactRefs: stringList(p.artifactRefs),
    contextRefs: stringList(p.contextRefs),
    rawOutputRefs: stringList(p.rawOutputRefs),
    error: str(p.error) ?? str(p.reason),
    enqueuedAt: event.timestamp,
    startedAt: event.eventType === "pam.worklist.item_started" ? event.timestamp : undefined,
    completedAt: event.eventType === "pam.worklist.item_completed" || event.eventType === "pam.worklist.item_failed" || event.eventType === "pam.worklist.item_skipped" ? event.timestamp : undefined,
    updatedAt: event.timestamp,
    metadata: json(p.metadata),
    lastEventId: event.eventId
  };
  index.worklistItemsById.set(key, item);
  pushUnique(worklist.itemIds, itemId);
  if (!item.parentItemId) pushUnique(worklist.rootItemIds, itemId);
  return item;
}
function updateWorklistGroups(index: DurableExecutionIndex, worklist: WorklistProjection): void {
  const items = worklist.itemIds.map(itemId => index.worklistItemsById.get(worklistItemKey(worklist.worklistId, itemId))).filter(Boolean) as WorklistItemProjection[];
  worklist.frontierItemIds = items.filter(item => item.status === "pending").map(item => item.itemId);
  worklist.runningItemIds = items.filter(item => item.status === "running").map(item => item.itemId);
  worklist.completedItemIds = items.filter(item => item.status === "completed").map(item => item.itemId);
  worklist.failedItemIds = items.filter(item => item.status === "failed" || item.status === "blocked" || item.status === "cancelled" || item.status === "paused" || item.status === "output_invalid" || item.status === "timeout").map(item => item.itemId);
  worklist.skippedItemIds = items.filter(item => item.status === "skipped").map(item => item.itemId);
  if (worklist.runningItemIds.length) worklist.status = "running";
  else if (worklist.frontierItemIds.length) worklist.status = "pending";
  else if (worklist.failedItemIds.length) worklist.status = "failed";
  else if (worklist.completedItemIds.length || worklist.skippedItemIds.length || worklist.itemIds.length) worklist.status = "completed";
}
function addWorklist(index: DurableExecutionIndex, event: PamExecutionEvent): void {
  const p = payload(event);
  const runId = programRunId(event);
  const worklistId = str(p.worklistId);
  if (!runId || !worklistId) return;
  const worklist = ensureWorklist(index, event, worklistId, runId);
  worklist.programRunId = runId;
  worklist.label = str(p.label) ?? worklist.label;
  worklist.strategy = str(p.strategy) ?? worklist.strategy;
  worklist.profile = str(p.profile) ?? worklist.profile;
  worklist.metadata = json(p.metadata) ?? worklist.metadata;
  worklist.updatedAt = event.timestamp;
  worklist.lastEventId = event.eventId;

  const itemId = str(p.itemId);
  if (itemId) {
    const item = ensureWorklistItem(index, event, worklist, itemId);
    item.parentItemId = str(p.parentItemId) ?? item.parentItemId;
    item.depth = num(p.depth) ?? item.depth;
    item.ordinal = num(p.ordinal) ?? item.ordinal;
    item.summary = str(p.summary) ?? item.summary;
    item.payload = json(p.payload) ?? item.payload;
    item.priority = num(p.priority) ?? item.priority;
    item.nodeRunId = nodeRunId(event) ?? str(p.nodeRunId) ?? item.nodeRunId;
    item.profileNodeRunId = str(p.profileNodeRunId) ?? item.profileNodeRunId;
    item.contextHandleId = str(p.contextHandleId) ?? item.contextHandleId;
    item.sessionBindingId = str(p.sessionBindingId) ?? item.sessionBindingId;
    if (Array.isArray(p.childItemIds)) item.childItemIds = stringList(p.childItemIds);
    if (Array.isArray(p.refs)) item.refs = stringList(p.refs);
    if (Array.isArray(p.artifactRefs)) item.artifactRefs = stringList(p.artifactRefs);
    if (Array.isArray(p.contextRefs)) item.contextRefs = stringList(p.contextRefs);
    if (Array.isArray(p.rawOutputRefs)) item.rawOutputRefs = stringList(p.rawOutputRefs);
    item.error = str(p.error) ?? str(p.reason) ?? item.error;
    item.metadata = json(p.metadata) ?? item.metadata;
    const nextStatus = worklistStatus(p.status) ?? (event.eventType === "pam.worklist.item_enqueued" ? "pending" : event.eventType === "pam.worklist.item_started" ? "running" : event.eventType === "pam.worklist.item_completed" ? "completed" : event.eventType === "pam.worklist.item_failed" ? "failed" : event.eventType === "pam.worklist.item_skipped" ? "skipped" : item.status);
    if (event.timestamp > item.updatedAt || worklistStatusRank(nextStatus) >= worklistStatusRank(item.status)) item.status = nextStatus;
    if (event.eventType === "pam.worklist.item_enqueued") item.enqueuedAt = item.enqueuedAt || event.timestamp;
    if (event.eventType === "pam.worklist.item_started") item.startedAt = event.timestamp;
    if (event.eventType === "pam.worklist.item_completed" || event.eventType === "pam.worklist.item_failed" || event.eventType === "pam.worklist.item_skipped") item.completedAt = event.timestamp;
    item.updatedAt = event.timestamp;
    item.lastEventId = event.eventId;
    pushUnique(worklist.itemIds, item.itemId);
    if (!item.parentItemId) pushUnique(worklist.rootItemIds, item.itemId);
    addObject(index, worklistItemRef(worklist.worklistId, item.itemId), item);
    setTimeline(index, worklistItemRef(worklist.worklistId, item.itemId), event);
  }
  updateWorklistGroups(index, worklist);
  ensureProgramRun(index, event, runId);
  addObject(index, ref("worklist", worklistId), worklist);
  setTimeline(index, ref("programRun", runId), event);
  setTimeline(index, ref("worklist", worklistId), event);
  if (nodeRunId(event)) setTimeline(index, ref("nodeRun", nodeRunId(event)!), event);
}

function programDescendants(index: DurableExecutionIndex, programRunId: string): Set<string> {
  const ids = new Set<string>([programRunId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const run of index.programRunsById.values()) if (run.parentProgramRunId && ids.has(run.parentProgramRunId) && !ids.has(run.programRunId)) { ids.add(run.programRunId); changed = true; }
  }
  return ids;
}
function nodeDescendants(index: DurableExecutionIndex, nodeRunId: string): Set<string> {
  const ids = new Set<string>([nodeRunId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of index.nodeRunsById.values()) if (node.parentNodeRunId && ids.has(node.parentNodeRunId) && !ids.has(node.nodeRunId)) { ids.add(node.nodeRunId); changed = true; }
  }
  return ids;
}
function rebuildBudgetSubtreeIndex(index: DurableExecutionIndex): void {
  for (const run of index.programRunsById.values()) {
    const descendants = programDescendants(index, run.programRunId);
    const ledgers = [...index.budgetLedgersById.values()].filter(ledger => ledger.programRunId && descendants.has(ledger.programRunId));
    if (ledgers.length) index.budgetBySubtree.set(ref("programRun", run.programRunId), combineLedgers(`budget-subtree:${run.programRunId}`, ledgers));
  }
  for (const node of index.nodeRunsById.values()) {
    const descendants = nodeDescendants(index, node.nodeRunId);
    const ledgers = [...index.budgetLedgersById.values()].filter(ledger => ledger.nodeRunId && descendants.has(ledger.nodeRunId));
    if (ledgers.length) index.budgetBySubtree.set(ref("nodeRun", node.nodeRunId), combineLedgers(`budget-subtree:${node.nodeRunId}`, ledgers));
  }
}

export function buildDurableExecutionIndex(events: Iterable<PamExecutionEvent>): DurableExecutionIndex {
  const ordered = dedupePamExecutionEvents(events);
  const index = createEmptyDurableExecutionIndex(ordered);
  for (const event of ordered) {
    if (event.eventType.startsWith("pam.program_run.")) updateProgramRun(index, event);
    else if (event.eventType.startsWith("pam.flow.node_")) updateNodeRun(index, event);
    else if (event.eventType === "pam.checkpoint.created") addCheckpoint(index, event);
    else if (event.eventType === "pam.budget.consumed") addBudget(index, event);
    else if (event.eventType.startsWith("pam.context_handle.")) addContext(index, event);
    else if (event.eventType === "pam.observation.created") addObservation(index, event);
    else if (event.eventType === "pam.agent_session.selected") addSessionBinding(index, event);
    else if (event.eventType.startsWith("pam.worklist.")) addWorklist(index, event);
    else if (event.eventType === "pam.branch.evaluated" || event.eventType === "pam.loop.iteration_started" || event.eventType === "pam.loop.iteration_completed") addPrimitiveTimeline(index, event);
    else if (event.eventType === "pam.action.requested" || event.eventType === "pam.action.completed" || event.eventType === "pam.action.failed" || event.eventType === "pam.attention.created" || event.eventType === "pam.attention.acknowledged" || event.eventType === "pam.attention.resolved") addActionOrAttention(index, event);
    else if (event.eventType === "pam.relation.recorded") addRelation(index, event);
  }
  rebuildBudgetSubtreeIndex(index);
  for (const node of index.nodeRunsById.values()) {
    const list = index.nodeRunsByProgramRun.get(node.programRunId) ?? [];
    if (!list.some(existing => existing.nodeRunId === node.nodeRunId)) list.push(node);
    index.nodeRunsByProgramRun.set(node.programRunId, list.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.nodeRunId.localeCompare(b.nodeRunId)));
  }
  for (const item of index.worklistItemsById.values()) {
    const list = index.worklistItemsByRun.get(item.programRunId) ?? [];
    if (!list.some(existing => existing.worklistId === item.worklistId && existing.itemId === item.itemId)) list.push(item);
    index.worklistItemsByRun.set(item.programRunId, list.sort((a, b) => a.enqueuedAt.localeCompare(b.enqueuedAt) || a.depth - b.depth || a.ordinal - b.ordinal || a.itemId.localeCompare(b.itemId)));
  }
  return index;
}

export const projectProgramRuns = (events: Iterable<PamExecutionEvent>) => buildDurableExecutionIndex(events).programRunsById;
export const projectNodeRuns = (events: Iterable<PamExecutionEvent>) => buildDurableExecutionIndex(events).nodeRunsById;
