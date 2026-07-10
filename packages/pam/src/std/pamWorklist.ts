import { randomUUID } from "node:crypto";
import type { FlowRuntime } from "../flow";
import {
  buildDurableExecutionIndex,
  DurableWorklistService,
  type AgentSessionBindingProjection,
  type ContextHandleProjection,
  type DurableExecutionIndex,
  type PamExecutionLog,
  type WorklistItemProjection
} from "../kernel";
import type { TypedSchema } from "../sdk/schema";
import type { Json } from "../types";
import { pamLoop, type PamLoopIterationRecord, type PamLoopProgramResult, type PamLoopReduction, type PamLoopStatus, type PamLoopStepStatus } from "./pamLoop";

export type PamWorklistStatus = "succeeded" | "exhausted" | "failed" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";
export type PamWorklistItemStatus = "pending" | "running" | "completed" | "failed" | "skipped" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";
export type PamWorklistStrategy = "fifo" | "lifo";

export interface PamWorklistSeed<TItem> {
  itemId?: string;
  parentItemId?: string;
  depth?: number;
  ordinal?: number;
  item: TItem;
  summary?: string;
  priority?: number;
  metadata?: Json;
}

export interface PamWorklistItem<TItem> {
  worklistId: string;
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: PamWorklistItemStatus;
  item: TItem;
  summary?: string;
  priority?: number;
  nodeRunId?: string;
  profileNodeRunId?: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  childItemIds?: string[];
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  error?: string;
  metadata?: Json;
}

export interface PamWorklistExpansion<TItem> {
  children?: Array<PamWorklistSeed<TItem>>;
  status?: PamWorklistItemStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
  checkpoint?: boolean | { label?: string; stateRef?: string; metadata?: Json };
}

export interface PamWorklistAccumulatorReduction<TAccumulator> {
  accumulator: TAccumulator;
  done?: boolean;
  status?: PamWorklistStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
}

export interface PamWorklistBaseContext<TInput, TAccumulator, TItem> {
  flow: FlowRuntime;
  input: TInput;
  programRunId: string;
  worklistId: string;
  accumulator: TAccumulator;
  frontier: ReadonlyArray<PamWorklistItem<TItem>>;
  completed: ReadonlyArray<PamWorklistItem<TItem>>;
  failed: ReadonlyArray<PamWorklistItem<TItem>>;
  skipped: ReadonlyArray<PamWorklistItem<TItem>>;
}

export interface PamWorklistItemContext<TInput, TAccumulator, TItem> extends PamWorklistBaseContext<TInput, TAccumulator, TItem> {
  iteration: number;
  nodeId?: string;
  nodeRunId?: string;
  item: PamWorklistItem<TItem>;
}

export interface PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput> extends PamWorklistItemContext<TInput, TAccumulator, TItem> {
  programInput: TProgramInput;
}

export interface PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> extends PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput> {
  result: PamLoopProgramResult<TProgramOutput>;
}

export interface PamWorklistHooks<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> {
  beforeItem?(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem>): Promise<(Partial<Pick<PamWorklistItem<TItem>, "contextHandleId" | "sessionBindingId" | "refs" | "metadata" | "profileNodeRunId">>) | void> | (Partial<Pick<PamWorklistItem<TItem>, "contextHandleId" | "sessionBindingId" | "refs" | "metadata" | "profileNodeRunId">>) | void;
  afterItem?(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> & { expansion: PamWorklistExpansion<TItem>; children: Array<PamWorklistItem<TItem>>; finalItem: PamWorklistItem<TItem> }): Promise<void> | void;
  onSkip?(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem> & { reason: string }): Promise<void> | void;
}

export interface PamWorklistOptions<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput, TOutput = TAccumulator> {
  flow: FlowRuntime;
  log?: PamExecutionLog;
  input: TInput;
  worklistId?: string;
  label?: string;
  profile?: string;
  maxItems: number;
  maxTurns?: number;
  maxDepth?: number;
  maxFanout?: number;
  strategy?: PamWorklistStrategy;
  failureMode?: "fail-fast" | "continue";
  depthLimitMode?: "skip" | "drop" | "fail";
  schemas?: {
    input?: TypedSchema<TInput>;
    accumulator?: TypedSchema<TAccumulator>;
    item?: TypedSchema<TItem>;
    programInput?: TypedSchema<TProgramInput>;
    programOutput?: TypedSchema<TProgramOutput>;
    output?: TypedSchema<TOutput>;
  };
  initialAccumulator(ctx: { flow: FlowRuntime; input: TInput; programRunId: string; worklistId: string }): TAccumulator | Promise<TAccumulator>;
  seed(ctx: { flow: FlowRuntime; input: TInput; accumulator: TAccumulator; programRunId: string; worklistId: string }): PamWorklistSeed<TItem> | Array<PamWorklistSeed<TItem>> | Promise<PamWorklistSeed<TItem> | Array<PamWorklistSeed<TItem>>>;
  map(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem>): TProgramInput | Promise<TProgramInput>;
  run(ctx: PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput>): PamLoopProgramResult<TProgramOutput> | Promise<PamLoopProgramResult<TProgramOutput>>;
  expand(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput>): PamWorklistExpansion<TItem> | Promise<PamWorklistExpansion<TItem>>;
  reduce?(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> & { expansion: PamWorklistExpansion<TItem>; children: Array<PamWorklistItem<TItem>> }): PamWorklistAccumulatorReduction<TAccumulator> | TAccumulator | Promise<PamWorklistAccumulatorReduction<TAccumulator> | TAccumulator>;
  finalize?(ctx: PamWorklistBaseContext<TInput, TAccumulator, TItem>): TOutput | Promise<TOutput>;
  checkpoint?: "none" | "each-item" | "on-change";
  observation?: "none" | "summary";
  snapshot?: "full" | "summary" | "none";
  id?: {
    rootItemId?: string | ((index: number, seed: PamWorklistSeed<TItem>) => string);
    childItemId?: (ctx: { parent: PamWorklistItem<TItem>; child: PamWorklistSeed<TItem>; index: number; ordinal: number }) => string;
  };
  hooks?: PamWorklistHooks<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput>;
}

