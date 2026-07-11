import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import type { AgentRunOptions, WorkflowAgent, WorkflowAgentSessionEvent } from "./agent.js";
import type { WorkflowExecutionDefaults } from "./execution-resolution.js";
import { hashLoopAction, isIncompleteWriteAction, LoopStore } from "./loop-store.js";
import type {
  AgentLoopAction,
  AgentToolMode,
  LoopAction,
  LoopActionRecord,
  LoopEvent,
  LoopPolicy,
  LoopSpec,
  LoopStatus,
} from "./loop-types.js";
import { validateLoopState } from "./schema.js";
import { stableStringify } from "./stable-json.js";
import { createToolsForMode } from "./tool-modes.js";
import type { WorkflowMeta } from "./workflow.js";

const DEFAULT_MAX_ACTIONS = 100;
const DEFAULT_MAX_ITERATIONS = 100;

/** Durable execution must share WorkflowAgent's resolver preflight with direct agents. */
export type LoopAgentRunner = Pick<WorkflowAgent, "run" | "prepareExecution">;

export interface LoopRuntimeOptions {
  meta: Pick<WorkflowMeta, "name" | "durable">;
  scriptHash: string;
  cwd: string;
  agentRunner: LoopAgentRunner;
  storeRoot?: string;
  getPhaseExecutionDefaults?: () => WorkflowExecutionDefaults | undefined;
  signal?: AbortSignal;
  now?: () => string;
  onAgentStart?: (event: { label: string; prompt: string; action: AgentLoopAction }) => void;
  onAgentResolved?: (event: {
    label: string;
    execution: NonNullable<AgentLoopAction["execution"]> & {
      effective: NonNullable<NonNullable<AgentLoopAction["execution"]>["effective"]>;
    };
    action: AgentLoopAction;
  }) => void;
  onAgentEnd?: (event: { label: string; result: unknown; action: AgentLoopAction }) => void;
  onAgentSessionEvent?: (event: { label: string; event: WorkflowAgentSessionEvent; action: AgentLoopAction }) => void;
  onLoopEvent?: (event: LoopRuntimeEvent) => void;
  log?: (message: string) => void;
}

export interface LoopRuntimeEvent {
  type:
    | "loop.started"
    | "state.committed"
    | "action.started"
    | "action.resolved"
    | "action.completed"
    | "action.cached"
    | "action.failed"
    | "loop.blocked"
    | "loop.failed"
    | "loop.completed"
    | "policy.exhausted";
  loopKey: string;
  revision: number;
  status?: LoopStatus;
  actionKey?: string;
  kind?: string;
  mode?: AgentToolMode;
  cached?: boolean;
  reason?: string;
  result?: unknown;
  error?: string;
  execution?: NonNullable<AgentLoopAction["execution"]>;
}

export interface LoopRuntimeResult<TResult = unknown> {
  key: string;
  status: LoopStatus;
  revision: number;
  result?: TResult;
  reason?: string;
  actionCount: number;
  executedActionCount: number;
  cachedActionCount: number;
  iterationCount: number;
}

interface LoopExecutionCounters {
  actionCount: number;
  executedActionCount: number;
  cachedActionCount: number;
  iterationCount: number;
}

interface AgentActionOutcome<TResult = unknown> {
  event: LoopEvent;
  terminalResult?: LoopRuntimeResult<TResult>;
}

