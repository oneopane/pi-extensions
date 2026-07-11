import { type CreateAgentSessionOptions, defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { WorkflowArtifactStore } from "./artifacts.js";
import {
  ensureWorkflowDashboardServer,
  maybeOpenWorkflowDashboard,
  scheduleWorkflowDashboardIdleShutdown,
} from "./dashboard-server.js";
import {
  createToolUpdateWorkflowDisplay,
  createWorkflowSnapshot,
  preview,
  recomputeWorkflowSnapshot,
  renderWorkflowText,
  type WorkflowLoopActionStatus,
  type WorkflowLoopStatus,
  type WorkflowSnapshot,
} from "./display.js";
import type { WorkflowExecutionDefaults, WorkflowExecutionProfileDefinition } from "./execution-resolution.js";
import type { LoopRuntimeEvent } from "./loop.js";
import { workflowRunRegistry } from "./run-registry.js";
import { sha256Json } from "./stable-json.js";
import { parseWorkflowScript, runWorkflow, type WorkflowRunOptions, type WorkflowRunResult } from "./workflow.js";

const workflowToolSchema = Type.Object({
  script: Type.String({
    description: [
      "Required raw JavaScript workflow script, with no Markdown fences.",
      "First statement: export const meta = { name: 'short_snake_case', description: 'non-empty description' }. meta.phases is optional documentation; live progress is driven by phase(title).",
      "Use phase('Name'), agent(prompt, opts), parallel(arrayOfFunctions), pipeline(items, ...stages), loop(spec), log(message), artifacts, args, and budget. The workflow must call agent() or loop() at least once.",
      "parallel() requires functions, not promises: await parallel(items.map(item => () => agent(...))).",
    ].join(" "),
  }),
  args: Type.Optional(
    Type.Any({ description: "Optional JSON value exposed to the workflow script as global `args`." }),
  ),
});

export type WorkflowToolInput = {
  script: string;
  args?: unknown;
};

const workflowDisplayOptions = {
  key: "workflow",
  streamToolUpdates: true,
  maxAgents: 4,
  maxLogs: 1,
  showResultPreviews: false,
} as const;

export interface WorkflowToolOptions {
  cwd?: string;
  concurrency?: number;
  agent?: WorkflowRunOptions["agent"];
  executionProfiles?: Readonly<Record<string, WorkflowExecutionProfileDefinition>>;
  workflowExecutionDefaults?: WorkflowExecutionDefaults;
  getParentThinkingLevel?: () => CreateAgentSessionOptions["thinkingLevel"];
  loopStoreRoot?: string;
  artifactRoot?: string;
}

export function createWorkflowTool(options: WorkflowToolOptions = {}): ToolDefinition<typeof workflowToolSchema, any> {
  return defineTool({
    name: "workflow",
    label: "Workflow",
    description: [
      "Execute a deterministic JavaScript workflow that orchestrates multiple subagents with agent(), parallel(), pipeline(), and durable loop().",
      "script is required raw JavaScript. It must start with export const meta = { name, description } and must call agent() or loop() at least once; phases are optional metadata.",
    ].join(" "),
    promptSnippet:
      "Run a deterministic JavaScript workflow. Required script header: export const meta = { name: 'short_snake_case', description: 'non-empty description' }. Use phase(title) at runtime to create progress groups.",
    promptGuidelines: [
      "Use workflow only when the user explicitly asks for a workflow, workflows, fan-out, or multi-agent orchestration.",
      "For workflow, always pass one raw JavaScript string in the required script parameter; do not include Markdown fences or prose around the script.",
      "For workflow, the script's first statement must be `export const meta = { name: 'short_snake_case', description: 'non-empty human description' }`; meta.name and meta.description are required non-empty strings, and meta.phases is optional metadata for a stable upfront outline.",
      "For workflow, write plain JavaScript after the meta export. Do not use TypeScript syntax, imports, require(), fs, Date.now(), Math.random(), or new Date().",
      "For workflow, available globals are agent(prompt, opts), parallel(thunks), pipeline(items, ...stages), loop(spec), phase(title), log(message), artifacts, args, cwd, process.cwd(), and budget. Every workflow must call agent() or loop() at least once; do not use workflow only to declare phases or return a static object.",
      "For workflow, call phase(title) when a new group of work starts. Phase names may be conditional or built in a loop; do not predeclare speculative phases just in case.",
      "For workflow, prefer it for decomposable work: repository inspection, independent research/checks, multi-perspective review, or fan-out/fan-in synthesis. Do not use it for a single quick file read/edit or when ordinary tools are enough.",
      "For workflow, parallel() takes functions, not promises: use `await parallel(items.map(item => () => agent('...', { label: '...' })))`, never `await parallel(items.map(item => agent(...)))`. Results are returned in input order.",
      "For workflow, pipeline(items, ...stages) runs each item through stages sequentially, while different items may run concurrently. Each stage receives (previousValue, originalItem, index).",
      "For workflow durable loops, declare meta.durable.loop.stateVersion and meta.durable.loop.stateSchema, then await loop({ key, initialState, route, reduce, policy }); route and reduce must be synchronous, and agent actions use mode: 'read' | 'verify' | 'write'.",
      "For workflow agents, explicit mode is the complete session surface: read is bounded to read tools, verify adds Bash and is not a non-mutating sandbox, and write uses coding tools. Omitted mode is legacy discovery only. Recursive workflow is always denied, and skills cannot grant denied tools.",
      "For workflow agents, emit only model, thinkingLevel, executionProfile, and mode execution selectors. Never pass tools, requiredTools, raw extension names, or catalog requirement IDs; catalog admission is internal host/profile preflight and unknown, unavailable, unclassified, or mode-denied requirements must stop rather than disappear.",
      "For workflow, every agent() call should include a unique short label option, 2-5 words, such as { label: 'repo inventory' } or { label: 'source modules' }; unique labels make live status and error reporting readable.",
      "For workflow, use { key, mode: 'read', reuse: 'auto' } only for repeatable read-only fan-out where stale-cache risk is acceptable; write/verify agents are persisted but not auto-reused.",
      "For workflow, failed agent(), parallel(), or pipeline() branches return null and log the failure unless the workflow is aborted. Check for nulls before synthesizing conclusions.",
      "For workflow, include a final synthesis/assertion agent when combining multiple subagent results; return a compact JSON-serializable value with ok/verdict plus the important outputs.",
      "For workflow, if agent() needs machine-readable output, pass a plain JSON Schema via opts.schema; agent() will return the validated object. Use JSON Schema syntax, not TypeScript or TypeBox constructors.",
      "For workflow, do not assume the parent assistant has repository code context inside subagents; include enough task context and relevant paths in each agent prompt.",
    ],
    parameters: workflowToolSchema,
    prepareArguments(args) {
      return normalizeWorkflowToolArgs(args);
    },
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const script = normalizeWorkflowScript(params.script);
      const parsed = parseWorkflowScript(script);
      const dashboard = await ensureWorkflowDashboardServer();
      maybeOpenWorkflowDashboard(dashboard);
      let snapshot: WorkflowSnapshot = { ...createWorkflowSnapshot(parsed.meta), dashboardUrl: dashboard.url };
      const runRecord = workflowRunRegistry.start(snapshot);
      snapshot = runRecord.snapshot;
      const workflowCwd = options.cwd ?? ctx.cwd;
      const artifactStore = await WorkflowArtifactStore.create({
        artifactRoot: options.artifactRoot,
        runId: runRecord.runId,
        workflowName: parsed.meta.name,
        workflowDescription: parsed.meta.description,
        cwd: workflowCwd,
        argsHash: params.args === undefined ? undefined : sha256Json(params.args),
      });
      snapshot.artifactManifestPath = artifactStore.manifestPath;
      snapshot.artifactRunDir = artifactStore.runDir;
      const display = createToolUpdateWorkflowDisplay(onUpdate, undefined, workflowDisplayOptions);

      const update = () => {
        snapshot = recomputeWorkflowSnapshot(snapshot);
        workflowRunRegistry.update(runRecord.runId, snapshot);
        display.update(snapshot);
      };

      const recordPhase = (title: string | undefined) => {
        if (!title) return;
        if (!snapshot.phases.includes(title)) snapshot.phases.push(title);
      };

      let result: WorkflowRunResult;
      try {
        result = await runWorkflow(script, {
          cwd: workflowCwd,
          args: params.args,
          signal,
          concurrency: options.concurrency,
          agent: options.agent,
          executionProfiles: options.executionProfiles,
          workflowExecutionDefaults: options.workflowExecutionDefaults,
          loopStoreRoot: options.loopStoreRoot,
          artifactStore,
          session: {
            modelRegistry: ctx.modelRegistry,
            model: ctx.model,
            thinkingLevel: options.getParentThinkingLevel?.(),
          },
          onLog(message) {
            snapshot.logs.push(message);
            update();
          },
          onPhase(title) {
            snapshot.currentPhase = title;
            recordPhase(title);
            update();
          },
          onAgentStart(event) {
            if (signal?.aborted) throw new Error("Workflow was aborted");
            recordPhase(event.phase);
            snapshot.agents.push({
              id: event.agentId ?? snapshot.agents.length + 1,
              label: event.label,
              key: event.key,
              phase: event.phase,
              prompt: event.prompt,
              status: "running",
              model: event.execution.selected.model,
              thinkingLevel: event.execution.selected.thinkingLevel,
              cwd: workflowCwd,
              mode: event.mode,
              reuse: event.reuse,
              source: event.source,
              artifactRef: event.artifactRef,
              promptRef: event.promptRef,
              cache: event.cache,
              execution: event.execution,
              startedAt: Date.now(),
            });
            update();
          },
          onAgentResolved(event) {
            const agent = findSnapshotAgent(snapshot, event.agentId, event.label);
            if (agent) {
              const effective = event.execution.effective;
              agent.execution = event.execution;
              agent.model = effective.model;
              agent.thinkingLevel = effective.thinkingLevel;
              agent.toolNames = [...effective.toolNames];
            }
            update();
          },
          onAgentEnd(event) {
            const agent = findSnapshotAgent(snapshot, event.agentId, event.label);
            if (agent) {
              agent.status = event.result === null ? "error" : "done";
              agent.cached = event.cached ?? event.cache?.status === "hit";
              agent.cache = event.cache;
              agent.execution = event.execution;
              agent.resultRef = event.resultRef;
              agent.errorRef = event.errorRef;
              agent.artifactRef = event.artifactRef ?? agent.artifactRef;
              agent.resultPreview = preview(event.result);
              if (!event.resultRef && !event.errorRef) agent.result = event.result;
              agent.endedAt = Date.now();
              if (agent.startedAt) agent.durationMs = agent.endedAt - agent.startedAt;
            }
            update();
          },
          onAgentSessionEvent(event) {
            appendAgentSessionEvent(snapshot, event.label, event.event);
            update();
          },
          onLoopEvent(event) {
            applyLoopEvent(snapshot, event);
            update();
          },
        });
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          for (const agent of snapshot.agents) {
            if (agent.status === "running") {
              agent.status = "skipped";
              agent.error = "aborted";
            }
          }
          snapshot = recomputeWorkflowSnapshot(snapshot);
          workflowRunRegistry.complete(runRecord.runId, snapshot, "aborted", "Workflow was aborted");
          scheduleWorkflowDashboardIdleShutdown();
          display.complete(snapshot);
          throw new Error("Workflow was aborted");
        }
        workflowRunRegistry.complete(
          runRecord.runId,
          snapshot,
          "failed",
          error instanceof Error ? error.message : String(error),
        );
        scheduleWorkflowDashboardIdleShutdown();
        throw error;
      }

      if (result.agentCount === 0 && result.loopCount === 0) {
        const message =
          "workflow scripts must call agent() or loop() at least once; this workflow declared phases but did not run any subagents or durable loops";
        await artifactStore.markFailed(message);
        workflowRunRegistry.complete(runRecord.runId, snapshot, "failed", message);
        scheduleWorkflowDashboardIdleShutdown();
        throw new Error(message);
      }

      const finalResponse = formatWorkflowFinalResponse(result);
      snapshot.resultRef = result.workflowResultRef;
      snapshot.resultPreview = preview(result.result);
      snapshot.artifactSummary = result.artifactSummary;
      snapshot.finalResponse = finalResponse;
      snapshot.durationMs = result.durationMs;
      snapshot = recomputeWorkflowSnapshot(snapshot);
      workflowRunRegistry.complete(runRecord.runId, snapshot, "completed");
      scheduleWorkflowDashboardIdleShutdown();
      display.complete(snapshot);

      return {
        content: [
          {
            type: "text",
            text: finalResponse,
          },
        ],
        details: compactWorkflowDetails(snapshot, result),
      };
    },
    renderCall(args, theme) {
      const script = typeof args?.script === "string" ? normalizeWorkflowScript(args.script) : "";
      const title = theme.fg("toolTitle", theme.bold("workflow"));
      const body = script ? `\n\nScript submitted:\n${previewScript(script)}` : "";
      return new Text(`${title}${body}`, 0, 0);
    },
    renderResult(result, { isPartial }, theme) {
      const snapshot = result.details as WorkflowSnapshot | undefined;
      if (snapshot?.name) {
        return new Text(renderWorkflowText(snapshot, !isPartial, workflowDisplayOptions), 0, 0);
      }
      const text = result.content?.[0];
      return new Text(text?.type === "text" ? text.text : theme.fg("muted", "workflow"), 0, 0);
    },
  });
}

