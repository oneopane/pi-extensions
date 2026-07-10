import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { FlowCallBuilder, FlowCallOptions, FlowCallResult, FlowExecution, FlowRuntime, ParallelOptions } from "../flow";
import type { ObservationEnvelopeProjection } from "../kernel";
import type { MeshStore } from "../store";
import type { Json, StructuredOutputConfig } from "../types";
import { resolveScratchpadPolicy } from "./policy";
import type { PamScratchpadAgentOptions, PamScratchpadChildInvocationRef, PamScratchpadContext, PamScratchpadContextHooks, PamScratchpadContextState, PamScratchpadEvidenceEnvelope, PamScratchpadInlineAgentRef, PamScratchpadInlineAgentSpec, PamScratchpadLogRecord, PamScratchpadParallelOptions, PamScratchpadPhaseRecord, PamScratchpadMode, PamScratchpadWorktreeScope } from "./types";
import { computeWorktreeScope, snapshotWorktree } from "./worktreeScope";

const TEXT_LIMIT = 2_000;
const METADATA_LIMIT = 12_000;
const RAW_FIELD_NAMES = new Set(["rawOutput", "raw", "stdout", "stderr", "content", "output"]);
const DEFAULT_PIPELINE_CONCURRENCY = 4;
const INLINE_AGENT_INSTRUCTIONS_LIMIT = 16_000;

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "agent";
}

function inlineAgentDurableId(sourceHash: string, localId: string): string {
  return `pam-scratchpad-inline-${sourceHash.slice(0, 12) || "source"}-${slug(localId)}`;
}

function structuredOutputConfig(schema: PamScratchpadAgentOptions["outputSchema"] | PamScratchpadInlineAgentSpec["outputSchema"]): StructuredOutputConfig | undefined {
  return schema ? { outputSchema: schema, required: true, maxRepairAttempts: 1 } : undefined;
}

function capText(value: string, limit = TEXT_LIMIT): string {
  return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertNoRawEmbedded(value: unknown, path = "metadata", depth = 0): void {
  if (value === undefined || value === null || depth > 8) return;
  if (typeof value === "string" && value.length > METADATA_LIMIT) throw new Error(`${path} is too large for a scratchpad observation; store raw output as an artifact/context/rawOutput ref.`);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertNoRawEmbedded(value[i], `${path}[${i}]`, depth + 1);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, nested] of Object.entries(value)) {
    if (RAW_FIELD_NAMES.has(key)) throw new Error(`${path}.${key} embeds raw output; use refs/rawOutputRefs instead.`);
    assertNoRawEmbedded(nested, `${path}.${key}`, depth + 1);
  }
}

function toJson(value: unknown): Json {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value)) as Json;
}