export function createLoopRuntime(options: LoopRuntimeOptions) {
  return async function loop<TState = unknown, TResult = unknown>(
    spec: LoopSpec<TState, TResult>,
  ): Promise<LoopRuntimeResult<TResult>> {
    const normalizedSpec = normalizeLoopSpec(spec);
    const durable = options.meta.durable?.loop;
    if (!durable) throw new Error("loop() requires meta.durable.loop.stateVersion and stateSchema");

    const store = await LoopStore.loadOrCreate<TState>({
      loopKey: normalizedSpec.key,
      workflowName: options.meta.name,
      stateVersion: durable.stateVersion,
      stateSchema: durable.stateSchema,
      scriptHash: options.scriptHash,
      cwd: options.cwd,
      initialState: normalizedSpec.initialState,
      storeRoot: options.storeRoot,
      now: options.now,
    });
    const policy = normalizeLoopPolicy(normalizedSpec.policy);
    const counters: LoopExecutionCounters = {
      actionCount: 0,
      executedActionCount: 0,
      cachedActionCount: 0,
      iterationCount: 0,
    };

    emit(options, {
      type: "loop.started",
      loopKey: normalizedSpec.key,
      revision: store.manifest.revision,
      status: store.manifest.status,
    });

    const incompleteWriteAction = await firstIncompleteWriteAction(store, policy);
    if (incompleteWriteAction) {
      return blockForIncompleteWriteAction(store, normalizedSpec.key, incompleteWriteAction, counters, options);
    }

    for (;;) {
      throwIfAborted(options.signal);
      await enforceIterationPolicy(normalizedSpec.key, store, counters, policy, options);
      counters.iterationCount++;

      validateLoopState(durable.stateSchema, store.state, "loop state before route");
      const action = normalizeLoopAction<TResult>(
        callSync(() => normalizedSpec.route(structuredClone(store.state)), "route"),
      );

      if (action.type === "agent") {
        counters.actionCount++;
        await enforceActionPolicy(normalizedSpec.key, store, counters, policy, options);
        const outcome = await executeAgentAction(normalizedSpec.key, action, store, counters, policy, options);
        if (outcome.terminalResult) return outcome.terminalResult as LoopRuntimeResult<TResult>;
        const reducerEvent = outcome.event;
        const nextState = callSync(
          () => normalizedSpec.reduce(structuredClone(store.state), structuredClone(reducerEvent)),
          "reduce",
        );
        validateLoopState(durable.stateSchema, nextState, "reducer output");
        const snapshot = await store.commitState(nextState, reducerEvent);
        emit(options, {
          type: "state.committed",
          loopKey: normalizedSpec.key,
          revision: snapshot.revision,
          status: store.manifest.status,
        });
        continue;
      }

      return persistTerminalAction(normalizedSpec.key, action, store, counters, options);
    }
  };
}