function findSnapshotAgent(snapshot: WorkflowSnapshot, agentId: number | undefined, label: string) {
  if (agentId !== undefined) {
    const byId = snapshot.agents.find((item) => item.id === agentId);
    if (byId) return byId;
  }
  return (
    [...snapshot.agents].reverse().find((item) => item.label === label && item.status === "running") ??
    [...snapshot.agents].reverse().find((item) => item.label === label)
  );
}

export function appendAgentSessionEvent(
  snapshot: WorkflowSnapshot,
  label: string,
  event: {
    at: number;
    type: string;
    text?: string;
    toolCallId?: string;
    toolName?: string;
    argsPreview?: string;
    resultPreview?: string;
    isError?: boolean;
  },
): void {
  const agent =
    [...snapshot.agents].reverse().find((item) => item.label === label && item.status === "running") ??
    [...snapshot.agents].reverse().find((item) => item.label === label);
  if (!agent) return;
  if (event.type === "text_delta" && event.text) {
    agent.sessionText = truncateLiveText(`${agent.sessionText ?? ""}${event.text}`);
    return;
  }
  if (event.type === "thinking_delta") return;
  if (event.type === "tool_start" && event.toolCallId && event.toolName) {
    const active = agent.activeTools ?? [];
    if (!active.some((tool) => tool.toolCallId === event.toolCallId)) {
      agent.activeTools = [
        ...active,
        {
          id: active.length + 1,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          status: "running" as const,
          startedAt: event.at,
          updatedAt: event.at,
          argsPreview: event.argsPreview,
        },
      ].slice(-20);
    }
    return;
  }
  if (event.type === "tool_update" && event.toolCallId) {
    const tool = (agent.activeTools ?? []).find((item) => item.toolCallId === event.toolCallId);
    if (tool) {
      tool.updatedAt = event.at;
      if (event.resultPreview) tool.resultPreview = event.resultPreview;
      if (event.argsPreview) tool.argsPreview = event.argsPreview;
    }
    return;
  }
  if (event.type === "tool_end" && event.toolCallId) {
    const active = agent.activeTools ?? [];
    const found = active.find((item) => item.toolCallId === event.toolCallId);
    const completed = agent.completedTools ?? [];
    const done = found ?? {
      id: completed.length + 1,
      toolCallId: event.toolCallId,
      toolName: event.toolName ?? "tool",
      status: "running" as const,
      startedAt: event.at,
      updatedAt: event.at,
    };
    done.status = event.isError ? "error" : "done";
    done.updatedAt = event.at;
    done.isError = event.isError;
    if (event.resultPreview) done.resultPreview = event.resultPreview;
    agent.activeTools = active.filter((item) => item.toolCallId !== event.toolCallId);
    agent.completedTools = [...completed, { ...done, id: completed.length + 1 }].slice(-50);
    return;
  }
  if (
    [
      "agent_start",
      "agent_end",
      "turn_start",
      "turn_end",
      "message_start",
      "message_end",
      "queue_update",
      "session_info_changed",
      "thinking_level_changed",
      "compaction_start",
      "compaction_end",
      "auto_retry_start",
      "auto_retry_end",
    ].includes(event.type)
  ) {
    const notices = agent.notices ?? [];
    agent.notices = [
      ...notices,
      { id: notices.length + 1, at: event.at, type: event.type, text: event.text ?? event.resultPreview },
    ].slice(-50);
  }
}