export interface PamWorklistMetadata {
  version: 1;
  worklistId: string;
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: PamWorklistItemStatus;
  nodeRunId?: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  childItemIds?: string[];
  strategy?: PamWorklistStrategy;
  phase?: "frontier" | "running" | "completed" | "failed" | "skipped";
  profile?: string;
  profileNodeRunId?: string;
  summary?: string;
  metadata?: Json;
}

export interface PamWorklistIterationRecord<TAccumulator, TItem, TProgramInput, TProgramOutput> {
  loopKind: "pamWorklist";
  worklistId: string;
  iteration: number;
  nodeId?: string;
  nodeRunId?: string;
  itemId?: string;
  parentItemId?: string;
  depth?: number;
  ordinal?: number;
  status: PamWorklistItemStatus | PamWorklistStatus;
  done: boolean;
  item?: TItem;
  itemSummary?: string;
  programInput?: TProgramInput;
  result?: PamLoopProgramResult<TProgramOutput>;
  childItemIds?: string[];
  frontierSizeBefore: number;
  frontierSizeAfter: number;
  processedCount: number;
  skippedCount: number;
  failedCount: number;
  accumulator?: TAccumulator;
  contextHandleId?: string;
  sessionBindingId?: string;
  summary?: string;
  error?: string;
  metadata?: Json;
}

export interface PamWorklistResult<TAccumulator, TItem, TOutput> {
  programRunId: string;
  worklistId: string;
  status: PamWorklistStatus;
  processed: number;
  accumulator: TAccumulator;
  output: TOutput;
  frontier: Array<PamWorklistItem<TItem>>;
  running: Array<PamWorklistItem<TItem>>;
  completed: Array<PamWorklistItem<TItem>>;
  failed: Array<PamWorklistItem<TItem>>;
  skipped: Array<PamWorklistItem<TItem>>;
  history: Array<PamWorklistIterationRecord<TAccumulator, TItem, unknown, unknown>>;
  flowGraphRef?: string;
  checkpointIds: string[];
  observationIds: string[];
  error?: string;
}

export interface PamWorklistProjection<TItem = unknown> {
  worklistId: string;
  programRunId: string;
  status?: string;
  frontier: Array<PamWorklistItem<TItem>>;
  running: Array<PamWorklistItem<TItem>>;
  completed: Array<PamWorklistItem<TItem>>;
  failed: Array<PamWorklistItem<TItem>>;
  skipped: Array<PamWorklistItem<TItem>>;
  observations: string[];
  rootItemIds: string[];
  itemsById: Record<string, PamWorklistItem<TItem>>;
}

type Boundary = "input" | "accumulator" | "item" | "programInput" | "programOutput" | "output";
type WorklistTurn<TItem> = { kind: "item"; item: PamWorklistItem<TItem>; overDepth?: boolean; reason?: string; frontierSizeBefore: number } | { kind: "terminal"; status: PamWorklistStatus; reason?: string; frontierSizeBefore: number };
interface SchedulerState<TAccumulator, TItem> {
  initialized: boolean;
  accumulator: TAccumulator;
  itemsById: Record<string, PamWorklistItem<TItem>>;
  order: string[];
  processedCount: number;
  skippedCount: number;
  failedCount: number;
  checkpointIds: string[];
  observationIds: string[];
  status?: PamWorklistStatus;
  summary?: string;
  error?: string;
}