async function executeAgentAction<TState>(
  loopKey: string,
  action: AgentLoopAction,
  store: LoopStore<TState>,
  counters: LoopExecutionCounters,
  policy: Required<LoopPolicy>,
  options: LoopRuntimeOptions,
): Promise<AgentActionOutcome> {
  const label = action.label?.trim() || action.key;
  const phaseExecutionDefaults = options.getPhaseExecutionDefaults?.();
  const runOptions: AgentRunOptions<any> = {
    label,
    schema: action.schema as TSchema | undefined,
    mode: action.mode,
    model: action.model,
    executionProfile: action.executionProfile,
    thinkingLevel: action.thinkingLevel,
    requiredTools: action.requiredTools,
    phaseExecutionDefaults,
    signal: options.signal,
  };
  if (action.mode) {
    runOptions.tools = createToolsForMode(options.cwd, action.mode);
    runOptions.replaceTools = true;
    runOptions.trustedBuiltinTools = true;
  }
  // Mandatory before hash, compatibility lookup, persistence, callbacks, or session creation.
  const prepareExecution = options.agentRunner.prepareExecution;
  if (!prepareExecution) {
    throw new TypeError("durable agent runner must implement prepareExecution() for shared execution preflight");
  }
  const preparedExecution = prepareExecution.call(options.agentRunner, runOptions);
  let execution = preparedExecution.resolution.provenance;
  runOptions.preparedExecution = preparedExecution;
  const resolvedAction: AgentLoopAction = { ...action, execution };
  if (execution.selected.mode !== undefined) resolvedAction.mode = execution.selected.mode;
  const actionHash = hashLoopAction(resolvedAction);
  const existingRecord = await store.getActionRecord(action.key);
  if (existingRecord && isIncompleteWriteAction(existingRecord)) {
    throw new Error(`write action ${action.key} is incomplete and cannot be retried automatically`);
  }
  // A completed record predating mandatory resolver provenance cannot establish
  // the source-aware policy identity required for safe result reuse.
  if (existingRecord?.status === "completed" && existingRecord.action.execution?.version !== 1) {
    throw new Error(`completed action ${action.key} lacks execution provenance and cannot be reused`);
  }
  const record =
    existingRecord?.status === "started" ? undefined : await store.getCompatibleActionRecord(resolvedAction);

  if (record?.status === "completed") {
    const resultRecord = await store.readActionResult(action.key);
    if (!resultRecord) throw new Error(`completed action ${action.key} is missing its result record`);
    counters.cachedActionCount++;
    emit(options, {
      type: "action.cached",
      loopKey,
      revision: store.manifest.revision,
      actionKey: action.key,
      kind: action.kind,
      mode: resolvedAction.mode,
      cached: true,
      result: resultRecord.result,
      execution: resolvedAction.execution,
    });
    options.log?.(`loop ${loopKey} reused cached action ${action.key}`);
    return { event: agentCompletedEvent(resolvedAction, actionHash, resultRecord.result, true) };
  }

  await store.writeActionStarted(resolvedAction, { replaceIncompleteNonWrite: true });
  await store.appendEvent({
    type: "agent.started",
    actionKey: action.key,
    actionHash,
    kind: action.kind,
    ...(resolvedAction.mode === undefined ? {} : { mode: resolvedAction.mode }),
    execution,
  });
  counters.executedActionCount++;
  emit(options, {
    type: "action.started",
    loopKey,
    revision: store.manifest.revision,
    actionKey: action.key,
    kind: action.kind,
    mode: resolvedAction.mode,
    execution: resolvedAction.execution,
  });

  try {
    throwIfAborted(options.signal);
    options.onAgentStart?.({ label, prompt: action.prompt, action: structuredClone(resolvedAction) });
    runOptions.onSessionResolved = (effective) => {
      execution = { ...execution, effective };
      resolvedAction.execution = execution;
      options.onAgentResolved?.({
        label,
        execution: execution as NonNullable<AgentLoopAction["execution"]> & {
          effective: NonNullable<NonNullable<AgentLoopAction["execution"]>["effective"]>;
        },
        action: resolvedAction,
      });
      emit(options, {
        type: "action.resolved",
        loopKey,
        revision: store.manifest.revision,
        actionKey: action.key,
        kind: action.kind,
        mode: resolvedAction.mode,
        execution,
      });
    };
    runOptions.onSessionEvent = (event) => {
      options.onAgentSessionEvent?.({ label, event, action: resolvedAction });
    };
    const result = await options.agentRunner.run(action.prompt, runOptions);
    throwIfAborted(options.signal);
    if (execution.effective) {
      await store.appendEvent({
        type: "agent.resolved",
        actionKey: action.key,
        actionHash,
        kind: action.kind,
        ...(resolvedAction.mode === undefined ? {} : { mode: resolvedAction.mode }),
        execution,
      });
    }
    await store.writeActionResult(resolvedAction, result);
    options.onAgentEnd?.({ label, result, action: resolvedAction });
    emit(options, {
      type: "action.completed",
      loopKey,
      revision: store.manifest.revision,
      actionKey: action.key,
      kind: action.kind,
      mode: resolvedAction.mode,
      result,
      execution: resolvedAction.execution,
    });
    return { event: agentCompletedEvent(resolvedAction, actionHash, result, false) };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    execution = {
      ...execution,
      failure: { stage: execution.effective ? "execution" : "session", message },
    };
    resolvedAction.execution = execution;
    await store.writeActionFailed(resolvedAction, message);
    options.onAgentEnd?.({ label, result: null, action: resolvedAction });
    const failedEvent = agentFailedEvent(resolvedAction, actionHash, message);
    await store.appendEvent(failedEvent);
    emit(options, {
      type: "action.failed",
      loopKey,
      revision: store.manifest.revision,
      actionKey: action.key,
      kind: action.kind,
      mode: resolvedAction.mode,
      error: message,
      execution: resolvedAction.execution,
    });
    options.log?.(`loop ${loopKey} action ${action.key} failed: ${message}`);
    if (policy.stopOnAgentFailure) {
      await store.updateStatus("failed");
      emit(options, {
        type: "loop.failed",
        loopKey,
        revision: store.manifest.revision,
        status: "failed",
        reason: message,
      });
      return {
        event: failedEvent,
        terminalResult: runtimeResult(loopKey, "failed", store.manifest.revision, counters, { reason: message }),
      };
    }
    return { event: failedEvent };
  }
}