function truncateLiveText(text: string, max = 20000): string {
  return text.length > max ? `${text.slice(text.length - max)}\n[older live text truncated]` : text;
}

function applyLoopEvent(snapshot: WorkflowSnapshot, event: LoopRuntimeEvent): void {
  const loop = getLoopSnapshot(snapshot, event.loopKey);
  loop.revision = event.revision;
  const nextStatus = loopStatusFromEvent(event);
  if (nextStatus) loop.status = nextStatus;

  if (event.actionKey) {
    const action = getLoopActionSnapshot(snapshot, event);
    const nextActionStatus = loopActionStatusFromEvent(event);
    if (nextActionStatus) action.status = nextActionStatus;
    if (event.kind) action.kind = event.kind;
    if (event.mode) action.mode = event.mode;
    if (event.execution) action.execution = event.execution;
    if (event.result !== undefined) action.resultPreview = preview(event.result);
    if (event.error) action.error = event.error;
    if (event.reason && nextActionStatus === "blocked") action.error = event.reason;
  }
}

function getLoopSnapshot(snapshot: WorkflowSnapshot, loopKey: string) {
  let loop = snapshot.loops.find((item) => item.key === loopKey);
  if (!loop) {
    loop = { key: loopKey, revision: 0, status: "running", actions: [] };
    snapshot.loops.push(loop);
  }
  return loop;
}