class PamWorklistSchemaValidationError extends Error {
  readonly status = "output_invalid" as const;
  constructor(readonly boundary: Boundary, readonly issues: string[]) {
    super(`${boundary} schema validation failed${issues.length ? `: ${issues.join("; ")}` : ""}`);
    this.name = "PamWorklistSchemaValidationError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function own(value: object, key: string): boolean { return Object.prototype.hasOwnProperty.call(value, key); }
function json<T>(value: T): T { return JSON.parse(JSON.stringify(value ?? null)) as T; }
function maybeJson(value: unknown): Json | undefined { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as Json; }
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function issueMessage(issue: unknown): string {
  if (!isRecord(issue)) return String(issue);
  const path = Array.isArray(issue.path) ? issue.path.length ? issue.path.join(".") : "$" : typeof issue.path === "string" ? issue.path : "$";
  return `${path}: ${String(issue.message ?? "invalid")}`;
}
function parseWithSchema<T>(schema: TypedSchema<T> | undefined, value: unknown, boundary: Boundary): T {
  if (!schema) return value as T;
  let parsed: unknown;
  try { parsed = schema.safeParse(value); }
  catch (error) { throw new PamWorklistSchemaValidationError(boundary, [message(error)]); }
  if (isRecord(parsed) && (parsed.success === true || parsed.ok === true)) {
    if (own(parsed, "data")) return parsed.data as T;
    if (own(parsed, "value")) return parsed.value as T;
    return value as T;
  }
  const issues = isRecord(parsed) ? ((parsed.issues as unknown[]) ?? (isRecord(parsed.error) ? parsed.error.issues as unknown[] : undefined) ?? []) : [];
  throw new PamWorklistSchemaValidationError(boundary, issues.map(issueMessage));
}
function normalizeProgramResult<T>(value: PamLoopProgramResult<T>): PamLoopProgramResult<T> {
  const status = value.status === "succeeded" || value.status === "failed" || value.status === "blocked" || value.status === "cancelled" || value.status === "paused" || value.status === "output_invalid" || value.status === "timeout" ? value.status : "failed";
  return { ...value, status };
}
const classifyFailureStatus = (error: unknown): Extract<PamWorklistItemStatus, "failed" | "output_invalid"> => error instanceof PamWorklistSchemaValidationError ? "output_invalid" : "failed";
function failedResult<T>(error: unknown): PamLoopProgramResult<T> {
  return { status: classifyFailureStatus(error), error: { kind: "exception", message: message(error), retryable: false } };
}
function unique(values: string[] | undefined): string[] | undefined {
  const out = [...new Set((values ?? []).filter(Boolean).map(String))];
  return out.length ? out : undefined;
}
function normalizeSeeds<TItem>(value: PamWorklistSeed<TItem> | Array<PamWorklistSeed<TItem>>): Array<PamWorklistSeed<TItem>> { return Array.isArray(value) ? value : [value]; }
function allItems<TAccumulator, TItem>(state: SchedulerState<TAccumulator, TItem>): Array<PamWorklistItem<TItem>> { return state.order.map(id => state.itemsById[id]).filter(Boolean); }
function pendingItems<TAccumulator, TItem>(state: SchedulerState<TAccumulator, TItem>): Array<PamWorklistItem<TItem>> { return allItems(state).filter(item => item.status === "pending"); }
function grouped<TAccumulator, TItem>(state: SchedulerState<TAccumulator, TItem>) {
  const items = allItems(state);
  return {
    frontier: items.filter(item => item.status === "pending"),
    running: items.filter(item => item.status === "running"),
    completed: items.filter(item => item.status === "completed"),
    failed: items.filter(item => item.status === "failed" || item.status === "blocked" || item.status === "cancelled" || item.status === "paused" || item.status === "output_invalid" || item.status === "timeout"),
    skipped: items.filter(item => item.status === "skipped")
  };
}
function selectPending<TItem>(items: Array<PamWorklistItem<TItem>>, strategy: PamWorklistStrategy): PamWorklistItem<TItem> | undefined { return strategy === "lifo" ? items.at(-1) : items[0]; }
function phaseForStatus(status: PamWorklistItemStatus): PamWorklistMetadata["phase"] { return status === "running" ? "running" : status === "completed" ? "completed" : status === "failed" || status === "blocked" || status === "cancelled" || status === "paused" || status === "output_invalid" || status === "timeout" ? "failed" : status === "skipped" ? "skipped" : "frontier"; }
function statusFromStep(status: PamLoopStepStatus): PamWorklistStatus { return status === "succeeded" ? "succeeded" : status; }
function deriveMaxTurns(maxItems: number, maxFanout: number | undefined): number { return Math.max(1, Math.min(100, maxItems + Math.max(1, maxItems) * Math.max(1, maxFanout ?? 1) + 2)); }
function normalizeReduction<TAccumulator>(value: PamWorklistAccumulatorReduction<TAccumulator> | TAccumulator | undefined, fallback: TAccumulator): PamWorklistAccumulatorReduction<TAccumulator> {
  if (value === undefined) return { accumulator: fallback };
  if (isRecord(value) && own(value, "accumulator")) return value as unknown as PamWorklistAccumulatorReduction<TAccumulator>;
  return { accumulator: value as TAccumulator };
}
function changed(before: unknown, after: unknown): boolean { try { return JSON.stringify(before) !== JSON.stringify(after); } catch { return true; } }

export function pamWorklistMetadata<TItem>(item: PamWorklistItem<TItem>, options: { strategy?: PamWorklistStrategy; profile?: string; status?: PamWorklistItemStatus; phase?: PamWorklistMetadata["phase"]; metadata?: Json } = {}): PamWorklistMetadata {
  const status = options.status ?? item.status;
  return {
    version: 1,
    worklistId: item.worklistId,
    itemId: item.itemId,
    parentItemId: item.parentItemId,
    depth: item.depth,
    ordinal: item.ordinal,
    status,
    nodeRunId: item.nodeRunId,
    contextHandleId: item.contextHandleId,
    sessionBindingId: item.sessionBindingId,
    childItemIds: item.childItemIds,
    strategy: options.strategy,
    phase: options.phase ?? phaseForStatus(status),
    profile: options.profile,
    profileNodeRunId: item.profileNodeRunId,
    summary: item.summary,
    metadata: options.metadata ?? item.metadata
  };
}

function itemContext<TInput, TAccumulator, TItem>(options: PamWorklistOptions<TInput, TAccumulator, TItem, any, any, any>, state: SchedulerState<TAccumulator, TItem>, input: TInput, worklistId: string, iteration: number, nodeId: string | undefined, nodeRunId: string | undefined, item: PamWorklistItem<TItem>): PamWorklistItemContext<TInput, TAccumulator, TItem> {
  const groups = grouped(state);
  return { flow: options.flow, input, programRunId: options.flow.flowId, worklistId, accumulator: state.accumulator, frontier: groups.frontier, completed: groups.completed, failed: groups.failed, skipped: groups.skipped, iteration, nodeId, nodeRunId, item };
}

function baseContext<TInput, TAccumulator, TItem>(options: PamWorklistOptions<TInput, TAccumulator, TItem, any, any, any>, state: SchedulerState<TAccumulator, TItem>, input: TInput, worklistId: string): PamWorklistBaseContext<TInput, TAccumulator, TItem> {
  const groups = grouped(state);
  return { flow: options.flow, input, programRunId: options.flow.flowId, worklistId, accumulator: state.accumulator, frontier: groups.frontier, completed: groups.completed, failed: groups.failed, skipped: groups.skipped };
}

export async function pamWorklist<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput, TOutput = TAccumulator>(options: PamWorklistOptions<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput, TOutput>): Promise<PamWorklistResult<TAccumulator, TItem, TOutput>> {
  const log = options.log ?? (options.flow as unknown as { executionLog?: PamExecutionLog }).executionLog;
  if (!log) throw new Error("pamWorklist requires a PamExecutionLog; pass options.log or use createFlow().");
  const service = new DurableWorklistService(log);
  const programRunId = options.flow.flowId;
  const worklistId = options.worklistId ?? `worklist-${randomUUID()}`;
  const strategy = options.strategy ?? "fifo";
  const failureMode = options.failureMode ?? "fail-fast";
  const depthLimitMode = options.depthLimitMode ?? "skip";
  const maxItems = Math.max(0, options.maxItems);
  const maxDepth = options.maxDepth === undefined ? undefined : Math.max(0, options.maxDepth);
  const maxFanout = options.maxFanout === undefined ? undefined : Math.max(0, options.maxFanout);
  const maxTurns = Math.max(1, options.maxTurns ?? deriveMaxTurns(maxItems, maxFanout));
  const snapshotMode = options.snapshot ?? "full";
  const input = parseWithSchema(options.schemas?.input, options.input, "input");

  const enqueueSeed = async (state: SchedulerState<TAccumulator, TItem>, seed: PamWorklistSeed<TItem>, index: number, parent?: PamWorklistItem<TItem>, nodeRunId?: string): Promise<PamWorklistItem<TItem>> => {
    const ordinal = seed.ordinal ?? index;
    const itemId = seed.itemId ?? (parent ? options.id?.childItemId?.({ parent, child: seed, index, ordinal }) ?? `${parent.itemId}.${index + 1}` : typeof options.id?.rootItemId === "function" ? options.id.rootItemId(index, seed) : options.id?.rootItemId ?? (index === 0 ? "root" : `root-${index + 1}`));
    const item = parseWithSchema(options.schemas?.item, seed.item, "item");
    const workItem: PamWorklistItem<TItem> = { worklistId, itemId, parentItemId: seed.parentItemId ?? parent?.itemId, depth: seed.depth ?? (parent ? parent.depth + 1 : 0), ordinal, status: "pending", item, summary: seed.summary, priority: seed.priority, metadata: seed.metadata };
    state.itemsById[itemId] = workItem;
    if (!state.order.includes(itemId)) state.order.push(itemId);
    await service.enqueueItem(programRunId, { worklistId, itemId, parentItemId: workItem.parentItemId, depth: workItem.depth, ordinal: workItem.ordinal, summary: workItem.summary, payload: maybeJson(workItem.item), priority: workItem.priority, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(workItem, { strategy, profile: options.profile }) }), nodeRunId });
    return workItem;
  };

