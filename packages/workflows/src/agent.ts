import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import {
  type AgentSession,
  type AgentSessionEvent,
  AuthStorage,
  type CreateAgentSessionOptions,
  createAgentSession,
  createCodingTools,
  getAgentDir,
  ModelRegistry,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import {
  type ResolvedExecution,
  resolveToolSurface,
  resolveExecution as resolveWorkflowExecution,
  type WorkflowExecutionDefaults,
  type WorkflowExecutionProfileDefinition,
  type WorkflowExecutionProvenance,
  type WorkflowExecutionResolutionError,
  type WorkflowToolCatalog,
  type WorkflowToolIdentity,
} from "./execution-resolution.js";
import type { AgentToolMode } from "./loop-types.js";
import { createStructuredOutputTool, type StructuredOutputCapture } from "./structured-output.js";

const RESERVED_BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);

export interface WorkflowAgentOptions {
  cwd?: string;
  /** Extra tools available to the subagent in addition to the structured output tool. */
  tools?: ToolDefinition[];
  /** Override any createAgentSession option (model, authStorage, resourceLoader, etc.). */
  session?: Partial<CreateAgentSessionOptions>;
  /** Extra system guidance prepended to every subagent task. */
  instructions?: string;
  /** Internal deterministic session seam for adversarial integration tests. */
  sessionFactory?: typeof createAgentSession;
  /** Internal versioned classification for extension/custom tools. */
  toolCatalog?: WorkflowToolCatalog;
  /** Optional command-layer mappings; the runtime never infers these from prompt text. */
  executionProfiles?: Readonly<Record<string, WorkflowExecutionProfileDefinition>>;
  /** Workflow-wide defaults, below profile and phase/role defaults in precedence. */
  workflowExecutionDefaults?: WorkflowExecutionDefaults;
  /** @deprecated Use workflowExecutionDefaults. */
  executionDefaults?: WorkflowExecutionDefaults;
}

export interface WorkflowAgentSessionEvent {
  at: number;
  type: string;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  argsPreview?: string;
  resultPreview?: string;
  isError?: boolean;
}

export interface AgentRunOptions<TSchemaDef extends TSchema | undefined = undefined> {
  label?: string;
  schema?: TSchemaDef;
  tools?: ToolDefinition[];
  /** Use `tools` as the complete subagent tool set instead of appending to the default base tools. */
  replaceTools?: boolean;
  /** Complete explicit tool policy; omitted preserves legacy discovery behavior. */
  mode?: AgentToolMode;
  /** Pi CLI-compatible model reference resolved before session creation. */
  model?: string;
  /** Descriptive profile optionally mapped by internal command-layer configuration. */
  executionProfile?: string;
  /** Requested Pi thinking level forwarded to the subagent session. */
  thinkingLevel?: NonNullable<CreateAgentSessionOptions["thinkingLevel"]>;
  /** Internal catalog-backed requirements; not exposed as a raw workflow-script tool list. */
  requiredTools?: readonly string[];
  /** Internal explicit phase/role defaults; never inferred from prompt text. */
  phaseExecutionDefaults?: WorkflowExecutionDefaults;
  /** Internal marker for canonical mode tools assembled by the workflow runtime. */
  trustedBuiltinTools?: boolean;
  /** Preflight result reused so cache/start ordering and session construction cannot drift. */
  preparedExecution?: PreparedAgentExecution;
  instructions?: string;
  signal?: AbortSignal;
  onSessionEvent?: (event: WorkflowAgentSessionEvent) => void;
  /** Called once the actual Pi session model, thinking level, and tools are available. */
  onSessionResolved?: (effective: NonNullable<WorkflowExecutionProvenance["effective"]>) => void;
}

export type AgentRunResult<TSchemaDef extends TSchema | undefined> = TSchemaDef extends TSchema
  ? Static<TSchemaDef>
  : string;

export interface WorkflowAgentSession<TSchemaDef extends TSchema | undefined = undefined> {
  session: AgentSession;
  capture: StructuredOutputCapture<TSchemaDef extends TSchema ? Static<TSchemaDef> : undefined>;
}

export interface PreparedAgentExecution {
  resolution: ResolvedExecution;
  modelRegistry: ModelRegistry;
}

export function composeAgentTools(
  baseTools: ToolDefinition[],
  options: Pick<AgentRunOptions<any>, "replaceTools" | "tools"> = {},
): ToolDefinition[] {
  return options.replaceTools ? [...(options.tools ?? [])] : [...baseTools, ...(options.tools ?? [])];
}