function getLoopActionSnapshot(snapshot: WorkflowSnapshot, event: LoopRuntimeEvent) {
  const loop = getLoopSnapshot(snapshot, event.loopKey);
  const actionKey = event.actionKey ?? "unknown";
  let action = loop.actions.find((item) => item.key === actionKey);
  if (!action) {
    action = {
      id: loop.actions.length + 1,
      key: actionKey,
      kind: event.kind,
      mode: event.mode,
      status: "unknown",
    };
    loop.actions.push(action);
  }
  return action;
}

function loopStatusFromEvent(event: LoopRuntimeEvent): WorkflowLoopStatus | undefined {
  if (event.type === "loop.completed") return "complete";
  if (event.type === "loop.blocked") return "blocked";
  if (event.type === "loop.failed" || event.type === "policy.exhausted") return "failed";
  if (event.type === "loop.started" || event.type === "action.started") return "running";
  return event.status;
}

function loopActionStatusFromEvent(event: LoopRuntimeEvent): WorkflowLoopActionStatus | undefined {
  switch (event.type) {
    case "action.started":
      return "running";
    case "action.completed":
      return "done";
    case "action.cached":
      return "cached";
    case "action.failed":
      return "error";
    case "loop.blocked":
      return event.actionKey ? "blocked" : undefined;
    default:
      return undefined;
  }
}