  const initialize = async (state: SchedulerState<TAccumulator, TItem>, nodeRunId?: string): Promise<void> => {
    if (state.initialized) return;
    state.initialized = true;
    await service.createWorklist(programRunId, { worklistId, label: options.label, strategy, profile: options.profile, nodeRunId, metadata: maybeJson({ pamWorklist: { version: 1, worklistId, strategy, profile: options.profile } }) });
    const seeds = normalizeSeeds(await options.seed({ flow: options.flow, input, accumulator: state.accumulator, programRunId, worklistId }));
    for (let index = 0; index < seeds.length; index++) await enqueueSeed(state, seeds[index], index, undefined, nodeRunId);
  };

  const sideEffects = async (state: SchedulerState<TAccumulator, TItem>, item: PamWorklistItem<TItem>, status: PamWorklistItemStatus, summary: string | undefined, refs: { refs?: string[]; artifactRefs?: string[]; contextRefs?: string[]; rawOutputRefs?: string[]; checkpoint?: PamWorklistExpansion<TItem>["checkpoint"] }, beforeAccumulator: TAccumulator, nodeRunId?: string): Promise<void> => {
    const metadata = maybeJson({ pamWorklist: pamWorklistMetadata(item, { strategy, profile: options.profile, status, metadata: item.metadata }) });
    if (options.observation === "summary" && (summary || refs.refs?.length || refs.artifactRefs?.length || refs.contextRefs?.length || refs.rawOutputRefs?.length)) {
      const observation = await options.flow.observe({ nodeRunId, status: status === "completed" || status === "skipped" ? "ok" : "failed", summary, refs: unique(refs.refs), artifactRefs: unique(refs.artifactRefs), contextRefs: unique(refs.contextRefs), rawOutputRefs: unique(refs.rawOutputRefs), metadata });
      state.observationIds.push(observation.observationId);
    }
    const checkpointSpec = isRecord(refs.checkpoint) ? refs.checkpoint : undefined;
    const explicitCheckpoint = Boolean(refs.checkpoint);
    const configuredCheckpoint = options.checkpoint === "each-item" || (options.checkpoint === "on-change" && changed(beforeAccumulator, state.accumulator));
    if (explicitCheckpoint || configuredCheckpoint) {
      const checkpointId = await options.flow.checkpoint(checkpointSpec?.label ?? `${options.label ?? "pamWorklist"} ${item.itemId}`, checkpointSpec?.metadata ?? metadata, { nodeRunId, stateRef: checkpointSpec?.stateRef });
      state.checkpointIds.push(checkpointId);
    }
  };

