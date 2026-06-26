import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DEFAULT_STORE_DIR, MeshStore, now } from "./store";
import { RuntimeRepo } from "./core/storage/runtimeRepo";
import { RegistryRepo } from "./core/storage/registryRepo";
import { InvocationRunner } from "./core/runtime/invocationRunner";
import { DurableBudgetExceededError, DurableBudgetService, DurableObservationService, DurableRuntimeControlError, DurableRuntimeControlService, DurableSessionContextService, MeshStoreExecutionLog, PiSessionExecutionLog, budgetUsageDeltaFromUsage, type BudgetLimits, type ObservationEnvelopeInput, type ObservationEnvelopeProjection, type PamExecutionLog, type PiSessionExecutionLogOptions } from "./kernel";
import { loadRegistryModule } from "./registry";
import { renderPromptFragment } from "./sdk/prompt";
import { currentServiceContextOptions, serviceContext } from "./services/context";
import { awaitAgentService, spawnAgentService } from "./services/dispatch";
import { sendMessageService } from "./services/messages";
import type { AgentDefinition, PromptDefinition } from "./sdk/types";
import type { AgentMessage, AgentSessionRef, Id, Json, MeshTask, PamAwaitAgentResult, PamCallAgentRequest, PamCallAgentResult, PamSpawnAgentResult, StructuredOutputConfig, TypedDefinitionSummary } from "./types";

export type FlowCallStatus = "succeeded" | "failed" | "blocked" | "timeout" | "cancelled" | "output_invalid";
export type FlowAggregateStatus = "succeeded" | "failed" | "blocked" | "timeout" | "cancelled" | "output_invalid" | "exhausted";
export type FlowLoopStatus = "succeeded" | "exhausted" | "failed" | "blocked" | "cancelled" | "paused" | "output_invalid" | "timeout";
export type ParallelMode = "all" | "settled" | "race" | "quorum";
export interface FlowCallError { kind: string; message: string; retryable: boolean }
export interface FlowCallResult<TOutput = unknown> { status: FlowCallStatus; output?: TOutput; error?: FlowCallError; invocationId: Id; runId: Id; taskId?: Id; traceRef: string; sessionRef?: AgentSessionRef; usage?: Json; manifestRef?: PamCallAgentResult["manifestRef"]; raw: PamCallAgentResult }
export interface ChainResult<TState extends Record<string, unknown> = Record<string, unknown>> { status: FlowAggregateStatus; steps: TState; flowGraphRef?: string }
export interface ParallelResult<T extends Record<string, FlowCallBuilder<any>>> { status: FlowAggregateStatus; mode: ParallelMode; results: { [K in keyof T]?: AwaitedFlow<T[K]> }; failures: Record<string, unknown>; flowGraphRef?: string }
export interface LoopResult<T = unknown> { status: FlowLoopStatus; iterations: number; history: T[]; last?: T; flowGraphRef?: string }
export interface FlowEvent { type: string; flowId: Id; invocationId?: Id; runId?: Id; taskId?: Id; agentId?: Id; attempt?: number; timestamp: string; detail?: Json }
export interface FlowCallOptions { policy?: string; artifacts?: string[]; timeoutMs?: number; timeout?: number; model?: string; mode?: PamCallAgentRequest["mode"]; cwd?: string; context?: string; structuredOutput?: StructuredOutputConfig }
export interface FlowRetryOptions { attempts: number; on?: Array<FlowCallStatus | string> }
export interface FlowExecution<TOutput = unknown> { events: AsyncIterable<FlowEvent>; result: Promise<FlowCallResult<TOutput>>; cancel(): Promise<void> }
export interface FlowCallBuilder<TOutput = unknown> extends PromiseLike<FlowCallResult<TOutput>> { withPolicy(policy: string): FlowCallBuilder<TOutput>; withArtifacts(artifacts: string[]): FlowCallBuilder<TOutput>; timeout(ms: number): FlowCallBuilder<TOutput>; retry(options: FlowRetryOptions): FlowCallBuilder<TOutput>; fallback(output: TOutput): FlowCallBuilder<TOutput>; run(): Promise<FlowCallResult<TOutput>>; start(): FlowExecution<TOutput> }
export interface FlowSpawnHandle { backgroundId: Id; invocationId: Id; runId: Id; taskId: Id; agent: string; status: PamSpawnAgentResult["status"]; session?: AgentSessionRef; manifestRef?: PamSpawnAgentResult["manifestRef"]; raw: PamSpawnAgentResult }
export interface FlowSpawnBuilder extends PromiseLike<FlowSpawnHandle> { withPolicy(policy: string): FlowSpawnBuilder; withArtifacts(artifacts: string[]): FlowSpawnBuilder; timeout(ms: number): FlowSpawnBuilder; run(): Promise<FlowSpawnHandle> }
export interface FlowAwaitOptions { timeoutMs?: number; pollIntervalMs?: number; maxResultBytes?: number }
export interface FlowAwaitResult<TOutput = unknown> { status: FlowCallStatus; output?: TOutput; error?: FlowCallError; timedOut: boolean; invocationId: Id; runId: Id; taskId: Id; backgroundId: Id; traceRef: string; session?: AgentSessionRef; manifestRef?: PamAwaitAgentResult["manifestRef"]; finalResponse?: string; structuredOutput?: PamAwaitAgentResult["structuredOutput"]; raw: PamAwaitAgentResult }
export interface FlowSendOptions { fromAgentId?: Id; subject?: string; runId?: Id; invocationId?: Id; metadata?: Json }
export interface FlowSendResult { status: "sent"; messageId: Id; toAgentId: Id; fromAgentId?: Id; subject?: string; runId?: Id; invocationId?: Id; bodyRef?: string; raw: AgentMessage }
export type AwaitedFlow<T> = T extends FlowCallBuilder<infer U> ? FlowCallResult<U> : T extends FlowSpawnBuilder ? FlowSpawnHandle : T extends PromiseLike<infer U> ? U : T;
export interface ChainBuilder<TState extends Record<string, unknown> = {}> { step<TKey extends string, TResult>(name: TKey, run: (state: TState) => TResult | Promise<TResult>): ChainBuilder<TState & Record<TKey, AwaitedFlow<TResult>>>; run(): Promise<ChainResult<TState>> }
export interface ParallelOptions { mode?: ParallelMode; maxConcurrency?: number; quorum?: number }
export interface LoopIterationContext<T> { index: number; nodeId: string; nodeRunId: string; previous?: T; history: T[] }
export interface LoopOptions<T> { maxIterations: number; body: (iteration: LoopIterationContext<T>) => T | Promise<T>; until?: (result: T, iteration: LoopIterationContext<T>) => boolean | Promise<boolean>; loopKind?: string }
export interface FlowCheckpointOptions { nodeRunId?: string; checkpointId?: string; stateRef?: string }
export interface FlowObservationOptions extends ObservationEnvelopeInput {}
export type FlowTerminalMode = "auto" | "external";
export interface FlowRuntime { readonly flowId: Id; call<TOutput = unknown>(agentId: string, input: unknown, options?: FlowCallOptions): FlowCallBuilder<TOutput>; spawn(agentId: string, input: unknown, options?: FlowCallOptions): FlowSpawnBuilder; await<TOutput = unknown>(handle: FlowSpawnHandle | PamSpawnAgentResult["handle"] | { backgroundId?: Id; invocationId?: Id; runId?: Id }, options?: FlowAwaitOptions): Promise<FlowAwaitResult<TOutput>>; send(agentId: string, message: string, options?: FlowSendOptions): Promise<FlowSendResult>; chain(): ChainBuilder; parallel<T extends Record<string, FlowCallBuilder<any>>>(calls: T, options?: ParallelOptions): Promise<ParallelResult<T>>; loop<T>(options: LoopOptions<T>): Promise<LoopResult<T>>; checkpoint(label?: string, metadata?: Json, options?: FlowCheckpointOptions): Promise<string>; observe(input: FlowObservationOptions): Promise<ObservationEnvelopeProjection>; pause(reason?: string): Promise<void>; resume(reason?: string): Promise<void>; cancel(reason?: string): Promise<void>; thread(name: string): FlowRuntime; forkFrom(resultOrInvocation: FlowCallResult<any> | PamCallAgentResult | string): FlowRuntime }
interface FlowNodeScope { parentNodeRunId: string; metadata?: Json }
export interface CreateFlowOptions { store?: MeshStore; cwd?: string; flowId?: string; parentInvocationId?: string; callerAgentId?: string; threadName?: string; forkedFromInvocationId?: string; cancelRef?: { cancelled: boolean }; executionLog?: PamExecutionLog; piSessionLog?: PiSessionExecutionLogOptions; budget?: BudgetLimits; budgetLedgerId?: string; parentBudgetLedgerId?: string; programId?: string; programInput?: Json; parentProgramRunId?: string; terminalMode?: FlowTerminalMode; runState?: { programStarted: boolean; budgetAllocated?: boolean; terminalEmitted?: boolean; terminalSuppressionDepth?: number; nodeScopeStack?: FlowNodeScope[] } }