function normalizeSessionEvent(event: AgentSessionEvent): WorkflowAgentSessionEvent | undefined {
  const at = Date.now();
  switch (event.type) {
    case "agent_start":
    case "agent_end":
    case "turn_start":
    case "message_start":
    case "message_end":
    case "compaction_start":
    case "compaction_end":
    case "auto_retry_start":
    case "auto_retry_end":
      return { at, type: event.type };
    case "turn_end":
      return { at, type: "turn_end", resultPreview: previewValue({ toolResults: event.toolResults }) };
    case "message_update": {
      const update = event.assistantMessageEvent as any;
      if (update.type === "text_delta") return { at, type: "text_delta", text: String(update.delta ?? "") };
      if (update.type === "thinking_delta") return { at, type: "thinking_delta", text: String(update.delta ?? "") };
      // Tool-call deltas are usually tiny argument/name fragments and become noisy when
      // rendered directly. The structured tool_execution_* events below provide the
      // readable lifecycle rows the dashboard needs.
      if (String(update.type ?? "").includes("toolcall_delta")) return undefined;
      return {
        at,
        type: `message_update.${String(update.type ?? "unknown")}`,
        resultPreview: previewValue(update, 500),
      };
    }
    case "tool_execution_start":
      return {
        at,
        type: "tool_start",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        argsPreview: previewValue(event.args),
      };
    case "tool_execution_update":
      return {
        at,
        type: "tool_update",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        argsPreview: previewValue(event.args),
        resultPreview: previewValue(event.partialResult),
      };
    case "tool_execution_end":
      return {
        at,
        type: "tool_end",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        resultPreview: previewValue(event.result),
        isError: event.isError,
      };
    case "queue_update":
      return {
        at,
        type: "queue_update",
        resultPreview: previewValue({ steering: event.steering.length, followUp: event.followUp.length }),
      };
    case "session_info_changed":
      return { at, type: "session_info_changed", text: event.name };
    case "thinking_level_changed":
      return { at, type: "thinking_level_changed", text: event.level };
    default:
      return undefined;
  }
}