  const loop = await pamLoop<TInput, SchedulerState<TAccumulator, TItem>, WorklistTurn<TItem>, TProgramInput | null, TProgramOutput | undefined, TOutput>({
    flow: options.flow,
    input,
    maxIterations: maxTurns,
    label: options.label ?? "pamWorklist",
    snapshot: snapshotMode,
    initialState: async () => ({ initialized: false, accumulator: parseWithSchema(options.schemas?.accumulator, await options.initialAccumulator({ flow: options.flow, input, programRunId, worklistId }), "accumulator"), itemsById: {}, order: [], processedCount: 0, skippedCount: 0, failedCount: 0, checkpointIds: [], observationIds: [] }),
    next: async ({ state, nodeRunId }) => {
      await initialize(state, nodeRunId);
      const pending = pendingItems(state);
      if (!pending.length) return { kind: "done", reason: "frontier empty", metadata: maybeJson({ pamWorklist: { version: 1, worklistId, status: state.status ?? "succeeded" } }) };
      const item = selectPending(pending, strategy)!;
      const overDepth = maxDepth !== undefined && item.depth > maxDepth;
      if (!overDepth && state.processedCount >= maxItems) return { kind: "item", item: { kind: "terminal", status: "exhausted", reason: "maxItems reached", frontierSizeBefore: pending.length }, itemId: `${worklistId}:exhausted`, summary: "maxItems reached", metadata: maybeJson({ pamWorklist: { version: 1, worklistId, status: "exhausted", frontierSize: pending.length } }) };
      return { kind: "item", item: { kind: "item", item, overDepth, reason: overDepth ? `depth ${item.depth} exceeds maxDepth ${maxDepth}` : undefined, frontierSizeBefore: pending.length }, itemId: item.itemId, summary: item.summary, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(item, { strategy, profile: options.profile }) }) };
    },
    map: async ({ item: turn, state, iteration, nodeId, nodeRunId }) => {
      if (turn.kind === "terminal" || turn.overDepth) return null;
      const ctx = itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, turn.item);
      return parseWithSchema(options.schemas?.programInput, await options.map(ctx), "programInput");
    },
    run: async ({ item: turn, state, programInput, iteration, nodeId, nodeRunId }) => {
      if (turn.kind === "terminal" || turn.overDepth) return { status: "succeeded", output: undefined };
      let current = state.itemsById[turn.item.itemId] ?? turn.item;
      try {
        const before = await options.hooks?.beforeItem?.(itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, current));
        if (before) {
          current = { ...current, ...before, status: "running", metadata: before.metadata ?? current.metadata };
          state.itemsById[current.itemId] = current;
        } else {
          current = { ...current, status: "running" };
          state.itemsById[current.itemId] = current;
        }
        await service.startItem(programRunId, { worklistId, itemId: current.itemId, nodeRunId, contextHandleId: current.contextHandleId, sessionBindingId: current.sessionBindingId, profileNodeRunId: current.profileNodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "running" }) }) });
        const result = normalizeProgramResult(await options.run({ ...itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, current), programInput: programInput as TProgramInput }));
        if (result.status === "succeeded") return { ...result, output: parseWithSchema(options.schemas?.programOutput, result.output, "programOutput") };
        return result;
      } catch (error) {
        return failedResult<TProgramOutput>(error);
      }
    },
    reduce: async ({ item: turn, state, result, programInput, iteration, nodeId, nodeRunId }): Promise<PamLoopReduction<SchedulerState<TAccumulator, TItem>>> => {
      if (turn.kind === "terminal") {
        state.status = turn.status;
        state.summary = turn.reason;
        return { state, done: true, status: turn.status, summary: turn.reason, metadata: maybeJson({ pamWorklist: { version: 1, worklistId, status: turn.status, reason: turn.reason } }) };
      }

      let current = state.itemsById[turn.item.itemId] ?? turn.item;
      const beforeAccumulator = state.accumulator;
      if (turn.overDepth) {
        const reason = turn.reason ?? "depth limit exceeded";
        if (depthLimitMode === "drop" || depthLimitMode === "skip") {
          current = { ...current, status: "skipped", error: reason, nodeRunId };
          state.itemsById[current.itemId] = current;
          state.skippedCount += 1;
          await service.skipItem(programRunId, { worklistId, itemId: current.itemId, reason, nodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "skipped" }) }) });
          await options.hooks?.onSkip?.({ ...itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, current), reason });
          await sideEffects(state, current, "skipped", reason, {}, beforeAccumulator, nodeRunId);
          const remaining = pendingItems(state).length;
          const done = remaining === 0;
          if (done) state.status = "succeeded";
          return { state, done, status: "succeeded", summary: reason, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "skipped" }) }) };
        }
        current = { ...current, status: "failed", error: reason, nodeRunId };
        state.itemsById[current.itemId] = current;
        state.failedCount += 1;
        state.status = "failed";
        await service.failItem(programRunId, { worklistId, itemId: current.itemId, error: reason, status: "failed", nodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "failed" }) }) });
        await sideEffects(state, current, "failed", reason, {}, beforeAccumulator, nodeRunId);
        return { state, done: true, status: "failed", summary: reason, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "failed" }) }) };
      }

      if (result.status !== "succeeded") {
        const error = result.error?.message ?? result.status;
        current = { ...current, status: result.status as PamWorklistItemStatus, error, nodeRunId };
        state.itemsById[current.itemId] = current;
        state.failedCount += 1;
        await service.failItem(programRunId, { worklistId, itemId: current.itemId, error, status: current.status === "pending" || current.status === "running" || current.status === "completed" || current.status === "skipped" ? "failed" : current.status, nodeRunId, refs: result.refs, artifactRefs: result.artifactRefs, contextRefs: result.contextRefs, rawOutputRefs: result.rawOutputRefs, contextHandleId: current.contextHandleId, sessionBindingId: current.sessionBindingId, profileNodeRunId: current.profileNodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: current.status }) }) });
        const expansion: PamWorklistExpansion<TItem> = { status: current.status, summary: error, refs: result.refs, artifactRefs: result.artifactRefs, contextRefs: result.contextRefs, rawOutputRefs: result.rawOutputRefs };
        await options.hooks?.afterItem?.({ ...itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, current), programInput: programInput as TProgramInput, result: result as PamLoopProgramResult<TProgramOutput>, expansion, children: [], finalItem: current });
        await sideEffects(state, current, current.status, error, expansion, beforeAccumulator, nodeRunId);
        const status = statusFromStep(result.status);
        const done = failureMode === "fail-fast" || pendingItems(state).length === 0;
        if (done) state.status = failureMode === "fail-fast" ? status : "succeeded";
        return { state, done, status: failureMode === "fail-fast" ? status : "succeeded", summary: error, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: current.status }) }) };
      }

      const runCtx = { ...itemContext(options, state, input, worklistId, iteration, nodeId, nodeRunId, current), programInput: programInput as TProgramInput, result: result as PamLoopProgramResult<TProgramOutput> };
      const expansion = await options.expand(runCtx);
      const rawChildren = (expansion.children ?? []).slice(0, maxFanout ?? expansion.children?.length ?? 0);
      const childItems: Array<PamWorklistItem<TItem>> = [];
      const childItemIds: string[] = [];
      for (let index = 0; index < rawChildren.length; index++) {
        const seed = rawChildren[index];
        const ordinal = seed.ordinal ?? index;
        const itemId = seed.itemId ?? options.id?.childItemId?.({ parent: current, child: seed, index, ordinal }) ?? `${current.itemId}.${index + 1}`;
        childItemIds.push(itemId);
      }
      current = { ...current, status: expansion.status && expansion.status !== "pending" && expansion.status !== "running" ? expansion.status : "completed", summary: expansion.summary ?? current.summary, nodeRunId, childItemIds, refs: unique([...(current.refs ?? []), ...(result.refs ?? []), ...(expansion.refs ?? [])]), artifactRefs: unique([...(result.artifactRefs ?? []), ...(expansion.artifactRefs ?? [])]), contextRefs: unique([...(result.contextRefs ?? []), ...(expansion.contextRefs ?? [])]), rawOutputRefs: unique([...(result.rawOutputRefs ?? []), ...(expansion.rawOutputRefs ?? [])]), metadata: expansion.metadata ?? current.metadata };
      state.itemsById[current.itemId] = current;
      state.processedCount += 1;
      if (current.status === "failed" || current.status === "blocked" || current.status === "cancelled" || current.status === "paused" || current.status === "output_invalid" || current.status === "timeout") state.failedCount += 1;
      if (current.status === "skipped") state.skippedCount += 1;

      if (current.status === "skipped") await service.skipItem(programRunId, { worklistId, itemId: current.itemId, reason: expansion.summary ?? "skipped", nodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "skipped" }) }) });
      else if (current.status !== "completed") await service.failItem(programRunId, { worklistId, itemId: current.itemId, error: expansion.summary ?? current.status, status: current.status as Exclude<PamWorklistItemStatus, "pending" | "running" | "completed" | "skipped">, nodeRunId, refs: current.refs, artifactRefs: current.artifactRefs, contextRefs: current.contextRefs, rawOutputRefs: current.rawOutputRefs, contextHandleId: current.contextHandleId, sessionBindingId: current.sessionBindingId, profileNodeRunId: current.profileNodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: current.status }) }) });
      else await service.completeItem(programRunId, { worklistId, itemId: current.itemId, childItemIds, summary: current.summary, refs: current.refs, artifactRefs: current.artifactRefs, contextRefs: current.contextRefs, rawOutputRefs: current.rawOutputRefs, contextHandleId: current.contextHandleId, sessionBindingId: current.sessionBindingId, profileNodeRunId: current.profileNodeRunId, nodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: "completed" }) }) });

      for (let index = 0; index < rawChildren.length; index++) childItems.push(await enqueueSeed(state, { ...rawChildren[index], itemId: childItemIds[index], parentItemId: current.itemId, depth: rawChildren[index].depth ?? current.depth + 1 }, index, current, nodeRunId));
      await options.hooks?.afterItem?.({ ...runCtx, expansion, children: childItems, finalItem: current });
      let reducer: PamWorklistAccumulatorReduction<TAccumulator>;
      try {
        reducer = normalizeReduction(await options.reduce?.({ ...runCtx, expansion, children: childItems }), state.accumulator);
        state.accumulator = parseWithSchema(options.schemas?.accumulator, reducer.accumulator, "accumulator");
      } catch (error) {
        const status = classifyFailureStatus(error);
        const errorMessage = message(error);
        const previousStatus = current.status;
        current = { ...current, status, error: errorMessage, nodeRunId };
        state.itemsById[current.itemId] = current;
        if (!(previousStatus === "failed" || previousStatus === "blocked" || previousStatus === "cancelled" || previousStatus === "paused" || previousStatus === "output_invalid" || previousStatus === "timeout")) state.failedCount += 1;
        await service.failItem(programRunId, { worklistId, itemId: current.itemId, error: errorMessage, status, nodeRunId, refs: current.refs, artifactRefs: current.artifactRefs, contextRefs: current.contextRefs, rawOutputRefs: current.rawOutputRefs, contextHandleId: current.contextHandleId, sessionBindingId: current.sessionBindingId, profileNodeRunId: current.profileNodeRunId, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status }) }) });
        await sideEffects(state, current, status, errorMessage, { refs: unique([...(expansion.refs ?? []), ...(result.refs ?? [])]), artifactRefs: unique([...(expansion.artifactRefs ?? []), ...(result.artifactRefs ?? [])]), contextRefs: unique([...(expansion.contextRefs ?? []), ...(result.contextRefs ?? [])]), rawOutputRefs: unique([...(expansion.rawOutputRefs ?? []), ...(result.rawOutputRefs ?? [])]), checkpoint: expansion.checkpoint }, beforeAccumulator, nodeRunId);
        const done = failureMode === "fail-fast" || pendingItems(state).length === 0;
        if (done) state.status = failureMode === "fail-fast" ? status : "succeeded";
        return { state, done, status: failureMode === "fail-fast" ? status : "succeeded", summary: errorMessage, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status }) }) };
      }
      await sideEffects(state, current, current.status, reducer.summary ?? expansion.summary ?? current.summary, { refs: unique([...(reducer.refs ?? []), ...(expansion.refs ?? []), ...(result.refs ?? [])]), artifactRefs: unique([...(reducer.artifactRefs ?? []), ...(expansion.artifactRefs ?? []), ...(result.artifactRefs ?? [])]), contextRefs: unique([...(reducer.contextRefs ?? []), ...(expansion.contextRefs ?? []), ...(result.contextRefs ?? [])]), rawOutputRefs: unique([...(reducer.rawOutputRefs ?? []), ...(expansion.rawOutputRefs ?? []), ...(result.rawOutputRefs ?? [])]), checkpoint: expansion.checkpoint }, beforeAccumulator, nodeRunId);

      const remaining = pendingItems(state).length;
      let done = Boolean(reducer.done);
      let status: PamWorklistStatus = reducer.status ?? "succeeded";
      if (!done && failureMode === "fail-fast" && state.failedCount > 0) { done = true; status = "failed"; }
      if (!done && state.processedCount >= maxItems && remaining > 0) { done = true; status = "exhausted"; }
      if (!done && remaining === 0) { done = true; status = "succeeded"; }
      if (done) state.status = status;
      state.summary = reducer.summary ?? expansion.summary ?? current.summary;
      return { state, done, status, summary: state.summary, refs: reducer.refs, artifactRefs: reducer.artifactRefs, contextRefs: reducer.contextRefs, rawOutputRefs: reducer.rawOutputRefs, metadata: maybeJson({ pamWorklist: pamWorklistMetadata(current, { strategy, profile: options.profile, status: current.status }) }) };
    },
    finalize: async ({ state }) => parseWithSchema(options.schemas?.output, options.finalize ? await options.finalize(baseContext(options, state, input, worklistId)) : state.accumulator as unknown as TOutput, "output"),
    checkpoint: "none",
    observation: "none"
  });

  const state = loop.state;
  const groups = grouped(state);
  const status = (loop.status !== "succeeded" ? loop.status : state.status ?? "succeeded") as PamWorklistStatus;
  const history = loop.history.map(record => worklistRecordFromLoopRecord<TAccumulator, TItem, TProgramInput, TProgramOutput>(record as PamLoopIterationRecord<SchedulerState<TAccumulator, TItem>, WorklistTurn<TItem>, TProgramInput | null, TProgramOutput | undefined>, worklistId));
  return { programRunId, worklistId, status, processed: state.processedCount, accumulator: state.accumulator, output: loop.output, frontier: groups.frontier, running: groups.running, completed: groups.completed, failed: groups.failed, skipped: groups.skipped, history, flowGraphRef: loop.flowGraphRef, checkpointIds: state.checkpointIds, observationIds: state.observationIds, error: loop.error ?? state.error };
}

