import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import {
  type CreateAgentSessionOptions,
  createAgentSession,
  createCodingTools,
  getAgentDir,
  SessionManager,
  SettingsManager,
  type AgentSessionEvent,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import { createStructuredOutputTool, type StructuredOutputCapture } from "./structured-output.js";

export interface WorkflowAgentOptions {
  cwd?: string;
  /** Extra tools available to the subagent in addition to the structured output tool. */
  tools?: ToolDefinition[];
  /** Override any createAgentSession option (model, authStorage, resourceLoader, etc.). */
  session?: Partial<CreateAgentSessionOptions>;
  /** Extra system guidance prepended to every subagent task. */
  instructions?: string;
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
  instructions?: string;
  signal?: AbortSignal;
  onSessionEvent?: (event: WorkflowAgentSessionEvent) => void;
}

export type AgentRunResult<TSchemaDef extends TSchema | undefined> = TSchemaDef extends TSchema
  ? Static<TSchemaDef>
  : string;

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
      return { at, type: `message_update.${String(update.type ?? "unknown")}`, resultPreview: previewValue(update, 500) };
    }
    case "tool_execution_start":
      return { at, type: "tool_start", toolCallId: event.toolCallId, toolName: event.toolName, argsPreview: previewValue(event.args) };
    case "tool_execution_update":
      return { at, type: "tool_update", toolCallId: event.toolCallId, toolName: event.toolName, argsPreview: previewValue(event.args), resultPreview: previewValue(event.partialResult) };
    case "tool_execution_end":
      return { at, type: "tool_end", toolCallId: event.toolCallId, toolName: event.toolName, resultPreview: previewValue(event.result), isError: event.isError };
    case "queue_update":
      return { at, type: "queue_update", resultPreview: previewValue({ steering: event.steering.length, followUp: event.followUp.length }) };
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

export class WorkflowAgent {
  private readonly cwd: string;
  private readonly baseTools: ToolDefinition[];
  private readonly sessionOptions: Partial<CreateAgentSessionOptions>;
  private readonly instructions?: string;

  constructor(options: WorkflowAgentOptions = {}) {
    this.cwd = options.cwd ?? process.cwd();
    this.baseTools = options.tools ?? createCodingTools(this.cwd);
    this.sessionOptions = options.session ?? {};
    this.instructions = options.instructions;
  }

  async run<TSchemaDef extends TSchema | undefined = undefined>(
    prompt: string,
    options: AgentRunOptions<TSchemaDef> = {},
  ): Promise<AgentRunResult<TSchemaDef>> {
    const capture: StructuredOutputCapture<any> = { called: false, value: undefined };
    const customTools = composeAgentTools(this.baseTools, options);

    if (options.schema) {
      customTools.push(createStructuredOutputTool({ schema: options.schema, capture }) as unknown as ToolDefinition);
    }

    const agentDir = getAgentDir();
    const { session } = await createAgentSession({
      cwd: this.cwd,
      agentDir,
      sessionManager: SessionManager.inMemory(this.cwd),
      settingsManager: SettingsManager.create(this.cwd, agentDir),
      customTools,
      ...this.sessionOptions,
    });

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
