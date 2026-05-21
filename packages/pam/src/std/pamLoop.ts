import type {
  FlowCallOptions,
  FlowCallResult,
  FlowRuntime,
  LoopIterationContext
} from "../flow";
import type { TypedSchema } from "../sdk/schema";
import type { Json } from "../types";

export type PamLoopStatus = "succeeded" | "exhausted" | "failed" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";
export type PamLoopStepStatus = "succeeded" | "failed" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";

export type PamLoopNext<TWorkItem> =
  | { kind: "item"; item: TWorkItem; itemId?: string; summary?: string; metadata?: Json }
  | { kind: "done"; reason?: string; metadata?: Json };

export interface PamLoopProgramError { kind?: string; message: string; retryable?: boolean }

export interface PamLoopProgramResult<TProgramOutput> {
  status: PamLoopStepStatus;
  output?: TProgramOutput;
  error?: PamLoopProgramError;
  invocationId?: string;
  runId?: string;
  taskId?: string;
  programRunId?: string;
  flowGraphRef?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  raw?: unknown;
}

export interface PamLoopReduction<TState> {
  state: TState;
  done?: boolean;
  status?: PamLoopStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
  checkpoint?: boolean | { label?: string; stateRef?: string; metadata?: Json };
}

export interface PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput> {
  loopKind: "pamLoop";
  iteration: number;
  nodeId?: string;
  nodeRunId?: string;
  itemId?: string;
  itemSummary?: string;
  item?: TWorkItem;
  programInput?: TProgramInput;
  result?: PamLoopProgramResult<TProgramOutput>;
  reduction?: Omit<PamLoopReduction<TState>, "state">;
  state?: TState;
  status: PamLoopStatus | PamLoopStepStatus;
  done: boolean;
  summary?: string;
  error?: string;
  metadata?: Json;
}

export interface PamLoopResult<TState, TOutput> {
  programRunId: string;
  status: PamLoopStatus;
  iterations: number;
  state: TState;
  output: TOutput;
  history: Array<PamLoopIterationRecord<TState, unknown, unknown, unknown>>;
  flowGraphRef?: string;
  checkpointIds: string[];
  observationIds: string[];
  error?: string;
}

export interface PamLoopBaseContext<TInput> {
  flow: FlowRuntime;
  input: TInput;
  programRunId: string;
  label?: string;
}

export interface PamLoopStartContext<TInput> extends PamLoopBaseContext<TInput> {}

export interface PamLoopStateContext<TInput, TState> extends PamLoopBaseContext<TInput> {
  state: TState;
  iteration: number;
  history: ReadonlyArray<PamLoopIterationRecord<any, any, any, any>>;
  previous?: PamLoopIterationRecord<any, any, any, any>;
  nodeId?: string;
  nodeRunId?: string;
}

export interface PamLoopMapContext<TInput, TState, TWorkItem> extends PamLoopStateContext<TInput, TState> {
  item: TWorkItem;
  itemId?: string;
  itemSummary?: string;
  itemMetadata?: Json;
}

export interface PamLoopRunContext<TInput, TState, TWorkItem, TProgramInput> extends PamLoopMapContext<TInput, TState, TWorkItem> {
  programInput: TProgramInput;
}

export interface PamLoopReduceContext<TInput, TState, TWorkItem, TProgramInput, TProgramOutput> extends PamLoopRunContext<TInput, TState, TWorkItem, TProgramInput> {
  result: PamLoopProgramResult<TProgramOutput>;
}

export type PamLoopRunner<TProgramInput, TProgramOutput> = (ctx: PamLoopRunContext<any, any, any, TProgramInput>) => PamLoopProgramResult<TProgramOutput> | Promise<PamLoopProgramResult<TProgramOutput>>;