interface FlowGraphNode { id: string; type: string; label?: string; invocationId?: string; runId?: string; status?: string }
interface FlowGraphEdge { from: string; to: string; type: string }
interface FlowGraphSnapshot { graphId: string; flowId: string; kind: string; status: string; createdAt: string; updatedAt: string; nodes: FlowGraphNode[]; edges: FlowGraphEdge[]; metadata?: Json }

class AsyncEventQueue<T> implements AsyncIterable<T> {
  private values: T[] = [];
  private waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;
  push(value: T): void { const waiter = this.waiters.shift(); if (waiter) waiter({ value, done: false }); else this.values.push(value); }
  close(): void { this.closed = true; for (const waiter of this.waiters.splice(0)) waiter({ value: undefined as any, done: true }); }
  [Symbol.asyncIterator](): AsyncIterator<T> { return { next: () => { const value = this.values.shift(); if (value) return Promise.resolve({ value, done: false }); if (this.closed) return Promise.resolve({ value: undefined as any, done: true }); return new Promise(resolve => this.waiters.push(resolve)); } }; }
}

function event(flowId: string, type: string, detail: Partial<FlowEvent> = {}): FlowEvent { return { type, flowId, timestamp: now(), ...detail }; }
function isProjectPrompt(path: string, store: MeshStore): boolean { return path.startsWith(join(store.cwd, ".pi", "pam")); }
function promptScope(path: string, store: MeshStore): "project" | "global" { return isProjectPrompt(path, store) ? "project" : "global"; }
function asJson(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)); }
function renderLegacyTask(input: unknown): string { return typeof input === "string" ? input : JSON.stringify(input, null, 2); }
function statusFrom(result: PamCallAgentResult): FlowCallStatus { if (result.structuredOutput?.status === "output_invalid") return "output_invalid"; if (result.redactedLogs.stderrExcerpt?.toLowerCase().includes("timeout")) return "timeout"; return result.status as FlowCallStatus; }
function errorFrom(result: PamCallAgentResult, status: FlowCallStatus): FlowCallError | undefined {
  if (status === "succeeded") return undefined;
  const message = result.structuredOutput?.failureKind ? `Structured output invalid: ${result.structuredOutput.failureKind}` : result.redactedLogs.stderrExcerpt ?? result.summary;
  return { kind: result.structuredOutput?.failureKind ?? status, message, retryable: ["timeout", "output_invalid", "failed"].includes(status) };
}
function aggregateStatuses(statuses: string[]): FlowAggregateStatus {
  if (statuses.some(s => s === "blocked")) return "blocked";
  if (statuses.some(s => s === "cancelled")) return "cancelled";
  if (statuses.some(s => s === "timeout")) return "timeout";
  if (statuses.some(s => s === "output_invalid")) return "output_invalid";
  if (statuses.some(s => s === "failed")) return "failed";
  return "succeeded";
}
function loopTerminalStatus(status: string): status is FlowLoopStatus { return ["failed", "blocked", "cancelled", "paused", "output_invalid", "timeout", "exhausted"].includes(status); }
function loopIterationMetadata(result: unknown): Record<string, unknown> {
  if (!result || typeof result !== "object" || Array.isArray(result)) return {};
  const record = result as Record<string, unknown>;
  const metadata: Record<string, unknown> = {};
  for (const key of ["loopKind", "itemId", "itemSummary", "done", "summary", "error"] as const) if (record[key] !== undefined) metadata[key] = record[key];
  return metadata;
}
function invocationIdFrom(value: FlowCallResult<any> | PamCallAgentResult | string): string { return typeof value === "string" ? value : value.invocationId ?? ""; }
function statusForTask(status: FlowCallStatus): MeshTask["status"] { return status === "output_invalid" || status === "timeout" ? "failed" : status; }