async function persistTerminalAction<TResult, TState>(
  loopKey: string,
  action: Exclude<LoopAction<TResult>, AgentLoopAction>,
  store: LoopStore<TState>,
  counters: LoopExecutionCounters,
  options: LoopRuntimeOptions,
): Promise<LoopRuntimeResult<TResult>> {
  const status = terminalStatus(action);
  const event = terminalEvent(action);
  await store.appendEvent(event);
  await store.updateStatus(status);
  emit(options, {
    type: terminalRuntimeEventType(status),
    loopKey,
    revision: store.manifest.revision,
    status,
    reason: "reason" in action ? action.reason : undefined,
    result: "result" in action ? action.result : undefined,
  });
  return runtimeResult(loopKey, status, store.manifest.revision, counters, {
    result: "result" in action ? action.result : undefined,
    reason: "reason" in action ? action.reason : undefined,
  });
}

async function blockForIncompleteWriteAction<TResult, TState>(
  store: LoopStore<TState>,
  loopKey: string,
  record: LoopActionRecord,
  counters: LoopExecutionCounters,
  options: LoopRuntimeOptions,
): Promise<LoopRuntimeResult<TResult>> {
  const reason = `write action ${record.key} is incomplete and cannot be retried automatically`;
  await store.appendEvent({
    type: "loop.blocked",
    actionKey: record.key,
    actionHash: record.actionHash,
    kind: record.kind,
    mode: record.mode,
    reason,
  });
  await store.updateStatus("blocked");
  emit(options, {
    type: "loop.blocked",
    loopKey,
    revision: store.manifest.revision,
    status: "blocked",
    actionKey: record.key,
    kind: record.kind,
    mode: record.mode,
    reason,
  });
  return runtimeResult(loopKey, "blocked", store.manifest.revision, counters, { reason });
}

async function firstIncompleteWriteAction<TState>(
  store: LoopStore<TState>,
  policy: Required<LoopPolicy>,
): Promise<LoopActionRecord | undefined> {
  if (!policy.blockOnIncompleteWriteAction) return undefined;
  const records = await store.listIncompleteWriteActions();
  return records[0];
}

function normalizeLoopSpec<TState, TResult>(spec: LoopSpec<TState, TResult>): LoopSpec<TState, TResult> {
  if (!isPlainRecord(spec)) throw new TypeError("loop() expects a spec object");
  if (typeof spec.key !== "string" || !spec.key.trim()) throw new TypeError("loop.key must be a non-empty string");
  if (typeof spec.route !== "function") throw new TypeError("loop.route must be a function");
  if (typeof spec.reduce !== "function") throw new TypeError("loop.reduce must be a function");
  assertJsonCompatible(spec.initialState, "loop.initialState");
  return spec;
}