function previewValue(value: unknown, max = 1000): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}… [truncated]` : text;
}

function extensionToolIdentities(resourceLoader: CreateAgentSessionOptions["resourceLoader"]): WorkflowToolIdentity[] {
  if (!resourceLoader) return [];
  return resourceLoader.getExtensions().extensions.flatMap((extension) =>
    [...extension.tools.values()].map((tool) => ({
      name: tool.definition.name,
      source: tool.sourceInfo?.source ?? extension.sourceInfo?.source ?? "extension",
    })),
  );
}

function availableToolIdentities(
  resourceLoader: CreateAgentSessionOptions["resourceLoader"],
  customTools: readonly ToolDefinition[],
): WorkflowToolIdentity[] {
  const byName = new Map(extensionToolIdentities(resourceLoader).map((tool) => [tool.name, tool]));
  for (const tool of customTools) byName.set(tool.name, { name: tool.name, source: "sdk" });
  return [...byName.values()];
}

function discoverAvailableTools(
  resourceLoader: CreateAgentSessionOptions["resourceLoader"],
  customTools: readonly ToolDefinition[],
): WorkflowToolIdentity[] {
  try {
    return availableToolIdentities(resourceLoader, customTools);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    const error = new Error(`tool_discovery_failed: ${detail}`) as Error & {
      resolution: WorkflowExecutionResolutionError;
    };
    error.resolution = { code: "tool_discovery_failed", message: error.message };
    throw error;
  }
}

function activeToolIdentities(session: AgentSession): WorkflowToolIdentity[] {
  const activeNames = new Set(session.getActiveToolNames());
  return session
    .getAllTools()
    .filter((tool) => activeNames.has(tool.name))
    .map((tool) => ({ name: tool.name, source: tool.sourceInfo.source }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function sameStrings(expected: readonly string[], actual: readonly string[]): boolean {
  return expected.length === actual.length && expected.every((value, index) => value === actual[index]);
}

function sameToolIdentities(
  expected: readonly WorkflowToolIdentity[],
  actual: readonly WorkflowToolIdentity[],
): boolean {
  return (
    expected.length === actual.length &&
    expected.every((tool, index) => tool.name === actual[index]?.name && tool.source === actual[index]?.source)
  );
}

export class WorkflowAgent {
  private readonly cwd: string;
  private readonly baseTools: ToolDefinition[];
  private readonly baseToolsAreBuiltins: boolean;
  private readonly sessionOptions: Partial<CreateAgentSessionOptions>;
  private readonly instructions?: string;
  private readonly sessionFactory: typeof createAgentSession;
  private readonly toolCatalog?: WorkflowToolCatalog;
  private readonly executionProfiles?: Readonly<Record<string, WorkflowExecutionProfileDefinition>>;
  private readonly workflowExecutionDefaults?: WorkflowExecutionDefaults;

  constructor(options: WorkflowAgentOptions = {}) {
    this.cwd = options.cwd ?? process.cwd();
    this.baseToolsAreBuiltins = options.tools === undefined;
    this.baseTools = options.tools ?? createCodingTools(this.cwd);
    this.sessionOptions = options.session ?? {};
    this.instructions = options.instructions;
    this.sessionFactory = options.sessionFactory ?? createAgentSession;
    this.toolCatalog = options.toolCatalog;
    this.executionProfiles = options.executionProfiles;
    this.workflowExecutionDefaults = options.workflowExecutionDefaults ?? options.executionDefaults;
  }

  async run<TSchemaDef extends TSchema | undefined = undefined>(
    prompt: string,
    options: AgentRunOptions<TSchemaDef> = {},
  ): Promise<AgentRunResult<TSchemaDef>> {
    const { session, capture } = await this.createSession(options);

    let removeAbortListener: (() => void) | undefined;
    const unsubscribe = session.subscribe((event) => {
      const normalized = normalizeSessionEvent(event);
      if (normalized) options.onSessionEvent?.(normalized);
    });
    try {
      if (options.signal?.aborted) throw new Error("Subagent was aborted");
      if (options.signal) {
        const onAbort = () => void session.abort();
        options.signal.addEventListener("abort", onAbort, { once: true });
        removeAbortListener = () => options.signal?.removeEventListener("abort", onAbort);
      }

      await session.prompt(this.buildPrompt(prompt, options as AgentRunOptions<any>, Boolean(options.schema)));
      if (options.signal?.aborted) throw new Error("Subagent was aborted");

      if (options.schema) {
        if (!capture.called) {
          throw new Error("Subagent finished without calling structured_output");
        }
        return capture.value as AgentRunResult<TSchemaDef>;
      }

      return this.lastAssistantText(session.messages) as AgentRunResult<TSchemaDef>;
    } finally {
      unsubscribe();
      removeAbortListener?.();
      session.dispose();
    }
  }

  /** Resolve every execution dimension before cache/artifact/start side effects. */
  prepareExecution(options: AgentRunOptions<any> = {}): PreparedAgentExecution {
    const agentDir = getAgentDir();
    const modelRegistry =
      this.sessionOptions.modelRegistry ??
      ModelRegistry.create(this.sessionOptions.authStorage ?? AuthStorage.create(), `${agentDir}/models.json`);
    const candidateTools = composeAgentTools(this.baseTools, options);
    const availableTools = discoverAvailableTools(
      this.sessionOptions.resourceLoader,
      this.sourceRelevantCustomTools(candidateTools, options),
    );
    if (options.schema) availableTools.push({ name: "structured_output", source: "sdk" });
    const resolution = resolveWorkflowExecution(
      {
        executionProfile: options.executionProfile,
        model: options.model,
        thinkingLevel: options.thinkingLevel,
        mode: options.mode,
        requiredTools: options.requiredTools,
      },
      {
        schemaPresent: options.schema !== undefined,
        availableToolNames: availableTools.map((tool) => tool.name),
        availableTools,
        catalog: this.toolCatalog,
        profiles: this.executionProfiles,
        phaseDefaults: options.phaseExecutionDefaults,
        workflowDefaults: this.workflowExecutionDefaults,
        parent: { thinkingLevel: this.sessionOptions.thinkingLevel },
        modelRegistry,
        parentModel: this.sessionOptions.model,
      },
    );
    return { resolution, modelRegistry };
  }

  /**
   * Create a configured subagent session without prompting it. This is public so
   * deterministic integration tests can inspect Pi's actual tool/model state.
   */
  async createSession<TSchemaDef extends TSchema | undefined = undefined>(
    options: AgentRunOptions<TSchemaDef> = {},
  ): Promise<WorkflowAgentSession<TSchemaDef>> {
    const capture: StructuredOutputCapture<any> = { called: false, value: undefined };
    const candidateTools = composeAgentTools(this.baseTools, options);
    if (options.schema) {
      candidateTools.push(createStructuredOutputTool({ schema: options.schema, capture }) as unknown as ToolDefinition);
    }

    const prepared = options.preparedExecution ?? this.prepareExecution(options);
    const { modelRegistry, resolution } = prepared;
    const availableTools = discoverAvailableTools(
      this.sessionOptions.resourceLoader,
      this.sourceRelevantCustomTools(candidateTools, options),
    );
    const availableToolNames = availableTools.map((tool) => tool.name);
    const agentDir = getAgentDir();
    const surface = resolveToolSurface(this.cwd, resolution.provenance.selected.mode, candidateTools, {
      availableToolNames,
      catalog: this.toolCatalog,
      resolution,
    });
    const expectedModel = resolution.model ?? this.sessionOptions.model;
    const expectedThinkingLevel = resolution.thinkingLevel ?? this.sessionOptions.thinkingLevel;
    const { session } = await this.sessionFactory({
      cwd: this.cwd,
      agentDir,
      sessionManager: SessionManager.inMemory(this.cwd),
      settingsManager: SettingsManager.create(this.cwd, agentDir),
      ...this.sessionOptions,
      modelRegistry,
      model: resolution.model ?? this.sessionOptions.model,
      thinkingLevel: resolution.thinkingLevel ?? this.sessionOptions.thinkingLevel,
      customTools: surface.customTools,
      tools: surface.allowlist,
      excludeTools: surface.excludeTools,
    });
    if (
      expectedModel &&
      (!session.model || session.model.provider !== expectedModel.provider || session.model.id !== expectedModel.id)
    ) {
      const actual = session.model ? `${session.model.provider}/${session.model.id}` : undefined;
      session.dispose();
      throw sessionConfigurationMismatch(
        `model mismatch: expected ${expectedModel.provider}/${expectedModel.id}, actual ${actual ?? "none"}`,
        resolution.provenance,
      );
    }
    if (expectedThinkingLevel !== undefined && session.thinkingLevel !== expectedThinkingLevel) {
      const actual = session.thinkingLevel;
      session.dispose();
      throw sessionConfigurationMismatch(
        `thinking level mismatch: expected ${expectedThinkingLevel}, actual ${actual ?? "none"}`,
        resolution.provenance,
      );
    }
    const actualTools = activeToolIdentities(session);
    const actualToolNames = actualTools.map((tool) => tool.name);
    const expectedTools = resolution.expectedTools ?? [];
    if (
      surface.allowlist &&
      (!sameStrings(surface.allowlist, actualToolNames) || !sameToolIdentities(expectedTools, actualTools))
    ) {
      session.dispose();
      const message = `expected ${JSON.stringify(expectedTools)}, actual ${JSON.stringify(actualTools)}`;
      throw sessionConfigurationMismatch(message, resolution.provenance, "tool_surface_mismatch", {
        expectedTools,
        actualTools,
      });
    }
    options.onSessionResolved?.({
      model: session.model ? `${session.model.provider}/${session.model.id}` : undefined,
      thinkingLevel: session.thinkingLevel,
      toolNames: actualToolNames,
      tools: actualTools,
    });
    return { session, capture } as WorkflowAgentSession<TSchemaDef>;
  }

  private sourceRelevantCustomTools(
    candidateTools: readonly ToolDefinition[],
    options: Pick<AgentRunOptions<any>, "trustedBuiltinTools">,
  ): ToolDefinition[] {
    return candidateTools.filter((tool) => {
      if (!RESERVED_BUILTIN_TOOL_NAMES.has(tool.name)) return true;
      if (options.trustedBuiltinTools) return false;
      return !(this.baseToolsAreBuiltins && this.baseTools.includes(tool));
    });
  }

  private buildPrompt(prompt: string, options: AgentRunOptions<any>, structured: boolean): string {
    const parts = [
      this.instructions,
      options.instructions,
      options.label ? `Task label: ${options.label}` : undefined,
      prompt,
    ].filter(Boolean);

    if (structured) {
      parts.push(
        [
          "Final output contract:",
          "- Your final action MUST be a structured_output tool call.",
          "- The structured_output arguments are the return value of this subagent.",
          "- Do not emit a prose final answer instead of structured_output.",
          "- If you need to inspect files or run commands first, do so, then call structured_output exactly once.",
        ].join("\n"),
      );
    }

    return parts.join("\n\n");
  }

  private lastAssistantText(messages: unknown[]): string {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i] as Partial<AssistantMessage> | undefined;
      if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
      const text = message.content
        .filter((part): part is TextContent => part.type === "text")
        .map((part) => part.text)
        .join("");
      if (text.trim()) return text;
    }
    return "";
  }
}

function sessionConfigurationMismatch(
  message: string,
  provenance: WorkflowExecutionProvenance,
  code: WorkflowExecutionResolutionError["code"] = "session_configuration_mismatch",
  details: Pick<WorkflowExecutionResolutionError, "expectedTools" | "actualTools"> = {},
): Error {
  const error = new Error(`${code}: ${message}`) as Error & {
    resolution: WorkflowExecutionResolutionError;
  };
  const failedProvenance: WorkflowExecutionProvenance = {
    ...provenance,
    failure: { stage: "session", code, message: error.message },
  };
  error.resolution = { code, message: error.message, ...details, provenance: failedProvenance };
  return error;
}
