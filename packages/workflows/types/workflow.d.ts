/**
 * Ambient globals available inside pi-dynamic-workflows workflow scripts.
 *
 * Add this to a JavaScript or TypeScript workflow file for editor IntelliSense:
 *
 *   /// <reference types="pi-dynamic-workflows/workflow" />
 */

export {};

declare global {
  /** Literal workflow metadata. Must be the first statement: `export const meta = { ... }`. */
  interface WorkflowMeta {
    name: string;
    description: string;
    whenToUse?: string;
    /** Optional documentation for an expected outline. Live progress is driven by `phase(...)`. */
    phases?: WorkflowMetaPhase[];
    /** Durable workflow metadata required by future resumable primitives such as `loop(...)`. */
    durable?: WorkflowDurableMeta;
  }

  interface WorkflowDurableMeta {
    loop?: WorkflowDurableLoopMeta;
  }

  interface WorkflowDurableLoopMeta {
    /** State schema compatibility version. Change this when persisted loop state is incompatible. */
    stateVersion: string;
    /** JSON Schema object for the fixed durable loop state shape. */
    stateSchema: JsonSchema;
  }

  interface WorkflowMetaPhase {
    title: string;
    detail?: string;
    model?: string;
  }

  interface WorkflowAgentOptions<TSchema = JsonSchema> {
    /** Short label shown in the live progress UI. */
    label?: string;
    /** Override the current runtime phase for this agent. */
    phase?: string;
    /** Stable identity for artifact paths and opt-in read cache reuse. Defaults to label/default label. */
    key?: string;
    /** Complete explicit session tool profile. Omitted preserves legacy Pi tool/extension discovery. */
    mode?: AgentToolMode;
    /** Read-mode cache policy for direct agents. Defaults to "off". */
    reuse?: AgentReuseMode;
    /** JSON Schema for structured output. When present, the returned value is typed as unknown unless you provide a generic. */
    schema?: TSchema;
    /** Pi/CLI-compatible model reference resolved and forwarded to the direct subagent session. */
    model?: string;
    /** Optional descriptive orchestration label. The generic runtime does not infer profile semantics. */
    executionProfile?: string;
    /** Pi thinking level supported by the package-resolved SDK and forwarded to the direct subagent session. */
    thinkingLevel?: WorkflowThinkingLevel;
  }

  type JsonPrimitive = string | number | boolean | null;
  type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
  interface JsonObject {
    [key: string]: JsonValue;
  }

  interface JsonSchema {
    type?: string | string[];
    properties?: Record<string, JsonSchema>;
    items?: JsonSchema | JsonSchema[];
    required?: string[];
    additionalProperties?: boolean | JsonSchema;
    enum?: JsonValue[];
    const?: JsonValue;
    description?: string;
    [key: string]: unknown;
  }

  interface WorkflowBudget {
    total: number | null;
    spent(): number;
    remaining(): number;
  }

  interface WorkflowToolIdentity {
    name: string;
    source: string;
  }

  interface WorkflowExecutionProvenance {
    version: 1;
    requested: {
      executionProfile?: string;
      model?: string;
      thinkingLevel?: WorkflowThinkingLevel;
      mode?: AgentToolMode;
    };
    selected: {
      executionProfile?: string;
      model?: string;
      thinkingLevel?: WorkflowThinkingLevel;
      mode?: AgentToolMode;
      /** Internal catalog requirement IDs selected by host/profile configuration; never public tool grants. */
      requiredTools: string[];
    };
    selectionReason: string;
    toolPolicy: "legacy-discovery-v1" | "explicit-mode-v1";
    effectiveToolNames?: string[];
    expectedTools?: WorkflowToolIdentity[];
    effective: {
      model?: string;
      thinkingLevel?: WorkflowThinkingLevel;
      toolNames: string[];
      tools: WorkflowToolIdentity[];
    } | null;
    failure?: {
      stage: "resolution" | "session" | "execution";
      code?: string;
      message: string;
    };
    /** Deterministic names/source/catalog/policy identity; does not hash tool implementation bytes or workspace state. */
    toolEnvironmentFingerprint: string;
  }

  interface WorkflowArtifactSummaryAgent {
    id: number;
    label: string;
    key: string;
    phase?: string;
    source: "direct" | "loop";
    status: "reserved" | "started" | "completed" | "failed" | "cached";
    mode?: AgentToolMode;
    cached?: boolean;
    promptRef: string;
    resultRef?: string;
    errorRef?: string;
    resultPreview?: string;
    execution?: WorkflowExecutionProvenance;
  }

  interface WorkflowArtifactSummary {
    version: 1;
    workflowName: string;
    runId: string;
    manifestPath: string;
    runDir: string;
    workflowResultRef?: string;
    agentCount: number;
    completedAgentCount: number;
    failedAgentCount: number;
    cachedAgentCount: number;
    agents: WorkflowArtifactSummaryAgent[];
  }

  interface WorkflowArtifacts {
    /** Absolute path to this run's artifact manifest, when artifacts are enabled by the runtime. */
    readonly manifestPath?: string;
    /** Absolute path to this run's artifact directory, when artifacts are enabled by the runtime. */
    readonly runDir?: string;
    /** List readable run-scoped artifact refs such as agents/001-scan/result.md. */
    list(): Promise<string[]>;
    /** Read one run-scoped artifact ref. Absolute paths and traversal are rejected. */
    read(ref: string): Promise<string>;
    /** Compact manifest-derived summary for this run. */
    summary(): Promise<WorkflowArtifactSummary>;
  }

  type AgentToolMode = "read" | "verify" | "write";
  type AgentReuseMode = "off" | "auto" | "required";
  /** Supported workflow/Pi SDK thinking-level vocabulary. */
  type WorkflowThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  type LoopStatus = "running" | "complete" | "blocked" | "failed";

  interface LoopPolicy {
    /** Maximum agent actions to route in one run before failing the loop. */
    maxActions?: number;
    /** Maximum route/reduce iterations to run before failing the loop. */
    maxIterations?: number;
    /** Stop the loop immediately when an agent action fails. Defaults to true. */
    stopOnAgentFailure?: boolean;
    /** Block rather than auto-retry an incomplete write action from a previous run. Defaults to true. */
    blockOnIncompleteWriteAction?: boolean;
  }

  interface LoopSpec<TState = JsonValue, TResult = JsonValue> {
    key: string;
    initialState: TState;
    /** Synchronously choose the next action from current durable state. */
    route(state: TState): LoopAction<TResult>;
    /** Synchronously derive the next durable state from an event. */
    reduce(state: TState, event: LoopEvent): TState;
    policy?: LoopPolicy;
  }

  interface AgentLoopAction {
    type: "agent";
    key: string;
    /** Opaque user-defined action kind; PDW does not interpret this string. */
    kind: string;
    /** Omitted preserves legacy Pi discovery while recursive workflow remains excluded. */
    mode?: AgentToolMode;
    label?: string;
    prompt: string;
    schema?: JsonSchema;
    version?: string;
    /** Pi/CLI-compatible model reference resolved and forwarded to this durable action session. */
    model?: string;
    /** Optional descriptive orchestration label; runtime role inference is intentionally absent. */
    executionProfile?: string;
    /** Supported thinking level forwarded to this durable action session. */
    thinkingLevel?: WorkflowThinkingLevel;
  }

  interface CompleteLoopAction<TResult = JsonValue> {
    type: "complete";
    result: TResult;
  }

  interface BlockedLoopAction<TResult = JsonValue> {
    type: "blocked";
    reason: string;
    result?: TResult;
  }

  interface FailedLoopAction<TResult = JsonValue> {
    type: "failed";
    reason: string;
    result?: TResult;
  }

  type LoopAction<TResult = JsonValue> =
    | AgentLoopAction
    | CompleteLoopAction<TResult>
    | BlockedLoopAction<TResult>
    | FailedLoopAction<TResult>;

  interface LoopEvent {
    type: string;
    actionKey?: string;
    actionHash?: string;
    kind?: string;
    mode?: AgentToolMode;
    result?: unknown;
    error?: string;
    reason?: string;
    [key: string]: unknown;
  }

  interface LoopRuntimeResult<TResult = unknown> {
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

  /** Spawn a subagent. Returns final text unless a structured-output schema is used with an explicit generic. */
  function agent<T = string>(prompt: string, options?: WorkflowAgentOptions): Promise<T>;

  /** Run independent async tasks concurrently. Pass functions, not already-created promises. */
  function parallel<T>(thunks: Array<() => Promise<T>>): Promise<T[]>;

  /** Run each item through sequential async stages while different items may run concurrently. */
  function pipeline<TItem, TResult = unknown>(
    items: TItem[],
    ...stages: Array<(previous: unknown, original: TItem, index: number) => TResult | Promise<TResult>>
  ): Promise<TResult[]>;

  /** Run or resume a durable loop backed by `.pdw/loops/<safe-loop-key>/`. */
  function loop<TState = JsonValue, TResult = JsonValue>(
    spec: LoopSpec<TState, TResult>,
  ): Promise<LoopRuntimeResult<TResult>>;

  /** Mark the current workflow phase for progress grouping. */
  function phase(title: string): void;

  /** Append a workflow-level log line. */
  function log(message: unknown): void;

  /** Optional JSON args passed to the workflow tool. Narrow with a local type assertion when needed. */
  const args: unknown;

  /** Current working directory for the workflow/subagents. */
  const cwd: string;

  /** Deterministic process shim exposing only cwd(). */
  const process: { cwd(): string };

  /** Simple token-budget estimate for workflow runs. */
  const budget: WorkflowBudget;

  /** Run-scoped durable artifacts for prompts, session events, results, and compact summaries. */
  const artifacts: WorkflowArtifacts;
}