function normalizeLoopPolicy(policy: LoopPolicy | undefined): Required<LoopPolicy> {
  const normalized = {
    maxActions: policy?.maxActions ?? DEFAULT_MAX_ACTIONS,
    maxIterations: policy?.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    stopOnAgentFailure: policy?.stopOnAgentFailure ?? true,
    blockOnIncompleteWriteAction: policy?.blockOnIncompleteWriteAction ?? true,
  };
  if (!Number.isInteger(normalized.maxActions) || normalized.maxActions < 0) {
    throw new TypeError("loop.policy.maxActions must be a non-negative integer");
  }
  if (!Number.isInteger(normalized.maxIterations) || normalized.maxIterations < 1) {
    throw new TypeError("loop.policy.maxIterations must be a positive integer");
  }
  return normalized;
}

function normalizeLoopAction<TResult>(action: unknown): LoopAction<TResult> {
  assertJsonCompatible(action, "loop action");
  if (!isPlainRecord(action)) throw new TypeError("loop.route() must return an action object");
  if (action.type === "agent") return normalizeAgentAction(action);
  if (action.type === "complete") {
    if (!Object.hasOwn(action, "result")) throw new TypeError("complete loop action requires result");
    return { type: "complete", result: action.result as TResult };
  }
  if (action.type === "blocked") {
    if (typeof action.reason !== "string" || !action.reason.trim()) {
      throw new TypeError("blocked loop action requires a non-empty reason");
    }
    return { type: "blocked", reason: action.reason, result: action.result as TResult | undefined };
  }
  if (action.type === "failed") {
    if (typeof action.reason !== "string" || !action.reason.trim()) {
      throw new TypeError("failed loop action requires a non-empty reason");
    }
    return { type: "failed", reason: action.reason, result: action.result as TResult | undefined };
  }
  throw new TypeError("loop.route() must return an agent, complete, blocked, or failed action");
}

function normalizeAgentAction(action: Record<string, unknown>): AgentLoopAction {
  const normalized: AgentLoopAction = {
    type: "agent",
    key: requireNonEmptyString(action.key, "agent action key"),
    kind: requireNonEmptyString(action.kind, "agent action kind"),
    prompt: requireNonEmptyString(action.prompt, "agent action prompt"),
  };
  if (action.mode !== undefined) normalized.mode = normalizeAgentToolMode(action.mode);
  if (action.label !== undefined) normalized.label = requireNonEmptyString(action.label, "agent action label");
  if (action.schema !== undefined) normalized.schema = action.schema;
  if (action.version !== undefined) normalized.version = requireNonEmptyString(action.version, "agent action version");
  if (action.model !== undefined) normalized.model = requireNonEmptyString(action.model, "agent action model");
  if (action.executionProfile !== undefined) {
    normalized.executionProfile = requireNonEmptyString(action.executionProfile, "agent action executionProfile");
  }
  if (action.thinkingLevel !== undefined) normalized.thinkingLevel = normalizeThinkingLevel(action.thinkingLevel);
  return normalized;
}

function normalizeAgentToolMode(value: unknown): AgentToolMode {
  if (value === "read" || value === "verify" || value === "write") return value;
  throw new TypeError("agent action mode must be read, verify, or write");
}

function normalizeThinkingLevel(value: unknown): AgentLoopAction["thinkingLevel"] {
  if (
    value === "off" ||
    value === "minimal" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh"
  ) {
    return value;
  }
  throw new TypeError("agent action thinkingLevel must be one of: off, minimal, low, medium, high, xhigh");
}

function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value;
}

function callSync<T>(fn: () => T, label: string): T {
  const value = fn();
  if (isPromiseLike(value)) throw new TypeError(`loop.${label} must be synchronous`);
  return value;
}

async function enforceIterationPolicy<TState>(
  loopKey: string,
  store: LoopStore<TState>,
  counters: LoopExecutionCounters,
  policy: Required<LoopPolicy>,
  options: LoopRuntimeOptions,
): Promise<void> {
  if (counters.iterationCount >= policy.maxIterations) {
    await failForPolicyExhaustion(loopKey, store, options);
  }
}

