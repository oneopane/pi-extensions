import path from "node:path";
import vm from "node:vm";
import type { Node } from "acorn";
import { parse } from "acorn";
import type { TSchema } from "typebox";
import {
  type AgentRunOptions,
  type PreparedAgentExecution,
  WorkflowAgent,
  type WorkflowAgentOptions,
  type WorkflowAgentSessionEvent,
} from "./agent.js";
import {
  type WorkflowAgentArtifactHandle,
  type WorkflowAgentCacheMetadata,
  type WorkflowAgentReuseMode,
  WorkflowArtifactStore,
  type WorkflowArtifactSummary,
} from "./artifacts.js";
import {
  createExecutionProvenance,
  type WorkflowExecutionDefaults,
  type WorkflowExecutionProvenance,
  type WorkflowExecutionResolutionError,
} from "./execution-resolution.js";
import { createLoopRuntime, type LoopAgentRunner, type LoopRuntimeEvent, type LoopRuntimeResult } from "./loop.js";
import type { AgentLoopAction, AgentToolMode, LoopSpec } from "./loop-types.js";
import { sha256Json } from "./stable-json.js";
import { createToolsForMode } from "./tool-modes.js";

export interface WorkflowMetaPhase {
  title: string;
  detail?: string;
  model?: string;
}

/**
 * The thinking-level vocabulary supported by this package's resolved Pi SDK dependency.
 * Keep this in sync with the dependency before accepting additional levels.
 */
export const WORKFLOW_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;
export type WorkflowThinkingLevel = (typeof WORKFLOW_THINKING_LEVELS)[number];

export interface WorkflowDurableLoopMeta {
  stateVersion: string;
  stateSchema: unknown;
}

export interface WorkflowDurableMeta {
  loop?: WorkflowDurableLoopMeta;
}

export interface WorkflowMeta {
  name: string;
  description: string;
  whenToUse?: string;
  phases?: WorkflowMetaPhase[];
  durable?: WorkflowDurableMeta;
}

export interface WorkflowAgentStartEvent {
  label: string;
  phase?: string;
  prompt: string;
  model?: string;
  key?: string;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  source?: "direct" | "loop";
  agentId?: number;
  artifactRef?: string;
  promptRef?: string;
  cache?: WorkflowAgentCacheMetadata;
  execution: WorkflowExecutionProvenance;
}

export interface WorkflowAgentEndEvent {
  label: string;
  phase?: string;
  result: unknown;
  key?: string;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  source?: "direct" | "loop";
  agentId?: number;
  artifactRef?: string;
  resultRef?: string;
  errorRef?: string;
  cached?: boolean;
  cache?: WorkflowAgentCacheMetadata;
  execution: WorkflowExecutionProvenance;
}

export interface WorkflowAgentResolvedEvent {
  label: string;
  phase?: string;
  agentId?: number;
  execution: WorkflowExecutionProvenance & { effective: NonNullable<WorkflowExecutionProvenance["effective"]> };
}

export interface WorkflowRunOptions extends WorkflowAgentOptions {
  args?: unknown;
  agent?: Pick<WorkflowAgent, "run"> & Partial<Pick<WorkflowAgent, "prepareExecution">>;
  concurrency?: number;
  tokenBudget?: number | null;
  /** Explicit host mapping from runtime phase title to phase/role defaults. */
  phaseExecutionDefaults?: Readonly<Record<string, WorkflowExecutionDefaults>>;
  signal?: AbortSignal;
  loopStoreRoot?: string;
  artifactStore?: WorkflowArtifactStore;
  artifactRoot?: string;
  runId?: string;
  onLog?: (message: string) => void;
  onPhase?: (title: string) => void;
  onAgentStart?: (event: WorkflowAgentStartEvent) => void;
  onAgentEnd?: (event: WorkflowAgentEndEvent) => void;
  onAgentResolved?: (event: WorkflowAgentResolvedEvent) => void;
  onAgentSessionEvent?: (event: {
    label: string;
    phase?: string;
    event: WorkflowAgentSessionEvent;
    agentId?: number;
    artifactRef?: string;
  }) => void;
  onLoopEvent?: (event: LoopRuntimeEvent) => void;
}

export interface WorkflowRunResult<T = unknown> {
  meta: WorkflowMeta;
  result: T;
  logs: string[];
  phases: string[];
  agentCount: number;
  loopCount: number;
  loopActionCount: number;
  loopExecutedActionCount: number;
  loopCachedActionCount: number;
  durationMs: number;
  artifactManifestPath?: string;
  artifactRunDir?: string;
  workflowResultRef?: string;
  artifactSummary?: WorkflowArtifactSummary;
}