async function loadPromptRefs(store: MeshStore): Promise<Map<string, PromptDefinition>> {
  const refs = new Map<string, PromptDefinition>();
  for (const record of await new RegistryRepo(store).listPrompts()) {
    try {
      if (!record.sourcePath.startsWith("builtin:")) {
        const loaded = await loadRegistryModule({ path: record.sourcePath, scope: promptScope(record.sourcePath, store), kind: "prompt" }, store);
        refs.set(record.id, loaded.definition as PromptDefinition);
      }
    } catch {}
  }
  return refs;
}
async function loadTypedAgent(store: MeshStore, agentId: string): Promise<{ summary: TypedDefinitionSummary; definition: AgentDefinition } | undefined> {
  const active = await new RegistryRepo(store).getActiveTypedAgent(agentId);
  const sourcePath = active?.revision?.sourcePath ?? active?.summary.sourcePath;
  if (!active?.summary || !sourcePath) return undefined;
  const loaded = await loadRegistryModule({ path: sourcePath, scope: promptScope(sourcePath, store), kind: "agent" }, store);
  return { summary: active.summary, definition: loaded.definition as AgentDefinition };
}
async function markCancelled(store: MeshStore, result: PamCallAgentResult): Promise<void> {
  await new RuntimeRepo(store).cancelInvocationResult({ invocationId: result.invocationId, runId: result.runId, taskId: result.taskId });
  await store.record("pam.flow.cancelled", [{ invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, status: "cancelled" }], { runId: result.runId, inputs: [{ invocationId: result.invocationId }], causality: { runId: result.runId, taskId: result.taskId } });
}

class FlowCall<TOutput> implements FlowCallBuilder<TOutput> {
  private options: FlowCallOptions;
  private retryOptions?: FlowRetryOptions;
  private fallbackOutput?: TOutput;
  constructor(private runtime: FlowRuntimeImpl, private agentId: string, private input: unknown, options: FlowCallOptions = {}) { this.options = { ...options }; }
  withPolicy(policy: string): FlowCallBuilder<TOutput> { this.options.policy = policy; return this; }
  withArtifacts(artifacts: string[]): FlowCallBuilder<TOutput> { this.options.artifacts = artifacts; return this; }
  timeout(ms: number): FlowCallBuilder<TOutput> { this.options.timeoutMs = ms; return this; }
  retry(options: FlowRetryOptions): FlowCallBuilder<TOutput> { this.retryOptions = options; return this; }
  fallback(output: TOutput): FlowCallBuilder<TOutput> { this.fallbackOutput = output; return this; }
  then<TResult1 = FlowCallResult<TOutput>, TResult2 = never>(onfulfilled?: ((value: FlowCallResult<TOutput>) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null): PromiseLike<TResult1 | TResult2> { return this.run().then(onfulfilled, onrejected); }
  run(): Promise<FlowCallResult<TOutput>> { return this.start().result; }
  start(): FlowExecution<TOutput> {
    const queue = new AsyncEventQueue<FlowEvent>();
    const nodeRunId = `node-${randomUUID()}`;
    let current: PamCallAgentResult | undefined;
    const run = (async () => {
      queue.push(event(this.runtime.flowId, "flow.call.started", { agentId: this.agentId, detail: { input: asJson(this.input), thread: this.runtime.threadName, forkedFromInvocationId: this.runtime.forkedFromInvocationId } }));
      const allowAfterLocalCancel = !this.runtime.isCancelled();
      const nodeStarted = this.runtime.startNodeRun(nodeRunId, "call", this.runtime.withCurrentNodeScope({ nodeId: `call:${this.agentId}`, agentId: this.agentId, input: asJson(this.input), threadName: this.runtime.threadName, forkedFromInvocationId: this.runtime.forkedFromInvocationId }), { allowAfterLocalCancel });
      let nodeStartedDone = false;
      try {
        await nodeStarted;
        nodeStartedDone = true;
        const maxAttempts = Math.max(1, (this.retryOptions?.attempts ?? 0) + 1);
        let last: FlowCallResult<TOutput> | undefined;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          queue.push(event(this.runtime.flowId, "flow.call.attempt.started", { agentId: this.agentId, attempt }));
          const raw = await this.runtime.invoke<TOutput>(this.agentId, this.input, this.options, { allowAfterLocalCancel });
          await this.runtime.recordBudgetUsage(nodeRunId, raw.usage);
          await this.runtime.recordAgentSession(nodeRunId, raw, this.agentId);
          current = raw.raw;
          last = raw;
          queue.push(event(this.runtime.flowId, "flow.call.attempt.completed", { agentId: this.agentId, invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, attempt, detail: { status: raw.status } }));
          if (this.runtime.isCancelled()) { await markCancelled(this.runtime.store, raw.raw); last = { ...raw, status: "cancelled", error: { kind: "cancelled", message: "Cancelled by flow execution", retryable: false } }; break; }
          const retryable = this.retryOptions?.on?.includes(raw.status) ?? (raw.error?.retryable === true && raw.status !== "succeeded");
          if (raw.status === "succeeded" || attempt >= maxAttempts || !retryable) break;
        }
        if (!last) throw new Error("flow execution produced no result");
        if (last.status !== "succeeded" && this.fallbackOutput !== undefined && !this.runtime.isCancelled()) last = { ...last, status: "succeeded", output: this.fallbackOutput };
        queue.push(event(this.runtime.flowId, "flow.call.completed", { agentId: this.agentId, invocationId: last.invocationId, runId: last.runId, taskId: last.taskId, detail: { status: last.status } }));
        await this.runtime.finishNodeRun(nodeRunId, last.status, { nodeId: `call:${this.agentId}`, nodeType: "call", agentId: this.agentId, invocationId: last.invocationId, runId: last.runId, taskId: last.taskId, manifestId: last.manifestRef ? last.invocationId : undefined, output: asJson(last.output), error: last.error?.message });
        await this.runtime.finishProgramRun(last.status, { invocationId: last.invocationId, output: asJson(last.output) });
        return last;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const fallback = this.fallbackOutput;
        if (nodeStartedDone) await this.runtime.finishNodeRun(nodeRunId, fallback !== undefined && !(error instanceof DurableRuntimeControlError || error instanceof DurableBudgetExceededError) ? "succeeded" : "failed", { nodeId: `call:${this.agentId}`, nodeType: "call", agentId: this.agentId, error: message, output: fallback === undefined ? undefined : asJson(fallback) });
        if (fallback !== undefined && !(error instanceof DurableRuntimeControlError || error instanceof DurableBudgetExceededError)) return { status: "succeeded" as const, output: fallback, error: { kind: "flow_exception", message, retryable: false }, invocationId: "", runId: "", traceRef: "", raw: {} as PamCallAgentResult };
        if (error instanceof DurableBudgetExceededError) return { status: "blocked" as const, error: { kind: "budget_exhausted", message, retryable: false }, invocationId: "", runId: this.runtime.flowId, traceRef: `budget:${error.ledgerId}`, raw: {} as PamCallAgentResult };
        throw error;
      } finally { queue.close(); }
    })();
    return { events: queue, result: run, cancel: async () => { await this.runtime.requestCancel(); queue.push(event(this.runtime.flowId, "flow.call.cancel_requested", { agentId: this.agentId, invocationId: current?.invocationId, runId: current?.runId, taskId: current?.taskId })); if (current) await markCancelled(this.runtime.store, current); } };
  }
}