export interface PamLoopOptions<TInput, TState, TWorkItem, TProgramInput, TProgramOutput, TOutput = TState> {
  flow: FlowRuntime;
  input: TInput;
  maxIterations: number;
  schemas?: {
    input?: TypedSchema<TInput>;
    state?: TypedSchema<TState>;
    workItem?: TypedSchema<TWorkItem>;
    programInput?: TypedSchema<TProgramInput>;
    programOutput?: TypedSchema<TProgramOutput>;
    output?: TypedSchema<TOutput>;
  };
  initialState(ctx: PamLoopStartContext<TInput>): TState | Promise<TState>;
  next(ctx: PamLoopStateContext<TInput, TState>): PamLoopNext<TWorkItem> | Promise<PamLoopNext<TWorkItem>>;
  map(ctx: PamLoopMapContext<TInput, TState, TWorkItem>): TProgramInput | Promise<TProgramInput>;
  run(ctx: PamLoopRunContext<TInput, TState, TWorkItem, TProgramInput>): PamLoopProgramResult<TProgramOutput> | Promise<PamLoopProgramResult<TProgramOutput>>;
  reduce(ctx: PamLoopReduceContext<TInput, TState, TWorkItem, TProgramInput, TProgramOutput>): PamLoopReduction<TState> | TState | Promise<PamLoopReduction<TState> | TState>;
  until?(ctx: PamLoopStateContext<TInput, TState>): boolean | Promise<boolean>;
  finalize?(ctx: PamLoopStateContext<TInput, TState>): TOutput | Promise<TOutput>;
  checkpoint?: "none" | "each-iteration" | "on-change";
  observation?: "none" | "summary";
  snapshot?: "full" | "summary" | "none";
  label?: string;
}

type Boundary = "input" | "state" | "workItem" | "programInput" | "programOutput" | "output";