function worklistRecordFromLoopRecord<TAccumulator, TItem, TProgramInput, TProgramOutput>(record: PamLoopIterationRecord<SchedulerState<TAccumulator, TItem>, WorklistTurn<TItem>, TProgramInput | null, TProgramOutput | undefined>, worklistId: string): PamWorklistIterationRecord<TAccumulator, TItem, TProgramInput, TProgramOutput> {
  const turn = record.item;
  const item = turn?.kind === "item" ? turn.item : undefined;
  const state = record.state;
  const finalItem = item ? state?.itemsById[item.itemId] ?? item : undefined;
  return {
    loopKind: "pamWorklist",
    worklistId,
    iteration: record.iteration,
    nodeId: record.nodeId,
    nodeRunId: record.nodeRunId,
    itemId: finalItem?.itemId ?? record.itemId,
    parentItemId: finalItem?.parentItemId,
    depth: finalItem?.depth,
    ordinal: finalItem?.ordinal,
    status: (finalItem?.status ?? record.status) as PamWorklistItemStatus | PamWorklistStatus,
    done: record.done,
    item: finalItem?.item,
    itemSummary: finalItem?.summary ?? record.itemSummary,
    programInput: record.programInput === null ? undefined : record.programInput as TProgramInput | undefined,
    result: record.result as PamLoopProgramResult<TProgramOutput> | undefined,
    childItemIds: finalItem?.childItemIds,
    frontierSizeBefore: turn?.frontierSizeBefore ?? 0,
    frontierSizeAfter: state ? pendingItems(state).length : 0,
    processedCount: state?.processedCount ?? 0,
    skippedCount: state?.skippedCount ?? 0,
    failedCount: state?.failedCount ?? 0,
    accumulator: state?.accumulator,
    contextHandleId: finalItem?.contextHandleId,
    sessionBindingId: finalItem?.sessionBindingId,
    summary: record.summary,
    error: record.error,
    metadata: record.metadata
  };
}