function safeMetadata(value: unknown): Json | undefined {
  if (value === undefined) return undefined;
  assertNoRawEmbedded(value);
  const json = toJson(value);
  const encoded = JSON.stringify(json);
  if (encoded.length > METADATA_LIMIT) throw new Error("Scratchpad observation metadata is too large; store large outputs as refs.");
  return json;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function refFromManifest(manifestRef: unknown): string | undefined {
  if (!manifestRef) return undefined;
  if (typeof manifestRef === "string") return manifestRef.startsWith("manifest:") ? manifestRef : `manifest:${manifestRef}`;
  if (isRecord(manifestRef)) {
    const path = typeof manifestRef.path === "string" ? manifestRef.path : undefined;
    const id = typeof manifestRef.id === "string" ? manifestRef.id : undefined;
    return path ? `manifest:${path}` : id ? `manifest:${id}` : undefined;
  }
  return undefined;
}

function refFromSession(sessionRef: unknown): string | undefined {
  if (!isRecord(sessionRef)) return undefined;
  const id = typeof sessionRef.sessionId === "string" ? sessionRef.sessionId : undefined;
  const path = typeof sessionRef.sessionPath === "string" ? sessionRef.sessionPath : undefined;
  return id ? `session:${id}` : path ? `session:${path}` : undefined;
}

function isFlowBuilder(value: unknown): value is FlowCallBuilder<any> {
  return !!value && typeof value === "object" && typeof (value as any).run === "function" && typeof (value as any).start === "function";
}

async function awaitBuilderOrValue(value: unknown): Promise<unknown> {
  if (isFlowBuilder(value)) return value.run();
  return await value as unknown;
}

function statusOf(value: unknown): string {
  return isRecord(value) && typeof value.status === "string" ? value.status : "succeeded";
}

function aggregateStatuses(statuses: string[]): string {
  if (statuses.some(s => s === "blocked")) return "blocked";
  if (statuses.some(s => s === "cancelled")) return "cancelled";
  if (statuses.some(s => s === "timeout")) return "timeout";
  if (statuses.some(s => s === "output_invalid")) return "output_invalid";
  if (statuses.some(s => s === "failed")) return "failed";
  return "succeeded";
}

function isFlowCallResultLike(value: unknown): value is FlowCallResult<any> {
  return isRecord(value)
    && typeof value.status === "string"
    && typeof value.invocationId === "string"
    && typeof value.runId === "string"
    && "raw" in value;
}

function findFlowCallResultPath(value: unknown, path = "input", depth = 0): string | undefined {
  if (depth > 8 || value === null || value === undefined) return undefined;
  if (isFlowCallResultLike(value)) return path;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findFlowCallResultPath(value[i], `${path}[${i}]`, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const [key, nested] of Object.entries(value)) {
    const found = findFlowCallResultPath(nested, `${path}.${key}`, depth + 1);
    if (found) return found;
  }
  return undefined;
}

function outputOnlyValue<TOutput = unknown>(value: unknown, depth = 0): TOutput {
  if (isFlowCallResultLike(value)) return value.output as TOutput;
  if (depth > 8 || value === null || value === undefined) return value as TOutput;
  if (Array.isArray(value)) return value.map(item => outputOnlyValue(item, depth + 1)) as TOutput;
  if (!isRecord(value)) return value as TOutput;
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) out[key] = outputOnlyValue(nested, depth + 1);
  return out as TOutput;
}

function builderRecord(input: unknown): input is Record<string, FlowCallBuilder<any>> {
  return isRecord(input) && Object.values(input).length > 0 && Object.values(input).every(isFlowBuilder);
}

function valuesForRefs(input: PamScratchpadEvidenceEnvelope): string[] {
  return unique([
    ...(input.refs ?? []),
    ...(input.artifactRefs ?? []),
    ...(input.contextRefs ?? []),
    ...(input.rawOutputRefs ?? []),
    ...(input.childInvocationIds ?? []).map(id => `invocation:${id}`)
  ].map(String));
}

function isCancellationOrTimeout(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel|timed?\s*out|timeout/i.test(message);
}

async function runBounded<T>(entries: Array<[string, () => Promise<T>]>, maxConcurrency: number): Promise<Record<string, T>> {
  const results: Record<string, T> = {};
  let cursor = 0;
  async function worker() {
    while (cursor < entries.length) {
      const [key, thunk] = entries[cursor++];
      results[key] = await thunk();
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(maxConcurrency, entries.length || 1)) }, worker));
  return results;
}