class PamLoopSchemaValidationError extends Error {
  readonly status = "output_invalid" as const;
  constructor(readonly boundary: Boundary, readonly issues: string[]) {
    super(`${boundary} schema validation failed${issues.length ? `: ${issues.join("; ")}` : ""}`);
    this.name = "PamLoopSchemaValidationError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function json<T>(value: T): T { return JSON.parse(JSON.stringify(value ?? null)) as T; }
function own(value: object, key: string): boolean { return Object.prototype.hasOwnProperty.call(value, key); }
function list(value: unknown): string[] | undefined { return Array.isArray(value) ? value.filter(Boolean).map(String) : undefined; }
function dedupe(values: string[] | undefined): string[] | undefined { const out = [...new Set((values ?? []).filter(Boolean))]; return out.length ? out : undefined; }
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
  catch (error) { throw new PamLoopSchemaValidationError(boundary, [message(error)]); }
  if (isRecord(parsed) && (parsed.success === true || parsed.ok === true)) {
    if (own(parsed, "data")) return parsed.data as T;
    if (own(parsed, "value")) return parsed.value as T;
    return value as T;
  }
  const issues = isRecord(parsed) ? ((parsed.issues as unknown[]) ?? (isRecord(parsed.error) ? parsed.error.issues as unknown[] : undefined) ?? []) : [];
  throw new PamLoopSchemaValidationError(boundary, issues.map(issueMessage));
}
function loopError(error: unknown): { status: PamLoopStatus; error: string } {
  if (error instanceof PamLoopSchemaValidationError) return { status: "output_invalid", error: error.message };
  return { status: "failed", error: message(error) };
}
function normalizeStepStatus(status: unknown): PamLoopStepStatus {
  return status === "succeeded" || status === "failed" || status === "blocked" || status === "cancelled" || status === "paused" || status === "output_invalid" || status === "timeout" ? status : "failed";
}
function normalizeProgramResult<T>(value: unknown): PamLoopProgramResult<T> {
  if (isRecord(value) && typeof value.status === "string") {
    const aggregateOutput = own(value, "output") ? value.output : (own(value, "steps") || own(value, "results") || own(value, "flowGraphRef") ? value : undefined);
    return {
      ...(value as Record<string, unknown>),
      status: normalizeStepStatus(value.status),
      output: aggregateOutput as T | undefined,
      error: isRecord(value.error) ? { kind: typeof value.error.kind === "string" ? value.error.kind : undefined, message: String(value.error.message ?? value.status), retryable: typeof value.error.retryable === "boolean" ? value.error.retryable : undefined } : undefined,
      flowGraphRef: typeof value.flowGraphRef === "string" ? value.flowGraphRef : undefined,
      refs: list(value.refs),
      artifactRefs: list(value.artifactRefs),
      contextRefs: list(value.contextRefs),
      rawOutputRefs: list(value.rawOutputRefs)
    } as PamLoopProgramResult<T>;
  }
  return { status: "succeeded", output: value as T, raw: value };
}
function failedProgramResult<T>(error: unknown): PamLoopProgramResult<T> { return { status: "failed", error: { kind: "exception", message: message(error), retryable: false } }; }
function normalizeReduction<TState>(value: PamLoopReduction<TState> | TState): PamLoopReduction<TState> {
  if (isRecord(value) && own(value, "state")) return value as unknown as PamLoopReduction<TState>;
  return { state: value as TState };
}
function omitState<TState>(reduction: PamLoopReduction<TState>): Omit<PamLoopReduction<TState>, "state"> {
  const { state: _state, ...rest } = reduction;
  return rest;
}
function snapshot<T>(value: T, mode: "full" | "summary" | "none" | undefined): T | undefined { return mode === "full" ? json(value) : undefined; }
function changed(before: unknown, after: unknown): boolean {
  try { return JSON.stringify(before) !== JSON.stringify(after); }
  catch { return true; }
}

export async function pamLoop<TInput, TState, TWorkItem, TProgramInput, TProgramOutput, TOutput = TState>(options: PamLoopOptions<TInput, TState, TWorkItem, TProgramInput, TProgramOutput, TOutput>): Promise<PamLoopResult<TState, TOutput>> {
  const programRunId = options.flow.flowId;
  const checkpointIds: string[] = [];
  const observationIds: string[] = [];
  const snapshotMode = options.snapshot ?? "summary";
  let input = options.input;
  let state: TState;
  let preflightError: { status: PamLoopStatus; error: string } | undefined;

  try {
    input = parseWithSchema(options.schemas?.input, options.input, "input");
    state = parseWithSchema(options.schemas?.state, await options.initialState({ flow: options.flow, input, programRunId, label: options.label }), "state");
  } catch (error) {
    preflightError = loopError(error);
  }

  const stateContext = (iteration: LoopIterationContext<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>): PamLoopStateContext<TInput, TState> => ({
    flow: options.flow,
    input,
    programRunId,
    label: options.label,
    state,
    iteration: iteration.index,
    history: iteration.history,
    previous: iteration.previous,
    nodeId: iteration.nodeId,
    nodeRunId: iteration.nodeRunId
  });

  let finalOutput: TOutput | undefined;
  let finalOutputComputed = false;

  const terminalRecord = (iteration: LoopIterationContext<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>, status: PamLoopStatus, summary?: string, error?: string, metadata?: Json): PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput> => ({
    loopKind: "pamLoop",
    iteration: iteration.index,
    nodeId: iteration.nodeId,
    nodeRunId: iteration.nodeRunId,
    status,
    done: true,
    summary,
    error,
    metadata,
    state: state === undefined ? undefined : snapshot(state, snapshotMode)
  });

  const computeFinalOutput = async (iteration: LoopIterationContext<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>, history: Array<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>): Promise<{ ok: true } | { ok: false; status: PamLoopStatus; error: string }> => {
    try {
      finalOutput = parseWithSchema(options.schemas?.output, options.finalize ? await options.finalize({ flow: options.flow, input, programRunId, label: options.label, state, iteration: history.length, history, previous: history.at(-1), nodeId: iteration.nodeId, nodeRunId: iteration.nodeRunId }) : state as unknown as TOutput, "output");
      finalOutputComputed = true;
      return { ok: true };
    } catch (error) {
      const failure = loopError(error);
      finalOutput = undefined;
      finalOutputComputed = true;
      return { ok: false, status: failure.status, error: failure.error };
    }
  };

  const finalizeTerminalRecord = async (iteration: LoopIterationContext<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>, record: PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>): Promise<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>> => {
    if (record.status !== "succeeded") return record;
    const finalized = await computeFinalOutput(iteration, [...iteration.history, record]);
    if (finalized.ok === true) return record;
    return { ...record, status: finalized.status, done: true, summary: record.summary, error: finalized.error };
  };

  const recordSideEffects = async (record: PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>, reduction: PamLoopReduction<TState>, beforeState: TState): Promise<void> => {
    const refs = dedupe([...(reduction.refs ?? []), ...(record.result?.refs ?? [])]);
    const artifactRefs = dedupe([...(reduction.artifactRefs ?? []), ...(record.result?.artifactRefs ?? [])]);
    const contextRefs = dedupe([...(reduction.contextRefs ?? []), ...(record.result?.contextRefs ?? [])]);
    const rawOutputRefs = dedupe([...(reduction.rawOutputRefs ?? []), ...(record.result?.rawOutputRefs ?? [])]);
    if (options.observation === "summary" && (record.summary || refs?.length || artifactRefs?.length || contextRefs?.length || rawOutputRefs?.length)) {
      const observation = await options.flow.observe({
        nodeRunId: record.nodeRunId,
        status: record.status === "succeeded" ? "ok" : "failed",
        summary: record.summary,
        refs,
        artifactRefs,
        contextRefs,
        rawOutputRefs,
        metadata: json({ loopKind: "pamLoop", label: options.label, iteration: record.iteration, itemId: record.itemId, status: record.status, done: record.done, reduction: reduction.metadata })
      });
      observationIds.push(observation.observationId);
    }

    const checkpointSpec = isRecord(reduction.checkpoint) ? reduction.checkpoint : undefined;
    const explicitCheckpoint = Boolean(reduction.checkpoint);
    const configuredCheckpoint = options.checkpoint === "each-iteration" || (options.checkpoint === "on-change" && changed(beforeState, state));
    if (explicitCheckpoint || configuredCheckpoint) {
      const checkpointId = await options.flow.checkpoint(
        checkpointSpec?.label ?? `${options.label ?? "pamLoop"} iteration ${record.iteration}`,
        checkpointSpec?.metadata ?? json({ loopKind: "pamLoop", label: options.label, iteration: record.iteration, itemId: record.itemId, status: record.status, done: record.done }),
        { nodeRunId: record.nodeRunId, stateRef: checkpointSpec?.stateRef }
      );
      checkpointIds.push(checkpointId);
    }
  };

  const loop = await options.flow.loop<PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>>({
    maxIterations: preflightError ? 1 : options.maxIterations,
    loopKind: "pamLoop",
    body: async iteration => {
      if (preflightError) return terminalRecord(iteration, preflightError.status, undefined, preflightError.error);
      try {
        const base = stateContext(iteration);
        if (await options.until?.(base)) return finalizeTerminalRecord(iteration, terminalRecord(iteration, "succeeded", "until condition met"));
        const next = await options.next(base);
        if (next.kind === "done") return finalizeTerminalRecord(iteration, terminalRecord(iteration, "succeeded", next.reason, undefined, next.metadata));

        const item = parseWithSchema(options.schemas?.workItem, next.item, "workItem");
        const mapContext: PamLoopMapContext<TInput, TState, TWorkItem> = { ...base, item, itemId: next.itemId, itemSummary: next.summary, itemMetadata: next.metadata };
        const programInput = parseWithSchema(options.schemas?.programInput, await options.map(mapContext), "programInput");
        const runContext: PamLoopRunContext<TInput, TState, TWorkItem, TProgramInput> = { ...mapContext, programInput };
        let result: PamLoopProgramResult<TProgramOutput>;
        try { result = normalizeProgramResult<TProgramOutput>(await options.run(runContext)); }
        catch (error) { result = failedProgramResult<TProgramOutput>(error); }
        if (result.status === "succeeded") result = { ...result, output: parseWithSchema(options.schemas?.programOutput, result.output, "programOutput") };

        const beforeState = state;
        const reduction = normalizeReduction<TState>(await options.reduce({ ...runContext, result }));
        state = parseWithSchema(options.schemas?.state, reduction.state, "state");
        const status: PamLoopStatus = reduction.status ?? (result.status === "succeeded" ? "succeeded" : result.status);
        const record: PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput> = {
          loopKind: "pamLoop",
          iteration: iteration.index,
          nodeId: iteration.nodeId,
          nodeRunId: iteration.nodeRunId,
          itemId: next.itemId,
          itemSummary: next.summary,
          item: snapshot(item, snapshotMode),
          programInput: snapshot(programInput, snapshotMode),
          result,
          reduction: omitState(reduction),
          state: snapshot(state, snapshotMode),
          status,
          done: Boolean(reduction.done || status !== "succeeded"),
          summary: reduction.summary ?? next.summary ?? result.error?.message,
          metadata: next.metadata
        };
        if (!record.done && await options.until?.({ ...stateContext(iteration), state, history: [...iteration.history, record], previous: record })) {
          record.done = true;
          record.summary ??= "until condition met";
        }
        const finalizedRecord = record.done || iteration.index + 1 >= options.maxIterations ? await finalizeTerminalRecord(iteration, record) : record;
        await recordSideEffects(finalizedRecord, reduction, beforeState);
        return finalizedRecord;
      } catch (error) {
        const failure = loopError(error);
        return terminalRecord(iteration, failure.status, undefined, failure.error);
      }
    },
    until: record => record.done || record.status !== "succeeded"
  });

  let status: PamLoopStatus = loop.status === "succeeded" ? (loop.last?.status as PamLoopStatus | undefined) ?? "succeeded" : loop.status;
  let finalError = loop.last?.error;
  if (!finalOutputComputed) {
    try {
      finalOutput = parseWithSchema(options.schemas?.output, options.finalize ? await options.finalize({ flow: options.flow, input, programRunId, label: options.label, state, iteration: loop.iterations, history: loop.history, previous: loop.last }) : state as unknown as TOutput, "output");
    } catch (error) {
      const failure = loopError(error);
      status = failure.status;
      finalError = failure.error;
      finalOutput = undefined;
    }
  }

  return {
    programRunId,
    status,
    iterations: loop.iterations,
    state,
    output: finalOutput as TOutput,
    history: loop.history as Array<PamLoopIterationRecord<TState, unknown, unknown, unknown>>,
    flowGraphRef: loop.flowGraphRef,
    checkpointIds,
    observationIds,
    error: finalError
  };
}

export function pamLoopAgentRunner<TProgramInput, TProgramOutput>(agentId: string, options?: FlowCallOptions): PamLoopRunner<TProgramInput, TProgramOutput> {
  return async ctx => {
    const result = await ctx.flow.call<TProgramOutput>(agentId, ctx.programInput, options).run();
    return flowCallToProgramResult(result);
  };
}

export function pamLoopFlowRunner<TProgramInput, TProgramOutput>(run: (ctx: PamLoopRunContext<any, any, any, TProgramInput>) => Promise<TProgramOutput | PamLoopProgramResult<TProgramOutput>> | TProgramOutput | PamLoopProgramResult<TProgramOutput>): PamLoopRunner<TProgramInput, TProgramOutput> {
  return async ctx => normalizeProgramResult<TProgramOutput>(await run(ctx));
}

function flowCallToProgramResult<TOutput>(result: FlowCallResult<TOutput>): PamLoopProgramResult<TOutput> {
  return {
    status: normalizeStepStatus(result.status),
    output: result.output,
    error: result.error,
    invocationId: result.invocationId,
    runId: result.runId,
    taskId: result.taskId,
    refs: result.traceRef ? [result.traceRef] : undefined,
    raw: result.raw
  };
}