export type AgentReuseMode = WorkflowAgentReuseMode;

export interface AgentOptions<TSchemaDef extends TSchema | undefined = TSchema | undefined> {
  label?: string;
  phase?: string;
  key?: string;
  schema?: TSchemaDef;
  /** Requested Pi/CLI-compatible model reference. */
  model?: string;
  /** Optional descriptive orchestration label; the generic runtime does not infer profile semantics. */
  executionProfile?: string;
  /** Requested supported Pi thinking level. */
  thinkingLevel?: WorkflowThinkingLevel;
  mode?: AgentToolMode;
  reuse?: AgentReuseMode;
}

interface RuntimeState {
  currentPhase?: string;
  logs: string[];
  phases: string[];
  agentCount: number;
  loopCount: number;
  loopActionCount: number;
  loopExecutedActionCount: number;
  loopCachedActionCount: number;
  spent: number;
}

type AnyNode = Node & { [key: string]: any; start: number; end: number };

const NONDETERMINISM_ERROR =
  "Workflow scripts must be deterministic: Date.now()/Math.random()/new Date() are unavailable";

export async function runWorkflow<T = unknown>(
  script: string,
  options: WorkflowRunOptions = {},
): Promise<WorkflowRunResult<T>> {
  const started = Date.now();
  const { meta, body } = parseWorkflowScript(script);
  const cwd = options.cwd ?? process.cwd();
  const state: RuntimeState = {
    logs: [],
    phases: [],
    agentCount: 0,
    loopCount: 0,
    loopActionCount: 0,
    loopExecutedActionCount: 0,
    loopCachedActionCount: 0,
    spent: 0,
  };
  const agentRunner = options.agent ?? new WorkflowAgent(options);
  const argsHash = options.args === undefined ? undefined : sha256Json(options.args);
  const artifactStore =
    options.artifactStore ??
    (options.artifactRoot && options.runId
      ? await WorkflowArtifactStore.create({
          artifactRoot: options.artifactRoot,
          runId: options.runId,
          workflowName: meta.name,
          workflowDescription: meta.description,
          cwd,
          argsHash,
        })
      : undefined);
  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 8) - 2), 16),
  );
  const limiter = createLimiter(concurrency);
  const pendingAgentRuns = new Set<Promise<unknown>>();
  const loopAgentPhases = new Map<string, string | undefined>();
  const loopAgentArtifacts = new Map<string, WorkflowAgentArtifactHandle>();

  const log = (message: string) => {
    const text = String(message);
    state.logs.push(text);
    options.onLog?.(text);
  };

  const phase = (title: unknown) => {
    const text = requireString(title, "phase title");
    state.currentPhase = text;
    if (!state.phases.includes(text)) state.phases.push(text);
    options.onPhase?.(text);
  };

  const budget = Object.freeze({
    total: options.tokenBudget ?? null,
    spent: () => state.spent,
    remaining: () => (options.tokenBudget == null ? Infinity : Math.max(0, options.tokenBudget - state.spent)),
  });

  const throwIfAborted = () => {
    if (options.signal?.aborted) throw new Error("workflow aborted");
  };

  const agent = async (prompt: unknown, agentOptions: unknown = {}) => {
    throwIfAborted();
    if (budget.total !== null && budget.remaining() <= 0) throw new Error("workflow token budget exhausted");
    const taskPrompt = requireString(prompt, "agent prompt");
    const normalizedOptions = normalizeAgentOptions(agentOptions);
    const assignedPhase = normalizedOptions.phase ?? state.currentPhase;
    const agentIndex = state.agentCount + 1;
    const requestedLabel = normalizedOptions.label?.trim();
    const label = requestedLabel || defaultAgentLabel(assignedPhase, agentIndex);
    const agentKey = normalizedOptions.key?.trim() || label;
    const reuse = normalizedOptions.reuse ?? "off";
    if (reuse === "required" && normalizedOptions.mode !== undefined && normalizedOptions.mode !== "read") {
      throw new TypeError("agent reuse: 'required' requires mode: 'read'");
    }
    if (reuse === "required" && !artifactStore) {
      throw new Error("agent reuse: 'required' requires workflow artifacts to be enabled");
    }
    const instructions = buildAgentInstructions(assignedPhase);
    const phaseExecutionDefaults = assignedPhase ? options.phaseExecutionDefaults?.[assignedPhase] : undefined;
    const runOptions: AgentRunOptions<any> = {
      label,
      schema: normalizedOptions.schema,
      mode: normalizedOptions.mode,
      model: normalizedOptions.model,
      executionProfile: normalizedOptions.executionProfile,
      thinkingLevel: normalizedOptions.thinkingLevel,
      phaseExecutionDefaults,
      signal: options.signal,
      instructions,
    };
    if (normalizedOptions.mode) {
      runOptions.tools = createToolsForMode(cwd, normalizedOptions.mode);
      runOptions.replaceTools = true;
      runOptions.trustedBuiltinTools = true;
    }
    let preparedExecution: PreparedAgentExecution | undefined;
    let execution: WorkflowExecutionProvenance;
    if (agentRunner.prepareExecution) {
      preparedExecution = agentRunner.prepareExecution(runOptions);
      runOptions.preparedExecution = preparedExecution;
      execution = preparedExecution.resolution.provenance;
    } else {
      execution = createExecutionProvenance(
        {
          executionProfile: normalizedOptions.executionProfile,
          model: normalizedOptions.model,
          thinkingLevel: normalizedOptions.thinkingLevel,
          mode: normalizedOptions.mode,
        },
        normalizedOptions.schema !== undefined,
        {
          profiles: options.executionProfiles,
          phaseDefaults: phaseExecutionDefaults,
          workflowDefaults: options.workflowExecutionDefaults ?? options.executionDefaults,
          parent: { thinkingLevel: options.session?.thinkingLevel },
          parentModel: options.session?.model,
        },
      );
    }
    state.agentCount++;
    const selectedMode = execution.selected.mode;
    if (reuse === "required" && selectedMode !== "read") {
      throw new TypeError("agent reuse: 'required' requires mode: 'read'");
    }
    const cacheEnabled = selectedMode === "read" && reuse !== "off";
    const cacheHash =
      artifactStore && cacheEnabled
        ? directAgentCacheHash({
            workflowName: meta.name,
            agentKey,
            prompt: taskPrompt,
            label,
            phase: assignedPhase,
            schema: normalizedOptions.schema,
            mode: "read",
            execution,
            instructions,
            argsHash: argsHash ?? null,
            cwd,
          })
        : undefined;
    const cacheRef = cacheHash ? artifactStore?.cacheRef({ workflowName: meta.name, agentKey, cacheHash }) : undefined;
    const initialCache = initialCacheMetadata(normalizedOptions, cacheHash, cacheRef);
    const artifactHandle = artifactStore?.reserveAgent({
      sequence: agentIndex,
      key: agentKey,
      label,
      phase: assignedPhase,
      source: "direct",
      prompt: taskPrompt,
      mode: selectedMode,
      reuse,
      model: execution.selected.model,
      cacheHash,
      execution,
    });
    const run = limiter(async () => {
      let currentCache: WorkflowAgentCacheMetadata | undefined = initialCache;
      try {
        throwIfAborted();
        if (artifactStore && artifactHandle) {
          await artifactStore.startAgent(artifactHandle, taskPrompt, { cache: currentCache });
        }
        options.onAgentStart?.({
          label,
          phase: assignedPhase,
          prompt: taskPrompt,
          model: execution.selected.model,
          key: agentKey,
          mode: selectedMode,
          reuse,
          source: "direct",
          agentId: artifactHandle?.id,
          artifactRef: artifactHandle?.dirRef,
          promptRef: artifactHandle?.promptRef,
          cache: currentCache,
          execution,
        });

        if (artifactStore && artifactHandle && cacheEnabled && cacheHash) {
          const cached = await artifactStore.readCache({ workflowName: meta.name, agentKey, cacheHash });
          if (cached) {
            currentCache = { policy: reuse, status: "hit", hash: cacheHash, ref: cacheRef };
            const record = await artifactStore.completeAgent(artifactHandle, cached.result, {
              cached: true,
              cache: currentCache,
            });
            state.spent += estimateTokens(cached.result);
            options.onAgentEnd?.({
              label,
              phase: assignedPhase,
              result: cached.result,
              key: agentKey,
              mode: selectedMode,
              reuse,
              source: "direct",
              agentId: artifactHandle.id,
              artifactRef: artifactHandle.dirRef,
              resultRef: record.resultRef,
              cached: true,
              cache: currentCache,
              execution,
            });
            return cached.result;
          }

          currentCache = {
            policy: reuse,
            status: reuse === "required" ? "required-miss" : "miss",
            hash: cacheHash,
            ref: cacheRef,
          };
          await artifactStore.updateAgentCache(artifactHandle, currentCache);
          if (reuse === "required") {
            throw new Error(`required cache miss for agent ${agentKey}`);
          }
        }

        Object.assign(runOptions, {
          onSessionResolved(effective: NonNullable<typeof execution.effective>) {
            execution = { ...execution, effective };
            if (artifactStore && artifactHandle) void artifactStore.updateAgentExecution(artifactHandle, execution);
            options.onAgentResolved?.({
              label,
              phase: assignedPhase,
              agentId: artifactHandle?.id,
              execution: execution as WorkflowAgentResolvedEvent["execution"],
            });
          },
          onSessionEvent(event: WorkflowAgentSessionEvent) {
            if (artifactStore && artifactHandle)
              void artifactStore.appendAgentSessionEvent(artifactHandle, event as any);
            options.onAgentSessionEvent?.({
              label,
              phase: assignedPhase,
              event,
              agentId: artifactHandle?.id,
              artifactRef: artifactHandle?.dirRef,
            });
          },
        });

        const result = await agentRunner.run(taskPrompt, runOptions);
        throwIfAborted();
        if (artifactStore && artifactHandle && cacheEnabled && cacheHash) {
          await artifactStore.writeCache({ workflowName: meta.name, agentKey, cacheHash, result });
          currentCache = { policy: reuse, status: "stored", hash: cacheHash, ref: cacheRef };
        }
        const record =
          artifactStore && artifactHandle
            ? await artifactStore.completeAgent(artifactHandle, result, { cache: currentCache })
            : undefined;
        state.spent += estimateTokens(result);
        options.onAgentEnd?.({
          label,
          phase: assignedPhase,
          result,
          key: agentKey,
          mode: selectedMode,
          reuse,
          source: "direct",
          agentId: artifactHandle?.id,
          artifactRef: artifactHandle?.dirRef,
          resultRef: record?.resultRef,
          cache: currentCache,
          execution,
        });
        return result;
      } catch (error) {
        if (options.signal?.aborted) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const code = (error as { resolution?: WorkflowExecutionResolutionError })?.resolution?.code;
        execution = {
          ...execution,
          failure: {
            stage: execution.effective ? "execution" : "session",
            ...(code ? { code } : {}),
            message,
          },
        };
        if (artifactStore && artifactHandle) await artifactStore.updateAgentExecution(artifactHandle, execution);
        log(`agent ${label} failed: ${message}`);
        const record =
          artifactStore && artifactHandle
            ? await artifactStore.failAgent(artifactHandle, message, { cache: currentCache })
            : undefined;
        options.onAgentEnd?.({
          label,
          phase: assignedPhase,
          result: null,
          key: agentKey,
          mode: selectedMode,
          reuse,
          source: "direct",
          agentId: artifactHandle?.id,
          artifactRef: artifactHandle?.dirRef,
          errorRef: record?.errorRef,
          cache: currentCache,
          execution,
        });
        return null;
      }
    });
    pendingAgentRuns.add(run);
    run.then(
      () => pendingAgentRuns.delete(run),
      () => pendingAgentRuns.delete(run),
    );
    return run;
  };

  const parallel = async (thunks: Array<() => Promise<unknown>>) => {
    throwIfAborted();
    if (!Array.isArray(thunks)) throw new TypeError("parallel() expects an array of functions");
    if (thunks.some((thunk) => typeof thunk !== "function")) {
      throw new TypeError("parallel() expects an array of functions, not promises. Wrap each call: () => agent(...)");
    }
    return Promise.all(
      thunks.map(async (thunk, index) => {
        try {
          return await thunk();
        } catch (error) {
          if (options.signal?.aborted) throw error;
          log(`parallel[${index}] failed: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      }),
    );
  };

  const loopRuntime = createLoopRuntime({
    meta,
    scriptHash: sha256Json(script),
    cwd,
    // Direct-only test runners may omit preflight; loop execution itself rejects
    // them before persistence/session effects through the mandatory boundary.
    agentRunner: agentRunner as LoopAgentRunner,
    storeRoot: options.loopStoreRoot,
    getPhaseExecutionDefaults: () =>
      state.currentPhase ? options.phaseExecutionDefaults?.[state.currentPhase] : undefined,
    signal: options.signal,
    log,
    onLoopEvent: options.onLoopEvent,
    onAgentStart(event) {
      const sequence = ++state.agentCount;
      const phase = state.currentPhase;
      loopAgentPhases.set(event.label, phase);
      const artifactHandle = artifactStore?.reserveAgent({
        sequence,
        key: event.action.key,
        label: event.label,
        phase,
        source: "loop",
        prompt: event.prompt,
        mode: event.action.mode,
        reuse: "off",
        execution: event.action.execution,
      });
      if (artifactStore && artifactHandle) {
        loopAgentArtifacts.set(event.label, artifactHandle);
        void artifactStore.startAgent(artifactHandle, event.prompt, {
          cache: { policy: "off", status: "disabled", reason: "loop actions use LoopStore resume semantics" },
        });
      }
      options.onAgentStart?.({
        label: event.label,
        phase,
        prompt: event.prompt,
        key: event.action.key,
        mode: event.action.mode,
        reuse: "off",
        source: "loop",
        agentId: artifactHandle?.id,
        artifactRef: artifactHandle?.dirRef,
        promptRef: artifactHandle?.promptRef,
        execution: requireActionExecution(event.action),
      });
    },
    onAgentResolved(event) {
      const phase = loopAgentPhases.get(event.label) ?? state.currentPhase;
      const artifactHandle = loopAgentArtifacts.get(event.label);
      const execution = event.execution;
      if (artifactStore && artifactHandle) {
        void artifactStore.updateAgentExecution(artifactHandle, execution);
      }
      options.onAgentResolved?.({
        label: event.label,
        phase,
        agentId: artifactHandle?.id,
        execution,
      });
    },
    onAgentEnd(event) {
      const phase = loopAgentPhases.get(event.label) ?? state.currentPhase;
      const artifactHandle = loopAgentArtifacts.get(event.label);
      loopAgentPhases.delete(event.label);
      loopAgentArtifacts.delete(event.label);
      state.spent += estimateTokens(event.result);
      const resultRef =
        artifactHandle && event.result !== null ? resultRefFromHandle(artifactHandle, event.result) : undefined;
      const errorRef = artifactHandle && event.result === null ? errorRefFromHandle(artifactHandle) : undefined;
      if (artifactStore && artifactHandle) {
        if (event.result === null) void artifactStore.failAgent(artifactHandle, "loop agent failed");
        else void artifactStore.completeAgent(artifactHandle, event.result);
      }
      options.onAgentEnd?.({
        label: event.label,
        phase,
        result: event.result,
        key: event.action.key,
        mode: event.action.mode,
        reuse: "off",
        source: "loop",
        agentId: artifactHandle?.id,
        artifactRef: artifactHandle?.dirRef,
        resultRef,
        errorRef,
        execution: requireActionExecution(event.action),
      });
    },
    onAgentSessionEvent(event) {
      const phase = loopAgentPhases.get(event.label) ?? state.currentPhase;
      const artifactHandle = loopAgentArtifacts.get(event.label);
      if (artifactStore && artifactHandle)
        void artifactStore.appendAgentSessionEvent(artifactHandle, event.event as any);
      options.onAgentSessionEvent?.({
        label: event.label,
        phase,
        event: event.event,
        agentId: artifactHandle?.id,
        artifactRef: artifactHandle?.dirRef,
      });
    },
  });

  const loop = async (spec: LoopSpec) => {
    throwIfAborted();
    state.loopCount++;
    const result = await loopRuntime(spec);
    state.loopActionCount += result.actionCount;
    state.loopExecutedActionCount += result.executedActionCount;
    state.loopCachedActionCount += result.cachedActionCount;
    state.spent += estimateTokens(result.result);
    return result as LoopRuntimeResult;
  };

  const pipeline = async (
    items: unknown[],
    ...stages: Array<(prev: unknown, original: unknown, index: number) => unknown>
  ) => {
    throwIfAborted();
    if (!Array.isArray(items)) throw new TypeError("pipeline() expects an array as the first argument");
    if (stages.some((stage) => typeof stage !== "function")) {
      throw new TypeError("pipeline() stages must be functions: pipeline(items, item => ..., result => ...)");
    }
    return Promise.all(
      items.map(async (item, index) => {
        let value: unknown = item;
        for (const stage of stages) {
          try {
            throwIfAborted();
            value = await stage(value, item, index);
            throwIfAborted();
          } catch (error) {
            if (options.signal?.aborted) throw error;
            log(`pipeline[${index}] failed: ${error instanceof Error ? error.message : String(error)}`);
            return null;
          }
        }
        return value;
      }),
    );
  };

  const artifacts = createArtifactsGlobal(artifactStore);

  const context = vm.createContext({
    agent,
    parallel,
    pipeline,
    loop,
    log,
    phase,
    args: options.args,
    cwd,
    process: Object.freeze({ cwd: () => cwd }),
    budget,
    artifacts,
    console: {
      log,
      info: log,
      warn: (m: unknown) => log(`[warn] ${String(m)}`),
      error: (m: unknown) => log(`[error] ${String(m)}`),
    },
    JSON,
    Math,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Promise,
  });

  const wrapped = `(async () => {
${body}
})()`;
  let result: unknown;
  try {
    result = await new vm.Script(wrapped, { filename: `${meta.name || "workflow"}.js` }).runInContext(context);
    await Promise.allSettled([...pendingAgentRuns]);
    assertStructuredCloneable(result, "workflow result");
  } catch (error) {
    await artifactStore?.markFailed(error instanceof Error ? error.message : String(error));
    throw error;
  }

  const workflowResultRef = artifactStore ? await artifactStore.writeWorkflowResult(result) : undefined;
  const artifactSummary = artifactStore ? await artifactStore.summary() : undefined;
  return {
    meta,
    result: result as T,
    logs: state.logs,
    phases: state.phases,
    agentCount: state.agentCount,
    loopCount: state.loopCount,
    loopActionCount: state.loopActionCount,
    loopExecutedActionCount: state.loopExecutedActionCount,
    loopCachedActionCount: state.loopCachedActionCount,
    durationMs: Date.now() - started,
    artifactManifestPath: artifactStore?.manifestPath,
    artifactRunDir: artifactStore?.runDir,
    workflowResultRef,
    artifactSummary,
  };
}

export function parseWorkflowScript(script: string): { meta: WorkflowMeta; body: string } {
  const ast = parse(script, {
    ecmaVersion: "latest",
    sourceType: "module",
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true,
    ranges: false,
  }) as AnyNode;

  assertDeterministicAst(ast);

  const first = ast.body?.[0] as AnyNode | undefined;
  if (first?.type !== "ExportNamedDeclaration") {
    throw new Error("`export const meta = { name, description }` must be the first statement in the script");
  }

  const declaration = first.declaration as AnyNode | null;
  if (declaration?.type !== "VariableDeclaration" || declaration.kind !== "const") {
    throw new Error("meta export must be `export const meta = ...`");
  }
  if (declaration.declarations.length !== 1) {
    throw new Error("meta export must declare only `meta`");
  }

  const declarator = declaration.declarations[0] as AnyNode;
  if (declarator.id?.type !== "Identifier" || declarator.id.name !== "meta") {
    throw new Error("meta export must declare `meta`");
  }
  if (!declarator.init) throw new Error("meta must have a literal value");

  const meta = evaluateLiteral(declarator.init, "meta");
  validateMeta(meta);

  return {
    meta,
    body: script.slice(0, first.start) + script.slice(first.end),
  };
}

function evaluateLiteral(node: AnyNode, path: string): unknown {
  switch (node.type) {
    case "ObjectExpression": {
      const out: Record<string, unknown> = {};
      for (const prop of node.properties as AnyNode[]) {
        if (prop.type === "SpreadElement") throw new Error(`spread not allowed in ${path}`);
        if (prop.type !== "Property") throw new Error(`only plain properties allowed in ${path}`);
        if (prop.computed) throw new Error(`computed keys not allowed in ${path}`);
        if (prop.kind !== "init" || prop.method) throw new Error(`methods/accessors not allowed in ${path}`);
        const key = propertyKey(prop.key as AnyNode, path);
        if (key === "__proto__" || key === "constructor" || key === "prototype") {
          throw new Error(`reserved key name not allowed in ${path}: ${key}`);
        }
        out[key] = evaluateLiteral(prop.value as AnyNode, `${path}.${key}`);
      }
      return out;
    }
    case "ArrayExpression":
      return (node.elements as Array<AnyNode | null>).map((element, index) => {
        if (!element) throw new Error(`sparse arrays not allowed in ${path}`);
        if (element.type === "SpreadElement") throw new Error(`spread not allowed in ${path}`);
        return evaluateLiteral(element, `${path}[${index}]`);
      });
    case "Literal":
      return node.value;
    case "TemplateLiteral":
      if (node.expressions.length > 0) throw new Error(`template interpolation not allowed in ${path}`);
      return node.quasis.map((quasi: AnyNode) => quasi.value.cooked ?? quasi.value.raw).join("");
    case "UnaryExpression":
      if (node.operator === "-" && node.argument?.type === "Literal" && typeof node.argument.value === "number") {
        return -node.argument.value;
      }
      throw new Error(`only negative-number unary allowed in ${path}`);
    default:
      throw new Error(`non-literal node type in ${path}: ${node.type}`);
  }
}

function propertyKey(node: AnyNode, path: string): string {
  if (node.type === "Identifier") return node.name;
  if (node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "number"))
    return String(node.value);
  throw new Error(`unsupported key type in ${path}: ${node.type}`);
}

function assertDeterministicAst(node: AnyNode): void {
  if (isDateNowCall(node) || isMathRandomCall(node) || isNewDateExpression(node)) {
    throw new Error(NONDETERMINISM_ERROR);
  }

  for (const child of astChildren(node)) assertDeterministicAst(child);
}

function astChildren(node: AnyNode): AnyNode[] {
  const children: AnyNode[] = [];
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) children.push(...value.filter(isAstNode));
    else if (isAstNode(value)) children.push(value);
  }
  return children;
}

function isAstNode(value: unknown): value is AnyNode {
  return !!value && typeof value === "object" && typeof (value as AnyNode).type === "string";
}

function isDateNowCall(node: AnyNode): boolean {
  return node.type === "CallExpression" && isMemberExpression(node.callee, "Date", "now");
}

function isMathRandomCall(node: AnyNode): boolean {
  return node.type === "CallExpression" && isMemberExpression(node.callee, "Math", "random");
}

function isNewDateExpression(node: AnyNode): boolean {
  return node.type === "NewExpression" && node.callee?.type === "Identifier" && node.callee.name === "Date";
}

function isMemberExpression(node: AnyNode | undefined, objectName: string, propertyName: string): boolean {
  if (node?.type !== "MemberExpression" || node.object?.type !== "Identifier" || node.object.name !== objectName) {
    return false;
  }
  return propertyNameOf(node) === propertyName;
}

function propertyNameOf(node: AnyNode): string | undefined {
  if (!node.computed && node.property?.type === "Identifier") return node.property.name;
  return staticStringOf(node.property);
}

function staticStringOf(node: AnyNode | undefined): string | undefined {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis.map((quasi: AnyNode) => quasi.value.cooked ?? quasi.value.raw).join("");
  }
  if (node?.type === "BinaryExpression" && node.operator === "+") {
    const left = staticStringOf(node.left);
    const right = staticStringOf(node.right);
    if (left !== undefined && right !== undefined) return left + right;
  }
  return undefined;
}

function validateMeta(meta: unknown): asserts meta is WorkflowMeta {
  if (!meta || typeof meta !== "object") throw new Error("meta must be an object");
  const value = meta as WorkflowMeta;
  if (typeof value.name !== "string" || !value.name.trim()) throw new Error("meta.name must be a non-empty string");
  if (typeof value.description !== "string" || !value.description.trim())
    throw new Error("meta.description must be a non-empty string");
  if (value.whenToUse !== undefined && typeof value.whenToUse !== "string")
    throw new Error("meta.whenToUse must be a string");
  if (value.phases !== undefined) {
    if (!Array.isArray(value.phases)) throw new Error("meta.phases must be an array");
    for (const phase of value.phases) {
      if (!phase || typeof phase !== "object" || typeof (phase as WorkflowMetaPhase).title !== "string") {
        throw new Error("each meta phase must have a title string");
      }
    }
  }
  if (value.durable !== undefined) validateDurableMeta(value.durable);
}

function validateDurableMeta(durable: unknown): asserts durable is WorkflowDurableMeta {
  if (!isRecordObject(durable)) throw new Error("meta.durable must be an object");
  const loop = (durable as WorkflowDurableMeta).loop;
  if (loop === undefined) return;
  if (!isRecordObject(loop)) throw new Error("meta.durable.loop must be an object");
  if (typeof loop.stateVersion !== "string" || !loop.stateVersion.trim()) {
    throw new Error("meta.durable.loop.stateVersion must be a non-empty string");
  }
  if (!isRecordObject(loop.stateSchema)) {
    throw new Error("meta.durable.loop.stateSchema must be an object");
  }
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function createLimiter(limit: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    active--;
    queue.shift()?.();
  };
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= limit) await new Promise<void>((resolve) => queue.push(resolve));
    active++;
    try {
      return await fn();
    } finally {
      next();
    }
  };
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string") throw new TypeError(`${name} must be a string`);
  return value;
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  return requireString(value, name);
}

function optionalNonEmptyString(value: unknown, name: string): string | undefined {
  const text = optionalString(value, name);
  if (text !== undefined && !text.trim()) throw new TypeError(`${name} must be a non-empty string`);
  return text;
}

function normalizeWorkflowThinkingLevel(value: unknown): WorkflowThinkingLevel | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && (WORKFLOW_THINKING_LEVELS as readonly string[]).includes(value)) {
    return value as WorkflowThinkingLevel;
  }
  throw new TypeError(`agent thinkingLevel must be one of: ${WORKFLOW_THINKING_LEVELS.join(", ")}`);
}

function normalizeAgentOptions(value: unknown): AgentOptions {
  if (!value || typeof value !== "object") throw new TypeError("agent options must be an object");
  const options = value as AgentOptions;
  const supported = new Set([
    "label",
    "phase",
    "key",
    "schema",
    "model",
    "executionProfile",
    "thinkingLevel",
    "mode",
    "reuse",
  ]);
  for (const key of Object.keys(options)) {
    if (!supported.has(key)) throw new TypeError(`agent options contains unsupported field: ${key}`);
  }
  return {
    ...options,
    label: optionalString(options.label, "agent label"),
    phase: optionalString(options.phase, "agent phase"),
    key: optionalString(options.key, "agent key"),
    model: optionalString(options.model, "agent model"),
    executionProfile: optionalNonEmptyString(options.executionProfile, "agent executionProfile"),
    thinkingLevel: normalizeWorkflowThinkingLevel(options.thinkingLevel),
    mode: normalizeAgentMode(options.mode),
    reuse: normalizeAgentReuse(options.reuse),
  };
}

function normalizeAgentMode(value: unknown): AgentToolMode | undefined {
  if (value === undefined) return undefined;
  if (value === "read" || value === "verify" || value === "write") return value;
  throw new TypeError("agent mode must be one of: read, verify, write");
}

function normalizeAgentReuse(value: unknown): AgentReuseMode {
  if (value === undefined) return "off";
  if (value === "off" || value === "auto" || value === "required") return value;
  throw new TypeError("agent reuse must be one of: off, auto, required");
}

function initialCacheMetadata(
  options: Pick<AgentOptions, "mode" | "reuse">,
  cacheHash: string | undefined,
  cacheRef: string | undefined,
): WorkflowAgentCacheMetadata | undefined {
  const policy = options.reuse ?? "off";
  if (policy === "off") return { policy, status: "disabled", reason: "reuse is off" };
  if (options.mode !== "read") {
    return { policy, status: "disabled", reason: "reuse is only supported for read-mode agents" };
  }
  return { policy, status: "miss", hash: cacheHash, ref: cacheRef };
}

function directAgentCacheHash(input: {
  workflowName: string;
  agentKey: string;
  prompt: string;
  label: string;
  phase?: string;
  schema?: unknown;
  mode: AgentToolMode;
  execution: ReturnType<typeof createExecutionProvenance>;
  instructions?: string;
  argsHash: string | null;
  cwd: string;
}): string {
  return sha256Json({
    cacheFormatVersion: 1,
    workflowName: input.workflowName,
    agentKey: input.agentKey,
    prompt: input.prompt,
    label: input.label,
    phase: input.phase ?? null,
    schema: input.schema ?? null,
    mode: input.mode,
    execution: input.execution,
    instructions: input.instructions ?? null,
    argsHash: input.argsHash,
    cwdHash: sha256Json(input.cwd),
  });
}

function requireActionExecution(action: AgentLoopAction): WorkflowExecutionProvenance {
  if (!action.execution) throw new Error(`loop action ${action.key} is missing resolved execution provenance`);
  return action.execution;
}

function resultRefFromHandle(handle: WorkflowAgentArtifactHandle, result: unknown): string {
  return path.posix.join(handle.dirRef, typeof result === "string" ? "result.md" : "result.json");
}

function errorRefFromHandle(handle: WorkflowAgentArtifactHandle): string {
  return path.posix.join(handle.dirRef, "error.txt");
}

function createArtifactsGlobal(store: WorkflowArtifactStore | undefined) {
  return Object.freeze({
    manifestPath: store?.manifestPath,
    runDir: store?.runDir,
    async list() {
      if (!store) return [];
      return store.list();
    },
    async read(ref: unknown) {
      if (!store) throw new Error("workflow artifacts are not enabled for this run");
      return store.read(requireString(ref, "artifact ref"));
    },
    async summary() {
      if (!store) {
        return {
          version: 1,
          workflowName: "",
          runId: "",
          manifestPath: "",
          runDir: "",
          agentCount: 0,
          completedAgentCount: 0,
          failedAgentCount: 0,
          cachedAgentCount: 0,
          agents: [],
        } satisfies WorkflowArtifactSummary;
      }
      return store.summary();
    },
  });
}

function assertStructuredCloneable(value: unknown, name: string): void {
  try {
    structuredClone(value);
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : "";
    throw new Error(
      `${name} must be structured-cloneable; did you forget to await agent(), loop(), parallel(), or pipeline()?${detail}`,
    );
  }
}

function defaultAgentLabel(phase: string | undefined, index: number): string {
  return phase ? `${phase} agent ${index}` : `agent ${index}`;
}

function buildAgentInstructions(phase: string | undefined): string | undefined {
  const lines = [];
  if (phase) lines.push(`Workflow phase: ${phase}`);
  return lines.length ? lines.join("\n") : undefined;
}

function estimateTokens(value: unknown): number {
  return Math.ceil(JSON.stringify(value ?? "").length / 4);
}