export function createPamScratchpadContext<TInput>(input: TInput, flow: FlowRuntime, options: { sourceHash?: string; policy?: string; mode?: PamScratchpadMode; store?: MeshStore } & PamScratchpadContextHooks = {}): { scratchpadContext: PamScratchpadContext<TInput>; state: PamScratchpadContextState } {
  const state: PamScratchpadContextState = {
    sourceHash: options.sourceHash ?? "",
    defaultPolicy: resolveScratchpadPolicy(options.policy, options.mode, "read-only")!,
    observationRefs: [],
    evidenceRefs: new Set(),
    childInvocationRefs: [],
    inlineAgentRefs: [],
    inlineAgents: new Map(),
    phases: [],
    logs: [],
    trackedInvocations: new Set(),
    handoffWarnings: new Set()
  };

  const worktreeCwd = options.store?.cwd;

  async function notifyStateChange(): Promise<void> {
    await options.onStateChange?.();
  }

  async function observe(kind: string, input: PamScratchpadEvidenceEnvelope & { label?: string; agentId?: string } = {}): Promise<ObservationEnvelopeProjection> {
    const metadata = safeMetadata(input.metadata) as Record<string, unknown> | undefined;
    const currentPhase = state.currentPhase?.title;
    const projection = await flow.observe({
      status: input.status ?? "ok",
      summary: input.summary ? capText(input.summary) : undefined,
      modelVisibleSummary: input.modelVisibleSummary ? capText(input.modelVisibleSummary, 1_000) : undefined,
      refs: input.refs,
      artifactRefs: input.artifactRefs,
      contextRefs: input.contextRefs,
      rawOutputRefs: input.rawOutputRefs,
      childInvocationIds: input.childInvocationIds,
      omittedBytes: input.omittedBytes,
      costDelta: input.costDelta,
      confidence: input.confidence,
      metadata: {
        ...(metadata ?? {}),
        pamScratchpad: {
          kind,
          sourceHash: state.sourceHash,
          phase: kind === "phase" ? input.summary : currentPhase,
          label: input.label,
          agentId: input.agentId
        }
      } as Json
    });
    const ref = `observation:${projection.observationId}`;
    state.observationRefs.push(ref);
    if (kind === "evidence") state.evidenceRefs.add(ref);
    return projection;
  }

  async function trackAgentResult(requestedAgentId: string, label: string | undefined, result: FlowCallResult<any>, policy?: string, durableAgentId?: string, worktreeScope?: PamScratchpadWorktreeScope): Promise<FlowCallResult<any>> {
    if (!result?.invocationId || state.trackedInvocations.has(result.invocationId)) return result;
    state.trackedInvocations.add(result.invocationId);
    const ref: PamScratchpadChildInvocationRef = { agentId: requestedAgentId, status: result.status, invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, manifestRef: result.manifestRef, sessionRef: result.sessionRef, label, phase: state.currentPhase?.title, policy: policy ?? state.defaultPolicy, worktreeScope };
    state.childInvocationRefs.push(ref);
    const refs = unique([
      `invocation:${result.invocationId}`,
      durableAgentId ? `agent:${durableAgentId}` : undefined,
      result.runId ? `run:${result.runId}` : undefined,
      result.taskId ? `task:${result.taskId}` : undefined,
      refFromManifest(result.manifestRef),
      refFromSession(result.sessionRef)
    ].filter((value): value is string => !!value));
    for (const value of refs) state.evidenceRefs.add(value);
    await observe("agent", {
      status: result.status === "succeeded" ? "ok" : result.status,
      summary: `${label ? `${label}: ` : ""}${requestedAgentId} ${result.status}`,
      refs,
      childInvocationIds: [result.invocationId],
      agentId: requestedAgentId,
      label,
      metadata: { agentId: requestedAgentId, durableAgentId, label, policy: policy ?? state.defaultPolicy, status: result.status, worktreeScope }
    });
    await notifyStateChange();
    return result;
  }

  function normalizeInlineSpec(agentIdOrSpec: string | PamScratchpadInlineAgentSpec, maybeSpec?: Omit<PamScratchpadInlineAgentSpec, "id">): PamScratchpadInlineAgentSpec {
    const spec = typeof agentIdOrSpec === "string" ? { ...(maybeSpec ?? {}), id: agentIdOrSpec } : agentIdOrSpec;
    if (!spec.id || typeof spec.id !== "string" || !spec.id.trim()) throw new Error("ctx.defineAgent requires an inline agent id.");
    const localId = spec.id.trim();
    if (!spec.instructions || typeof spec.instructions !== "string" || !spec.instructions.trim()) throw new Error(`ctx.defineAgent(${JSON.stringify(localId)}) requires non-empty instructions.`);
    if (spec.instructions.length > INLINE_AGENT_INSTRUCTIONS_LIMIT) throw new Error(`ctx.defineAgent(${JSON.stringify(localId)}) instructions exceed ${INLINE_AGENT_INSTRUCTIONS_LIMIT} characters; store large context as refs.`);
    return { ...spec, id: localId, instructions: spec.instructions.trim() };
  }

  async function defineInlineAgent(agentIdOrSpec: string | PamScratchpadInlineAgentSpec, maybeSpec?: Omit<PamScratchpadInlineAgentSpec, "id">): Promise<PamScratchpadInlineAgentRef> {
    if (!options.store) throw new Error("Scratchpad inline agents require a MeshStore-backed context.");
    const spec = normalizeInlineSpec(agentIdOrSpec, maybeSpec);
    const existing = state.inlineAgents.get(spec.id);
    if (existing) return existing;
    const policy = resolveScratchpadPolicy(spec.policy, spec.mode, state.defaultPolicy)!;
    const durableAgentId = inlineAgentDurableId(state.sourceHash, spec.id);
    await new RuntimeRepo(options.store).ensureOrUpdateAgentRecord({
      agentId: durableAgentId,
      role: `scratchpad:${spec.id}`,
      cwd: options.store.cwd,
      model: spec.model,
      systemPrompt: spec.instructions,
      maxDepth: spec.maxDepth ?? 1,
      executionPolicy: { policyId: policy, dispatchBackend: "sdk" }
    });
    const projection = await observe("defineAgent", {
      status: "ok",
      summary: `Defined inline scratchpad agent ${spec.id}`,
      refs: [`agent:${durableAgentId}`],
      agentId: spec.id,
      metadata: { localId: spec.id, durableAgentId, description: spec.description, policy, model: spec.model }
    });
    const ref: PamScratchpadInlineAgentRef = { localId: spec.id, agentId: durableAgentId, policy, model: spec.model, observationRef: `observation:${projection.observationId}` };
    state.inlineAgents.set(spec.id, ref);
    state.inlineAgentRefs.push(ref);
    state.evidenceRefs.add(`agent:${durableAgentId}`);
    await notifyStateChange();
    return ref;
  }

  function trackedBuilder<TOutput>(agent: string | PamScratchpadInlineAgentSpec, inputValue: unknown, options: PamScratchpadAgentOptions = {}): FlowCallBuilder<TOutput> {
    const inlineSpec = typeof agent === "string" ? undefined : normalizeInlineSpec(agent);
    const requestedAgentId = inlineSpec?.id ?? agent as string;
    const callOptions: FlowCallOptions = {
      policy: options.policy ?? inlineSpec?.policy ?? resolveScratchpadPolicy(undefined, options.mode ?? inlineSpec?.mode, state.inlineAgents.get(requestedAgentId)?.policy ?? state.defaultPolicy)!,
      model: options.model ?? inlineSpec?.model,
      timeoutMs: options.timeoutMs,
      artifacts: options.artifacts,
      context: options.context,
      structuredOutput: structuredOutputConfig(options.outputSchema ?? inlineSpec?.outputSchema)
    };
    let retryOptions: any;
    let fallbackSet = false;
    let fallbackOutput: TOutput | undefined;
    async function effectiveAgentId(): Promise<string> {
      if (inlineSpec) return (await defineInlineAgent(inlineSpec)).agentId;
      return state.inlineAgents.get(requestedAgentId)?.agentId ?? requestedAgentId;
    }
    async function warnIfFullResultInput(): Promise<void> {
      const inputPath = findFlowCallResultPath(inputValue);
      if (!inputPath) return;
      const key = `${requestedAgentId}:${options.label ?? ""}:${inputPath}`;
      if (state.handoffWarnings.has(key)) return;
      state.handoffWarnings.add(key);
      await observe("handoffWarning", {
        status: "warning",
        summary: `${options.label ? `${options.label}: ` : ""}${requestedAgentId} input includes a full child result at ${inputPath}; pass child.output or ctx.outputOnly(child) instead.`,
        agentId: requestedAgentId,
        label: options.label,
        metadata: { agentId: requestedAgentId, label: options.label, inputPath, recommendation: "ctx.outputOnly(child)" }
      });
      await notifyStateChange();
    }

    async function baseRun(): Promise<FlowCallResult<TOutput>> {
      await warnIfFullResultInput();
      const durableAgentId = await effectiveAgentId();
      const beforeWorktree = snapshotWorktree(worktreeCwd);
      const base = flow.call<TOutput>(durableAgentId, inputValue ?? {}, callOptions);
      if (retryOptions) base.retry(retryOptions);
      if (fallbackSet) base.fallback(fallbackOutput as TOutput);
      const result = await base.run();
      const worktreeScope = computeWorktreeScope(beforeWorktree, snapshotWorktree(worktreeCwd));
      return await trackAgentResult(requestedAgentId, options.label, result, callOptions.policy, durableAgentId, worktreeScope);
    }
    const wrapper: FlowCallBuilder<TOutput> = {
      withPolicy(policy: string) { callOptions.policy = policy; return wrapper; },
      withArtifacts(artifacts: string[]) { callOptions.artifacts = artifacts; return wrapper; },
      timeout(ms: number) { callOptions.timeoutMs = ms; return wrapper; },
      retry(nextRetryOptions: any) { retryOptions = nextRetryOptions; return wrapper; },
      fallback(output: TOutput) { fallbackSet = true; fallbackOutput = output; return wrapper; },
      async run() { return await baseRun(); },
      start(): FlowExecution<TOutput> {
        return { events: (async function* () {})(), result: baseRun(), cancel: async () => undefined };
      },
      then(onfulfilled, onrejected) { return wrapper.run().then(onfulfilled, onrejected); }
    };
    return wrapper;
  }

  async function parallel(inputValue: Record<string, FlowCallBuilder<any> | (() => unknown)> | Array<FlowCallBuilder<any> | (() => unknown)>, opts: PamScratchpadParallelOptions = {}): Promise<unknown> {
    const optionsForFlow: ParallelOptions = { mode: opts.mode, maxConcurrency: opts.maxConcurrency, quorum: opts.quorum };
    if (builderRecord(inputValue)) return flow.parallel(inputValue, optionsForFlow as any);
    const entries = Array.isArray(inputValue)
      ? inputValue.map((value, index) => [String(index), value] as const)
      : Object.entries(inputValue ?? {});
    const maxConcurrency = Math.max(1, Math.min(opts.maxConcurrency ?? (entries.length || 1), entries.length || 1));
    const results: Record<string, unknown> = {};
    const failures: Record<string, unknown> = {};
    await runBounded(entries.map(([key, value]) => [key, async () => {
      try {
        if (!isFlowBuilder(value) && typeof value !== "function") throw new Error("ctx.parallel accepts only ctx.agent builders or callback thunks in the scratchpad MVP.");
        const produced = typeof value === "function" ? value() : value;
        if (!isFlowBuilder(produced) && isRecord(produced) && typeof (produced as any).then === "function") throw new Error("Raw generic promises are deferred in ctx.parallel; use ctx.agent builders or thunks.");
        const result = await awaitBuilderOrValue(produced);
        results[key] = result;
        const status = statusOf(result);
        if (status !== "succeeded") failures[key] = status;
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures[key] = message;
        results[key] = { status: "failed", error: { kind: "scratchpad_parallel", message, retryable: false } };
        return results[key];
      }
    }] as [string, () => Promise<unknown>]), maxConcurrency);
    const statuses = Object.values(results).map(statusOf);
    const successCount = statuses.filter(status => status === "succeeded").length;
    const mode = opts.mode ?? "all";
    const status = mode === "race" ? (successCount > 0 ? "succeeded" : "failed")
      : mode === "quorum" ? (successCount >= (opts.quorum ?? entries.length) ? "succeeded" : "failed")
      : mode === "settled" ? (Object.keys(failures).length ? "failed" : "succeeded")
      : Object.keys(failures).length ? aggregateStatuses(statuses) : "succeeded";
    return { status, mode, results: Array.isArray(inputValue) ? entries.map(([key]) => results[key]) : results, failures };
  }

  async function pipeline<TItem>(items: TItem[], ...stages: Array<(value: unknown, item: TItem, index: number) => unknown>): Promise<unknown[]> {
    if (!Array.isArray(items)) throw new Error("ctx.pipeline items must be an array in the scratchpad MVP.");
    if (!stages.length || stages.some(stage => typeof stage !== "function")) throw new Error("ctx.pipeline requires callback literal stages.");
    const entries = items.map((item, index) => [String(index), async () => {
      let value: unknown = item;
      try {
        for (const stage of stages) value = await awaitBuilderOrValue(stage(value, item, index));
        return value;
      } catch (error) {
        if (isCancellationOrTimeout(error)) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const obs = await observe("pipeline", { status: "failed", summary: `Pipeline item ${index} failed: ${capText(message, 500)}`, metadata: { itemIndex: index, error: message } });
        state.evidenceRefs.add(`observation:${obs.observationId}`);
        await notifyStateChange();
        return null;
      }
    }] as [string, () => Promise<unknown>]);
    const results = await runBounded(entries, DEFAULT_PIPELINE_CONCURRENCY);
    return items.map((_item, index) => results[String(index)] ?? null);
  }

  const scratchpadContext: PamScratchpadContext<TInput> = Object.freeze({
    input,
    defineAgent: defineInlineAgent as PamScratchpadContext<TInput>["defineAgent"],
    agent: trackedBuilder,
    parallel,
    pipeline,
    async phase(title: string, metadata?: Json) {
      if (state.currentPhase?.status === "running") state.currentPhase.status = "succeeded";
      const record: PamScratchpadPhaseRecord = { title: capText(String(title)), status: "running", metadata: safeMetadata(metadata) };
      state.currentPhase = record;
      const projection = await observe("phase", { summary: record.title, metadata: record.metadata });
      record.observationRef = `observation:${projection.observationId}`;
      state.phases.push(record);
      await notifyStateChange();
      return record;
    },
    async log(message: string, metadata?: Json) {
      const record: PamScratchpadLogRecord = { message: capText(String(message)), metadata: safeMetadata(metadata), phase: state.currentPhase?.title };
      const projection = await observe("log", { summary: record.message, metadata: record.metadata });
      record.observationRef = `observation:${projection.observationId}`;
      state.logs.push(record);
      await notifyStateChange();
      return record;
    },
    async evidence(envelope: PamScratchpadEvidenceEnvelope) {
      assertNoRawEmbedded(envelope);
      const projection = await observe("evidence", { ...envelope, summary: envelope.summary ? capText(envelope.summary) : undefined });
      const ref = `observation:${projection.observationId}`;
      state.evidenceRefs.add(ref);
      for (const value of valuesForRefs(envelope)) state.evidenceRefs.add(value);
      await notifyStateChange();
      return ref;
    },
    evidenceRefs() { return [...state.evidenceRefs]; },
    outputOnly<TOutput = unknown>(value: unknown): TOutput { return outputOnlyValue<TOutput>(value); }
  });

  return { scratchpadContext, state };
}