function toPublicItem<TItem>(item: WorklistItemProjection, contexts: ContextHandleProjection[], sessions: AgentSessionBindingProjection[]): PamWorklistItem<TItem> {
  const nodeIds = [item.nodeRunId, item.profileNodeRunId].filter(Boolean) as string[];
  const contextHandleId = item.contextHandleId ?? contexts.find(handle => nodeIds.includes(handle.nodeRunId ?? ""))?.handleId;
  const sessionBindingId = item.sessionBindingId ?? sessions.find(binding => nodeIds.includes(binding.nodeRunId ?? ""))?.bindingId;
  return { worklistId: item.worklistId, itemId: item.itemId, parentItemId: item.parentItemId, depth: item.depth, ordinal: item.ordinal, status: item.status as PamWorklistItemStatus, item: item.payload as TItem, summary: item.summary, priority: item.priority, nodeRunId: item.nodeRunId, profileNodeRunId: item.profileNodeRunId, contextHandleId, sessionBindingId, childItemIds: item.childItemIds, refs: item.refs, artifactRefs: item.artifactRefs, contextRefs: item.contextRefs, rawOutputRefs: item.rawOutputRefs, error: item.error, metadata: item.metadata };
}

export function projectPamWorklist<TItem = unknown>(index: DurableExecutionIndex, worklistId: string, programRunId?: string): PamWorklistProjection<TItem> {
  const worklist = index.worklistsById.get(worklistId);
  const runId = programRunId ?? worklist?.programRunId ?? "";
  const kernelItems = [...index.worklistItemsById.values()].filter(item => item.worklistId === worklistId && (!runId || item.programRunId === runId)).sort((a, b) => a.enqueuedAt.localeCompare(b.enqueuedAt) || a.depth - b.depth || a.ordinal - b.ordinal || a.itemId.localeCompare(b.itemId));
  const contexts = runId ? index.contextHandlesByRun.get(runId) ?? [] : [];
  const sessions = runId ? index.sessionBindingsByRun.get(runId) ?? [] : [];
  const items = kernelItems.map(item => toPublicItem<TItem>(item, contexts, sessions));
  const itemsById = Object.fromEntries(items.map(item => [item.itemId, item]));
  const observations = [...index.observationsById.values()].filter(observation => {
    const metadata = observation.metadata && typeof observation.metadata === "object" ? observation.metadata as Record<string, any> : undefined;
    return metadata?.pamWorklist?.worklistId === worklistId && (!runId || observation.programRunId === runId);
  }).map(observation => observation.observationId);
  return {
    worklistId,
    programRunId: runId,
    status: worklist?.status,
    frontier: items.filter(item => item.status === "pending"),
    running: items.filter(item => item.status === "running"),
    completed: items.filter(item => item.status === "completed"),
    failed: items.filter(item => item.status === "failed" || item.status === "blocked" || item.status === "cancelled" || item.status === "paused" || item.status === "output_invalid" || item.status === "timeout"),
    skipped: items.filter(item => item.status === "skipped"),
    observations,
    rootItemIds: worklist?.rootItemIds ?? items.filter(item => !item.parentItemId).map(item => item.itemId),
    itemsById
  };
}

export async function projectPamWorklistFromLog<TItem = unknown>(log: PamExecutionLog, worklistId: string, programRunId?: string): Promise<PamWorklistProjection<TItem>> {
  return projectPamWorklist<TItem>(buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })), worklistId, programRunId);
}