function formatWorkflowFinalResponse(result: WorkflowRunResult): string {
  const lines = [
    `Workflow ${result.meta.name} completed with ${result.agentCount} agent(s) and ${result.loopCount} loop(s).`,
  ];
  if (result.artifactManifestPath) lines.push(`Artifacts: ${result.artifactManifestPath}`);
  if (result.workflowResultRef) lines.push(`Workflow result: ${result.workflowResultRef}`);
  const agents = result.artifactSummary?.agents ?? [];
  if (agents.length) {
    lines.push("", "Agent artifacts:");
    for (const agent of agents) {
      const ref = agent.resultRef ?? agent.errorRef ?? agent.promptRef;
      const cached = agent.cached ? " (cached)" : "";
      lines.push(`- #${agent.id} ${agent.label}: ${ref}${cached}`);
    }
  }
  lines.push("", "Result preview:", preview(result.result, 1000));
  return lines.join("\n");
}

function compactWorkflowDetails(snapshot: WorkflowSnapshot, result: WorkflowRunResult): Record<string, unknown> {
  return {
    ...snapshot,
    agents: snapshot.agents.map(
      ({
        result: _result,
        prompt: _prompt,
        sessionText: _sessionText,
        activeTools: _activeTools,
        completedTools: _completedTools,
        notices: _notices,
        ...agent
      }) => agent,
    ),
    meta: result.meta,
    phases: result.phases,
    logs: result.logs,
    resultPreview: preview(result.result, 1000),
    resultRef: result.workflowResultRef,
    artifactManifestPath: result.artifactManifestPath,
    artifactRunDir: result.artifactRunDir,
    artifactSummary: result.artifactSummary,
    durationMs: result.durationMs,
    agentCount: result.agentCount,
    loopCount: result.loopCount,
    loopActionCount: result.loopActionCount,
    loopExecutedActionCount: result.loopExecutedActionCount,
    loopCachedActionCount: result.loopCachedActionCount,
  };
}

function normalizeWorkflowToolArgs(args: unknown): WorkflowToolInput {
  if (!args || typeof args !== "object") throw new Error("workflow requires an object argument with a script string");
  const value = args as Record<string, unknown>;
  if (typeof value.script !== "string") throw new Error("workflow requires `script` to be a string");
  return { ...value, script: normalizeWorkflowScript(value.script) } as WorkflowToolInput;
}

function normalizeWorkflowScript(script: string): string {
  let text = script.trim();
  const fence = text.match(/^```(?:js|javascript)?\s*\n([\s\S]*?)\n```$/i);
  if (fence) text = fence[1].trim();
  return text;
}

function previewScript(script: string, maxLines = 80, maxChars = 6000): string {
  const lines = script.split("\n");
  const clippedLines =
    lines.length > maxLines ? [...lines.slice(0, maxLines), `… ${lines.length - maxLines} more line(s)`] : lines;
  const text = clippedLines.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n… script preview truncated` : text;
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /\babort(?:ed)?\b/i.test(error.message);
}