async function enforceActionPolicy<TState>(
  loopKey: string,
  store: LoopStore<TState>,
  counters: LoopExecutionCounters,
  policy: Required<LoopPolicy>,
  options: LoopRuntimeOptions,
): Promise<void> {
  if (counters.actionCount > policy.maxActions) {
    await failForPolicyExhaustion(loopKey, store, options);
  }
}

async function failForPolicyExhaustion<TState>(
  loopKey: string,
  store: LoopStore<TState>,
  options: LoopRuntimeOptions,
): Promise<never> {
  const reason = `loop policy exhausted for ${loopKey}`;
  await store.appendEvent({ type: "loop.policy_exhausted", reason });
  await store.updateStatus("failed");
  emit(options, {
    type: "policy.exhausted",
    loopKey,
    revision: store.manifest.revision,
    status: "failed",
    reason,
  });
  throw new Error(reason);
}

function agentCompletedEvent(action: AgentLoopAction, actionHash: string, result: unknown, cached: boolean): LoopEvent {
  return {
    type: "agent.completed",
    actionKey: action.key,
    actionHash,
    kind: action.kind,
    ...(action.mode === undefined ? {} : { mode: action.mode }),
    result,
    cached,
    execution: action.execution,
  };
}

function agentFailedEvent(action: AgentLoopAction, actionHash: string, error: string): LoopEvent {
  return {
    type: "agent.failed",
    actionKey: action.key,
    actionHash,
    kind: action.kind,
    ...(action.mode === undefined ? {} : { mode: action.mode }),
    error,
    execution: action.execution,
  };
}

function terminalEvent<TResult>(action: Exclude<LoopAction<TResult>, AgentLoopAction>): LoopEvent {
  if (action.type === "complete") return { type: "loop.completed", result: action.result };
  const event: LoopEvent = { type: action.type === "blocked" ? "loop.blocked" : "loop.failed", reason: action.reason };
  if (action.result !== undefined) event.result = action.result;
  return event;
}

function terminalStatus<TResult>(action: Exclude<LoopAction<TResult>, AgentLoopAction>): LoopStatus {
  if (action.type === "complete") return "complete";
  if (action.type === "blocked") return "blocked";
  return "failed";
}

function terminalRuntimeEventType(status: LoopStatus): LoopRuntimeEvent["type"] {
  if (status === "complete") return "loop.completed";
  if (status === "blocked") return "loop.blocked";
  return "loop.failed";
}

function runtimeResult<TResult>(
  key: string,
  status: LoopStatus,
  revision: number,
  counters: LoopExecutionCounters,
  terminal: { result?: TResult; reason?: string } = {},
): LoopRuntimeResult<TResult> {
  return {
    key,
    status,
    revision,
    result: terminal.result,
    reason: terminal.reason,
    actionCount: counters.actionCount,
    executedActionCount: counters.executedActionCount,
    cachedActionCount: counters.cachedActionCount,
    iterationCount: counters.iterationCount,
  };
}

function assertJsonCompatible(value: unknown, label: string): void {
  try {
    stableStringify(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new TypeError(`${label} must be JSON-compatible: ${message}`);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.prototype.toString.call(value) === "[object Object]";
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    !!value && (typeof value === "object" || typeof value === "function") && typeof (value as any).then === "function"
  );
}

function emit(options: LoopRuntimeOptions, event: LoopRuntimeEvent): void {
  options.onLoopEvent?.(event);
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error("workflow aborted");
}

export type {
  AgentLoopAction,
  AgentToolMode,
  LoopAction,
  LoopEvent,
  LoopPolicy,
  LoopSpec,
  LoopStatus,
} from "./loop-types.js";
export type { ToolDefinition };