class FlowSpawn implements FlowSpawnBuilder {
  private options: FlowCallOptions;
  constructor(private runtime: FlowRuntimeImpl, private agentId: string, private input: unknown, options: FlowCallOptions = {}) { this.options = { ...options }; }
  withPolicy(policy: string): FlowSpawnBuilder { this.options.policy = policy; return this; }
  withArtifacts(artifacts: string[]): FlowSpawnBuilder { this.options.artifacts = artifacts; return this; }
  timeout(ms: number): FlowSpawnBuilder { this.options.timeoutMs = ms; return this; }
  then<TResult1 = FlowSpawnHandle, TResult2 = never>(onfulfilled?: ((value: FlowSpawnHandle) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null): PromiseLike<TResult1 | TResult2> { return this.run().then(onfulfilled, onrejected); }
  async run(): Promise<FlowSpawnHandle> { return this.runtime.spawnNow(this.agentId, this.input, this.options); }
}

class ChainBuilderImpl<TState extends Record<string, unknown>> implements ChainBuilder<TState> {
  constructor(private runtime: FlowRuntimeImpl, private steps: Array<{ name: string; run: (state: any) => any }> = []) {}
  step<TKey extends string, TResult>(name: TKey, run: (state: TState) => TResult | Promise<TResult>): ChainBuilder<TState & Record<TKey, AwaitedFlow<TResult>>> { return new ChainBuilderImpl(this.runtime, [...this.steps, { name, run: run as any }]) as any; }
  async run(): Promise<ChainResult<TState>> {
    const state: Record<string, unknown> = {};
    const nodes: FlowGraphNode[] = [];
    const edges: FlowGraphEdge[] = [];
    let previous: string | undefined;
    for (const step of this.steps) {
      const nodeId = `step:${step.name}`;
      const nodeRunId = `node-${randomUUID()}`;
      nodes.push({ id: nodeId, type: "chain.step", label: step.name });
      if (previous) edges.push({ from: previous, to: nodeId, type: "next" });
      await this.runtime.startNodeRun(nodeRunId, "sequence.step", { nodeId, label: step.name });
      let result: unknown;
      let status = "failed";
      try {
        result = await this.runtime.withProgramTerminalSuppressed(() => Promise.resolve(step.run(state)));
        state[step.name] = result;
        status = typeof result === "object" && result && "status" in result ? String((result as any).status) : "succeeded";
        nodes[nodes.length - 1].status = status;
        if (typeof result === "object" && result && "invocationId" in result) {
          nodes[nodes.length - 1].invocationId = String((result as any).invocationId);
          nodes[nodes.length - 1].runId = String((result as any).runId);
        }
        await this.runtime.finishNodeRun(nodeRunId, status, { nodeId, nodeType: "sequence.step", label: step.name, invocationId: (result as any)?.invocationId, runId: (result as any)?.runId, taskId: (result as any)?.taskId, output: asJson(result) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        nodes[nodes.length - 1].status = "failed";
        await this.runtime.finishNodeRun(nodeRunId, "failed", { nodeId, nodeType: "sequence.step", label: step.name, error: message });
        throw error;
      }
      if (status !== "succeeded") break;
      previous = nodeId;
    }
    const status = aggregateStatuses(nodes.map(n => n.status ?? "succeeded"));
    const flowGraphRef = await this.runtime.persistGraph("chain", status, nodes, edges, { stepCount: this.steps.length });
    await this.runtime.finishProgramRun(status, { flowGraphRef });
    return { status, steps: state as TState, flowGraphRef };
  }
}

class FlowRuntimeImpl implements FlowRuntime {
  readonly store: MeshStore;
  readonly flowId: Id;
  readonly threadName?: string;
  readonly forkedFromInvocationId?: string;
  readonly executionLog: PamExecutionLog;
  private readonly control: DurableRuntimeControlService;
  private readonly budgets: DurableBudgetService;
  private readonly sessionContext: DurableSessionContextService;
  private cancelRef: { cancelled: boolean };
  private runState: NonNullable<CreateFlowOptions["runState"]>;
  constructor(private options: CreateFlowOptions = {}) { this.store = options.store ?? new MeshStore(DEFAULT_STORE_DIR, options.cwd ?? process.cwd()); this.flowId = options.flowId ?? `flow-${randomUUID()}`; this.threadName = options.threadName; this.forkedFromInvocationId = options.forkedFromInvocationId; this.cancelRef = options.cancelRef ?? { cancelled: false }; const ambient = currentServiceContextOptions(); this.executionLog = options.executionLog ?? (options.piSessionLog ? new PiSessionExecutionLog(options.piSessionLog) : ambient.executionLog ?? new MeshStoreExecutionLog(this.store)); this.control = new DurableRuntimeControlService(this.executionLog); this.budgets = new DurableBudgetService(this.executionLog); this.sessionContext = new DurableSessionContextService(this.executionLog, this.budgets); this.runState = options.runState ?? { programStarted: false }; }
  isCancelled(): boolean { return this.cancelRef.cancelled; }
  async requestCancel(reason = "Cancelled by flow execution"): Promise<void> { this.cancelRef.cancelled = true; await this.control.cancelProgramRun(this.flowId, { reason }); }
  async ensureProgramRunStarted(): Promise<void> {
    if (this.runState.programStarted) {
      if (this.runState.terminalEmitted) throw new Error(`ProgramRun ${this.flowId} is terminal; create a new flow or use chain/parallel/loop to group additional work`);
      await this.ensureBudgetAllocated();
      return;
    }
    this.runState.programStarted = true;
    await this.executionLog.append("pam.program_run.started", {
      programRunId: this.flowId,
      programId: this.options.programId ?? "flow",
      input: this.options.programInput === undefined ? undefined : asJson(this.options.programInput),
      parentProgramRunId: this.options.parentProgramRunId,
      threadName: this.threadName,
      forkedFromInvocationId: this.forkedFromInvocationId
    } as Json, { eventId: `${this.flowId}:program_run.started`, causality: { programRunId: this.flowId, parentProgramRunId: this.options.parentProgramRunId, parentNodeRunId: this.options.parentInvocationId } });
    await this.ensureBudgetAllocated();
  }
  async ensureBudgetAllocated(): Promise<void> {
    if (this.runState.budgetAllocated || !this.options.budget) return;
    this.runState.budgetAllocated = true;
    await this.budgets.allocate(this.flowId, this.options.budget, { ledgerId: this.options.budgetLedgerId, parentLedgerId: this.options.parentBudgetLedgerId, scopeRef: `programRun:${this.flowId}` });
  }
  async startNodeRun(nodeRunId: string, nodeType: string, detail: Record<string, unknown> = {}, options: { allowAfterLocalCancel?: boolean } = {}): Promise<void> {
    await this.ensureProgramRunStarted();
    if (!(this.cancelRef.cancelled && options.allowAfterLocalCancel)) await this.control.assertRunnable(this.flowId);
    if (nodeType === "call" || nodeType === "spawn") await this.budgets.consume(this.flowId, { calls: 1 }, { ledgerId: this.options.budgetLedgerId, nodeRunId, primitive: nodeType, scopeRef: `nodeRun:${nodeRunId}` });
    if (nodeType === "loop.iteration") await this.budgets.consume(this.flowId, { loopIterations: 1 }, { ledgerId: this.options.budgetLedgerId, nodeRunId, primitive: "loop.iteration", scopeRef: `nodeRun:${nodeRunId}` });
    await this.executionLog.append("pam.flow.node_started", { programRunId: this.flowId, nodeRunId, nodeType, ...detail }, { causality: { programRunId: this.flowId, nodeRunId, parentNodeRunId: typeof detail.parentNodeRunId === "string" ? detail.parentNodeRunId : undefined, invocationId: typeof detail.invocationId === "string" ? detail.invocationId : undefined } });
  }
  async finishNodeRun(nodeRunId: string, status: string, detail: Record<string, unknown> = {}): Promise<void> {
    const eventType = status === "succeeded" ? "pam.flow.node_completed" : "pam.flow.node_failed";
    await this.executionLog.append(eventType, { programRunId: this.flowId, nodeRunId, status, ...detail }, { causality: { programRunId: this.flowId, nodeRunId, invocationId: typeof detail.invocationId === "string" ? detail.invocationId : undefined, runId: typeof detail.runId === "string" ? detail.runId : undefined, taskId: typeof detail.taskId === "string" ? detail.taskId : undefined } });
  }
  async finishProgramRun(status: FlowAggregateStatus | FlowCallStatus | FlowLoopStatus, output?: Json): Promise<void> {
    if (this.options.terminalMode === "external") return;
    if ((this.runState.terminalSuppressionDepth ?? 0) > 0) return;
    if (!this.runState.programStarted) return;
    if (status === "succeeded" || status === "exhausted") {
      await this.executionLog.append("pam.program_run.completed", { programRunId: this.flowId, output: { status, value: output } }, { eventId: `${this.flowId}:program_run.completed:${randomUUID()}`, causality: { programRunId: this.flowId } });
      this.runState.terminalEmitted = true;
      return;
    }
    if (status === "paused") {
      await this.control.pauseProgramRun(this.flowId, { reason: "flow completed as paused" });
      return;
    }
    if (status === "cancelled") {
      await this.control.cancelProgramRun(this.flowId, { reason: "flow completed as cancelled" });
      this.runState.terminalEmitted = true;
      return;
    }
    await this.executionLog.append("pam.program_run.failed", { programRunId: this.flowId, status, error: status, output }, { eventId: `${this.flowId}:program_run.failed:${randomUUID()}`, causality: { programRunId: this.flowId } });
    this.runState.terminalEmitted = true;
  }
  async withProgramTerminalSuppressed<T>(run: () => Promise<T>): Promise<T> {
    this.runState.terminalSuppressionDepth = (this.runState.terminalSuppressionDepth ?? 0) + 1;
    try { return await run(); }
    finally { this.runState.terminalSuppressionDepth = Math.max(0, (this.runState.terminalSuppressionDepth ?? 1) - 1); }
  }
  private currentNodeScope(): FlowNodeScope | undefined { return this.runState.nodeScopeStack?.[this.runState.nodeScopeStack.length - 1]; }
  async withNodeScope<T>(scope: FlowNodeScope, run: () => Promise<T>): Promise<T> {
    this.runState.nodeScopeStack ??= [];
    this.runState.nodeScopeStack.push(scope);
    try { return await run(); }
    finally { this.runState.nodeScopeStack?.pop(); }
  }
  withCurrentNodeScope(detail: Record<string, unknown>): Record<string, unknown> {
    const scope = this.currentNodeScope();
    return scope ? { parentNodeRunId: scope.parentNodeRunId, ...detail } : detail;
  }
  withCurrentNodeScopeMetadata(metadata: Record<string, unknown>): Json {
    return { ...(this.currentNodeScope()?.metadata as Record<string, unknown> | undefined), ...metadata } as Json;
  }
  async recordBudgetUsage(nodeRunId: string, usage: Json | undefined): Promise<void> {
    const delta = budgetUsageDeltaFromUsage(usage);
    if (Object.keys(delta).length) await this.budgets.consume(this.flowId, delta, { ledgerId: this.options.budgetLedgerId, nodeRunId, primitive: "usage", enforce: false });
  }
  async recordAgentSession(nodeRunId: string, result: FlowCallResult<any>, agentId: string): Promise<void> {
    if (!result.sessionRef?.sessionId && !result.sessionRef?.sessionPath) return;
    await this.sessionContext.selectAgentSession(this.flowId, { nodeRunId, agentId, mode: this.forkedFromInvocationId ? "fork" : "auto", sessionId: result.sessionRef.sessionId, sessionPath: result.sessionRef.sessionPath, metadata: this.withCurrentNodeScopeMetadata({ invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, bindingStatus: result.sessionRef.bindingStatus, interactable: result.sessionRef.interactable }) });
  }
  async checkpoint(label?: string, metadata?: Json, options: FlowCheckpointOptions = {}): Promise<string> {
    await this.ensureProgramRunStarted();
    const checkpoint = await this.control.checkpoint(this.flowId, { label, metadata, nodeRunId: options.nodeRunId, checkpointId: options.checkpointId, stateRef: options.stateRef });
    return checkpoint.checkpointId;
  }
  async observe(input: FlowObservationOptions): Promise<ObservationEnvelopeProjection> {
    await this.ensureProgramRunStarted();
    return new DurableObservationService(this.executionLog).record(this.flowId, input);
  }
  async pause(reason = "Paused by flow runtime"): Promise<void> { await this.ensureProgramRunStarted(); await this.control.pauseProgramRun(this.flowId, { reason }); }
  async resume(reason = "Resumed by flow runtime"): Promise<void> { await this.ensureProgramRunStarted(); await this.control.resumeProgramRunFromCheckpoint(this.flowId, { reason, metadata: { resumeSemantics: "control-state-only", continuesExecution: false } as Json }); }
  async cancel(reason = "Cancelled by flow runtime"): Promise<void> { await this.requestCancel(reason); }
  call<TOutput = unknown>(agentId: string, input: unknown, options: FlowCallOptions = {}): FlowCallBuilder<TOutput> { return new FlowCall<TOutput>(this, agentId, input, options); }
  spawn(agentId: string, input: unknown, options: FlowCallOptions = {}): FlowSpawnBuilder { return new FlowSpawn(this, agentId, input, options); }
  async await<TOutput = unknown>(handle: FlowSpawnHandle | PamSpawnAgentResult["handle"] | { backgroundId?: Id; invocationId?: Id; runId?: Id }, options: FlowAwaitOptions = {}): Promise<FlowAwaitResult<TOutput>> { return this.awaitNow<TOutput>(handle, options); }
  async send(agentId: string, message: string, options: FlowSendOptions = {}): Promise<FlowSendResult> { return this.sendNow(agentId, message, options); }
  chain(): ChainBuilder { return new ChainBuilderImpl(this); }
  async parallel<T extends Record<string, FlowCallBuilder<any>>>(calls: T, options: ParallelOptions = {}): Promise<ParallelResult<T>> {
    const mode = options.mode ?? "all";
    const callCount = Object.keys(calls).length || 1;
    const maxConcurrency = Math.max(1, Math.min(options.maxConcurrency ?? callCount, callCount));
    const entries = Object.entries(calls) as Array<[keyof T & string, FlowCallBuilder<any>]>;
    const results: Record<string, unknown> = {};
    const failures: Record<string, unknown> = {};
    const nodes: FlowGraphNode[] = entries.map(([name]) => ({ id: `parallel:${name}`, type: "parallel.call", label: name }));
    let cursor = 0;
    let raceWinner: string | undefined;
    try {
      await this.ensureProgramRunStarted();
      await this.budgets.consume(this.flowId, { parallelFanout: entries.length, parallelism: maxConcurrency }, { ledgerId: this.options.budgetLedgerId, primitive: "parallel", scopeRef: `programRun:${this.flowId}`, metadata: { mode } });
    } catch (error) {
      if (error instanceof DurableBudgetExceededError) {
        await this.finishProgramRun("blocked", { error: error.message, primitive: "parallel" });
        return { status: "blocked", mode, results: results as ParallelResult<T>["results"], failures: { budget: error.message }, flowGraphRef: undefined };
      }
      throw error;
    }
    const runtime = this;
    async function runOne([name, builder]: [string, FlowCallBuilder<any>]) {
      const nodeRunId = `node-${randomUUID()}`;
      await runtime.startNodeRun(nodeRunId, "parallel.call", { nodeId: `parallel:${name}`, label: name });
      try {
        const result = await runtime.withProgramTerminalSuppressed(() => builder.run());
        results[name] = result;
        const node = nodes.find(n => n.id === `parallel:${name}`)!;
        node.status = result.status; node.invocationId = result.invocationId; node.runId = result.runId;
        await runtime.finishNodeRun(nodeRunId, result.status, { nodeId: `parallel:${name}`, nodeType: "parallel.call", label: name, invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, output: asJson(result.output), error: result.error?.message });
        if (result.status !== "succeeded") failures[name] = result.error ?? result.status;
        else if (!raceWinner) raceWinner = name;
      } catch (error) { const message = error instanceof Error ? error.message : String(error); failures[name] = message; results[name] = { status: "failed", error: { kind: "flow_exception", message, retryable: false } }; const node = nodes.find(n => n.id === `parallel:${name}`)!; node.status = "failed"; await runtime.finishNodeRun(nodeRunId, "failed", { nodeId: `parallel:${name}`, nodeType: "parallel.call", label: name, error: message }); }
    }
    async function worker() { while (cursor < entries.length) { const entry = entries[cursor++]; if (mode === "race" && raceWinner) break; await runOne(entry as any); if (mode === "race" && raceWinner) break; } }
    await Promise.all(Array.from({ length: maxConcurrency }, worker));
    const statuses = Object.values(results).map((r: any) => r?.status ?? "failed");
    const successCount = statuses.filter(s => s === "succeeded").length;
    let status: FlowAggregateStatus;
    if (mode === "settled") status = Object.keys(failures).length ? "failed" : "succeeded";
    else if (mode === "race") status = raceWinner ? "succeeded" : "failed";
    else if (mode === "quorum") status = successCount >= (options.quorum ?? entries.length) ? "succeeded" : "failed";
    else status = Object.keys(failures).length ? aggregateStatuses(statuses) : "succeeded";
    const flowGraphRef = await this.persistGraph("parallel", status, nodes, [], { mode, maxConcurrency, quorum: options.quorum, successCount });
    await this.finishProgramRun(status, { flowGraphRef });
    return { status, mode, results: results as ParallelResult<T>["results"], failures, flowGraphRef };
  }
  async loop<T>(options: LoopOptions<T>): Promise<LoopResult<T>> {
    const maxIterations = Math.max(0, Math.min(options.maxIterations, 100));
    const history: T[] = [];
    const nodes: FlowGraphNode[] = [];
    const edges: FlowGraphEdge[] = [];
    let status: FlowLoopStatus = "exhausted";
    for (let index = 0; index < maxIterations; index++) {
      const nodeId = `loop:${index}`;
      const nodeRunId = `node-${randomUUID()}`;
      const iterationContext = (): LoopIterationContext<T> => ({ index, nodeId, nodeRunId, previous: history[index - 1], history: [...history] });
      nodes.push({ id: nodeId, type: "loop.iteration", label: String(index) });
      if (index > 0) edges.push({ from: `loop:${index - 1}`, to: nodeId, type: "next" });
      try {
        await this.startNodeRun(nodeRunId, "loop.iteration", { nodeId, index });
        await this.executionLog.append("pam.loop.iteration_started", { programRunId: this.flowId, nodeRunId, nodeId, iteration: index, maxIterations }, { causality: { programRunId: this.flowId, nodeRunId } });
      } catch (error) {
        if (error instanceof DurableBudgetExceededError) { status = "blocked"; nodes[nodes.length - 1].status = status; break; }
        if (error instanceof DurableRuntimeControlError) { status = error.kind; nodes[nodes.length - 1].status = status; break; }
        throw error;
      }
      let result: T;
      let resultStatus = "failed";
      try {
        result = await this.withNodeScope({ parentNodeRunId: nodeRunId, metadata: options.loopKind ? { loopKind: options.loopKind, iteration: index, iterationNodeRunId: nodeRunId } as Json : undefined }, () => this.withProgramTerminalSuppressed(() => Promise.resolve(options.body(iterationContext()))));
        history.push(result);
        resultStatus = typeof result === "object" && result && "status" in result ? String((result as any).status) : "succeeded";
      } catch (error) {
        if (!(error instanceof DurableRuntimeControlError || error instanceof DurableBudgetExceededError)) throw error;
        status = error instanceof DurableBudgetExceededError ? "blocked" : error.kind;
        resultStatus = status;
        const message = error instanceof Error ? error.message : String(error);
        const output = { status, error: message };
        nodes[nodes.length - 1].status = resultStatus;
        await this.executionLog.append("pam.loop.iteration_completed", { programRunId: this.flowId, nodeRunId, nodeId, iteration: index, output: asJson(output), status: resultStatus }, { causality: { programRunId: this.flowId, nodeRunId } });
        await this.finishNodeRun(nodeRunId, resultStatus, { nodeId, nodeType: "loop.iteration", index, output: asJson(output), error: message });
        break;
      }
      const metadata = loopIterationMetadata(result);
      nodes[nodes.length - 1].status = resultStatus;
      await this.executionLog.append("pam.loop.iteration_completed", { programRunId: this.flowId, nodeRunId, nodeId, iteration: index, output: asJson(result), status: resultStatus, ...metadata }, { causality: { programRunId: this.flowId, nodeRunId } });
      await this.finishNodeRun(nodeRunId, resultStatus, { nodeId, nodeType: "loop.iteration", index, output: asJson(result), ...metadata });
      if (loopTerminalStatus(resultStatus)) { status = resultStatus; break; }
      if (await options.until?.(result, iterationContext())) { status = "succeeded"; break; }
    }
    const flowGraphRef = await this.persistGraph("loop", status, nodes, edges, { maxIterations, iterations: history.length });
    await this.finishProgramRun(status, { flowGraphRef, iterations: history.length });
    return { status, iterations: history.length, history, last: history[history.length - 1], flowGraphRef };
  }
  thread(name: string): FlowRuntime { return new FlowRuntimeImpl({ ...this.options, store: this.store, flowId: this.flowId, threadName: name, parentInvocationId: this.options.parentInvocationId, cancelRef: this.cancelRef, executionLog: this.executionLog, runState: this.runState }); }
  forkFrom(resultOrInvocation: FlowCallResult<any> | PamCallAgentResult | string): FlowRuntime { return new FlowRuntimeImpl({ ...this.options, store: this.store, flowId: this.flowId, parentInvocationId: invocationIdFrom(resultOrInvocation), forkedFromInvocationId: invocationIdFrom(resultOrInvocation), cancelRef: this.cancelRef, executionLog: this.executionLog, runState: this.runState }); }
  async spawnNow(agentId: string, input: unknown, options: FlowCallOptions): Promise<FlowSpawnHandle> {
    const nodeRunId = `node-${randomUUID()}`;
    await this.startNodeRun(nodeRunId, "spawn", this.withCurrentNodeScope({ nodeId: `spawn:${agentId}`, agentId, input: asJson(input), threadName: this.threadName, forkedFromInvocationId: this.forkedFromInvocationId }));
    try {
      const request = await this.spawnRequest(agentId, input, options);
      const raw = await spawnAgentService(serviceContext(this.store, { executionLog: this.executionLog }), request);
      const handle: FlowSpawnHandle = { backgroundId: raw.backgroundId, invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, agent: raw.agent, status: raw.status, session: raw.session, manifestRef: raw.manifestRef, raw };
      await this.sessionContext.selectAgentSession(this.flowId, { nodeRunId, agentId, mode: this.forkedFromInvocationId ? "fork" : "auto", sessionId: raw.session.sessionId, sessionPath: raw.session.sessionPath, metadata: this.withCurrentNodeScopeMetadata({ invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, backgroundId: raw.backgroundId, bindingStatus: raw.session.bindingStatus, interactable: raw.session.interactable }) });
      await this.store.record("pam.flow.child_invocation", [{ flowId: this.flowId, invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, backgroundId: raw.backgroundId, agentId, status: raw.status, parentInvocationId: this.options.parentInvocationId, threadName: this.threadName, forkedFromInvocationId: this.forkedFromInvocationId }], { runId: raw.runId, inputs: [{ flowId: this.flowId, agentId, backgroundId: raw.backgroundId }], causality: { runId: raw.runId, taskId: raw.taskId } });
      await this.finishNodeRun(nodeRunId, "succeeded", { nodeId: `spawn:${agentId}`, nodeType: "spawn", agentId, invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, backgroundId: raw.backgroundId, output: asJson(handle) });
      return handle;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.finishNodeRun(nodeRunId, "failed", { nodeId: `spawn:${agentId}`, nodeType: "spawn", agentId, error: message });
      throw error;
    }
  }
  async sendNow(agentId: string, message: string, options: FlowSendOptions): Promise<FlowSendResult> {
    const nodeRunId = `node-${randomUUID()}`;
    await this.startNodeRun(nodeRunId, "send", { nodeId: `send:${agentId}`, toAgentId: agentId, fromAgentId: options.fromAgentId ?? this.options.callerAgentId, subject: options.subject, threadName: this.threadName });
    try {
      const raw = await sendMessageService(serviceContext(this.store, { executionLog: this.executionLog }), { toAgentId: agentId, body: message, fromAgentId: options.fromAgentId ?? this.options.callerAgentId, subject: options.subject, runId: options.runId ?? this.flowId, invocationId: options.invocationId ?? this.options.parentInvocationId, metadata: { ...(options.metadata as any), flowId: this.flowId, threadName: this.threadName } });
      const result: FlowSendResult = { status: "sent", messageId: raw.messageId, toAgentId: raw.toAgentId, fromAgentId: raw.fromAgentId, subject: raw.subject, runId: raw.runId, invocationId: raw.invocationId, bodyRef: raw.bodyRef, raw };
      await this.finishNodeRun(nodeRunId, "succeeded", { nodeId: `send:${agentId}`, nodeType: "send", toAgentId: agentId, messageId: raw.messageId, output: asJson(result) });
      return result;
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      await this.finishNodeRun(nodeRunId, "failed", { nodeId: `send:${agentId}`, nodeType: "send", toAgentId: agentId, error: messageText });
      throw error;
    }
  }
  async awaitNow<TOutput>(handle: FlowSpawnHandle | PamSpawnAgentResult["handle"] | { backgroundId?: Id; invocationId?: Id; runId?: Id }, options: FlowAwaitOptions): Promise<FlowAwaitResult<TOutput>> {
    const lookup = { backgroundId: (handle as any).backgroundId, invocationId: (handle as any).invocationId, runId: (handle as any).runId };
    const nodeRunId = `node-${randomUUID()}`;
    await this.startNodeRun(nodeRunId, "await", { nodeId: `await:${lookup.backgroundId ?? lookup.invocationId ?? lookup.runId}`, ...lookup });
    try {
      const raw = await awaitAgentService(serviceContext(this.store, { executionLog: this.executionLog }), { ...lookup, ...options, includeResult: true });
      const status: FlowCallStatus = raw.timedOut ? "timeout" : raw.status === "succeeded" ? "succeeded" : raw.status as FlowCallStatus;
      const structuredOutput = raw.result?.structuredOutput ?? raw.structuredOutput;
      const output = status === "succeeded" ? (structuredOutput?.output as TOutput | undefined) : undefined;
      const error = status === "succeeded" ? undefined : { kind: raw.timedOut ? "timeout" : status, message: raw.error ?? raw.summary, retryable: raw.timedOut || status === "failed" };
      const result: FlowAwaitResult<TOutput> = { status, output, error, timedOut: raw.timedOut, invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, backgroundId: raw.backgroundId, traceRef: raw.resultRef ?? raw.invocationId, session: raw.session, manifestRef: raw.manifestRef, finalResponse: raw.finalResponse, structuredOutput, raw };
      await this.finishNodeRun(nodeRunId, status, { nodeId: `await:${raw.backgroundId}`, nodeType: "await", invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, backgroundId: raw.backgroundId, output: asJson(result), error: error?.message });
      await this.finishProgramRun(status, { invocationId: raw.invocationId, backgroundId: raw.backgroundId, output: asJson(output) });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.finishNodeRun(nodeRunId, "failed", { nodeId: `await:${lookup.backgroundId ?? lookup.invocationId ?? lookup.runId}`, nodeType: "await", ...lookup, error: message });
      throw error;
    }
  }
  private async spawnRequest(agentId: string, input: unknown, options: FlowCallOptions) {
    const typed = await loadTypedAgent(this.store, agentId);
    let task = renderLegacyTask(input);
    let systemPrompt: string | undefined;
    let policy = options.policy;
    let model = options.model;
    if (typed) {
      const parsed = typed.definition.input.parse(input);
      const promptRefs = await loadPromptRefs(this.store);
      systemPrompt = await renderPromptFragment((typed.definition as any).system, { input: parsed, agentId }, promptRefs);
      task = await (typed.definition as any).task({ input: parsed, agentId });
      policy ??= typed.definition.defaults?.policy;
      model ??= typed.definition.defaults?.model;
    }
    return { agent: agentId, task, context: options.context, artifacts: options.artifacts, timeout: options.timeout, timeoutMs: options.timeoutMs, model, mode: options.mode, policy, callerAgentId: this.options.callerAgentId, parentInvocationId: this.options.parentInvocationId, target: "new" as const, systemPrompt, structuredOutput: options.structuredOutput } as any;
  }
  async invoke<TOutput>(agentId: string, input: unknown, options: FlowCallOptions, control: { allowAfterLocalCancel?: boolean } = {}): Promise<FlowCallResult<TOutput>> {
    if (this.isCancelled() && !control.allowAfterLocalCancel) throw new Error("flow execution cancelled before invocation");
    const typed = await loadTypedAgent(this.store, agentId);
    let task = renderLegacyTask(input);
    let systemPrompt: string | undefined;
    let policy = options.policy;
    let model = options.model;
    if (typed) {
      const parsed = typed.definition.input.parse(input);
      if (typed.definition.__pamDefinition === "compositeAgent") return this.invokeComposite<TOutput>(agentId, parsed, typed.definition, options);
      const promptRefs = await loadPromptRefs(this.store);
      systemPrompt = await renderPromptFragment((typed.definition as any).system, { input: parsed, agentId }, promptRefs);
      task = await (typed.definition as any).task({ input: parsed, agentId });
      policy ??= typed.definition.defaults?.policy;
      model ??= typed.definition.defaults?.model;
    }
    const raw = await new InvocationRunner(this.store).run({ agent: agentId, task, context: options.context, artifacts: options.artifacts, timeout: options.timeout, timeoutMs: options.timeoutMs, model, mode: options.mode, policy, callerAgentId: this.options.callerAgentId, parentInvocationId: this.options.parentInvocationId, systemPrompt, structuredOutput: options.structuredOutput });
    const result = this.toFlowResult<TOutput>(raw, agentId);
    await this.recordChildInvocation(result, agentId);
    return result;
  }
  private async invokeComposite<TOutput>(agentId: string, input: unknown, definition: Extract<AgentDefinition, { __pamDefinition: "compositeAgent" }>, options: FlowCallOptions): Promise<FlowCallResult<TOutput>> {
    const task = JSON.stringify(input, null, 2);
    const policy = options.policy ?? definition.defaults?.policy;
    const model = options.model ?? definition.defaults?.model;
    const raw = await new InvocationRunner(this.store).run({
      agent: agentId,
      task,
      context: options.context,
      artifacts: options.artifacts,
      timeout: options.timeout,
      timeoutMs: options.timeoutMs,
      model,
      mode: options.mode,
      policy,
      callerAgentId: this.options.callerAgentId,
      parentInvocationId: this.options.parentInvocationId,
      systemPrompt: `PAM composite agent: ${definition.description}`,
      compositeDefinition: definition,
      compositeInput: input,
      flowId: this.flowId,
      createCompositeFlow: invocationId => new FlowRuntimeImpl({ ...this.options, store: this.store, flowId: this.flowId, parentInvocationId: invocationId, callerAgentId: agentId, threadName: this.threadName, forkedFromInvocationId: this.forkedFromInvocationId, cancelRef: this.cancelRef, executionLog: this.executionLog, runState: this.runState })
    });
    const result = this.toFlowResult<TOutput>(raw, agentId);
    await this.recordChildInvocation(result, agentId);
    return result;
  }
  private toFlowResult<TOutput>(raw: PamCallAgentResult, _agentId: string): FlowCallResult<TOutput> {
    const status = statusFrom(raw);
    const output = status === "succeeded" ? (raw.structuredOutput?.output as TOutput | undefined) : undefined;
    return { status, output, error: errorFrom(raw, status), invocationId: raw.invocationId, runId: raw.runId, taskId: raw.taskId, traceRef: raw.reportPath ?? raw.invocationId, sessionRef: raw.session, usage: raw.usage, manifestRef: raw.manifestRef, raw };
  }
  private async recordChildInvocation(result: FlowCallResult<any>, agentId: string): Promise<void> {
    await this.store.record("pam.flow.child_invocation", [{ flowId: this.flowId, invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, agentId, status: result.status, parentInvocationId: this.options.parentInvocationId, threadName: this.threadName, forkedFromInvocationId: this.forkedFromInvocationId }], { runId: result.runId, inputs: [{ flowId: this.flowId, agentId }], causality: { runId: result.runId, taskId: result.taskId } });
  }
  async persistGraph(kind: string, status: string, nodes: FlowGraphNode[], edges: FlowGraphEdge[], metadata?: Json): Promise<string> {
    const graphId = `flow-graph-${randomUUID()}`;
    const at = now();
    const snapshot: FlowGraphSnapshot = { graphId, flowId: this.flowId, kind, status, createdAt: at, updatedAt: at, nodes, edges, metadata };
    await new RuntimeRepo(this.store).recordFlowGraph(snapshot as any);
    await this.store.record("pam.flow.graph_snapshot", [snapshot as unknown as Json], { runId: this.flowId, inputs: [{ flowId: this.flowId, kind }] });
    return `state:flowGraphs:${graphId}`;
  }
}

export function createFlow(options: CreateFlowOptions = {}): FlowRuntime { return new FlowRuntimeImpl(options); }
export const flow: FlowRuntime = createFlow();
