import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { WorkflowAgentCacheMetadata, WorkflowAgentReuseMode, WorkflowArtifactSummary } from "./artifacts.js";
import type { WorkflowExecutionProvenance } from "./execution-resolution.js";
import type { AgentToolMode } from "./loop-types.js";
import type { WorkflowMeta } from "./workflow.js";

export type WorkflowAgentStatus = "queued" | "running" | "done" | "error" | "skipped";
export type WorkflowLoopStatus = "running" | "complete" | "blocked" | "failed" | "unknown";
export type WorkflowLoopActionStatus = "running" | "done" | "cached" | "error" | "blocked" | "unknown";

export interface WorkflowAgentToolTraceSnapshot {
  id: number;
  toolCallId: string;
  toolName: string;
  status: "running" | "done" | "error";
  startedAt: number;
  updatedAt: number;
  argsPreview?: string;
  resultPreview?: string;
  isError?: boolean;
}

export interface WorkflowAgentNoticeSnapshot {
  id: number;
  at: number;
  type: string;
  text?: string;
}

export interface WorkflowAgentSnapshot {
  id: number;
  label: string;
  key?: string;
  phase?: string;
  prompt: string;
  status: WorkflowAgentStatus;
  model?: string;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  source?: "direct" | "loop";
  thinkingLevel?: string;
  toolNames?: string[];
  execution?: WorkflowExecutionProvenance;
  cwd?: string;
  result?: unknown;
  resultPreview?: string;
  resultRef?: string;
  errorRef?: string;
  artifactRef?: string;
  promptRef?: string;
  cached?: boolean;
  cache?: WorkflowAgentCacheMetadata;
  error?: string;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  sessionText?: string;
  activeTools?: WorkflowAgentToolTraceSnapshot[];
  completedTools?: WorkflowAgentToolTraceSnapshot[];
  notices?: WorkflowAgentNoticeSnapshot[];
}

export interface WorkflowLoopActionSnapshot {
  id: number;
  key: string;
  label?: string;
  kind?: string;
  mode?: string;
  status: WorkflowLoopActionStatus;
  execution?: WorkflowExecutionProvenance;
  resultPreview?: string;
  error?: string;
}

export interface WorkflowLoopSnapshot {
  key: string;
  revision: number;
  status: WorkflowLoopStatus;
  actions: WorkflowLoopActionSnapshot[];
}

export interface WorkflowSnapshot {
  runId?: string;
  status?: "running" | "completed" | "failed" | "aborted";
  dashboardUrl?: string;
  name: string;
  description?: string;
  phases: string[];
  currentPhase?: string;
  logs: string[];
  agents: WorkflowAgentSnapshot[];
  loops: WorkflowLoopSnapshot[];
  agentCount: number;
  runningCount: number;
  doneCount: number;
  errorCount: number;
  durationMs?: number;
  startedAt?: number;
  updatedAt?: number;
  completedAt?: number;
  error?: string;
  result?: unknown;
  resultPreview?: string;
  resultRef?: string;
  artifactManifestPath?: string;
  artifactRunDir?: string;
  artifactSummary?: WorkflowArtifactSummary;
  /** Exact final tool response text returned to the parent Pi agent. */
  finalResponse?: string;
}

export interface WorkflowDisplay {
  update(snapshot: WorkflowSnapshot): void;
  complete(snapshot: WorkflowSnapshot): void;
  clear(): void;
}

export interface WorkflowDisplayOptions {
  key?: string;
  placement?: "aboveEditor" | "belowEditor";
  maxAgents?: number;
  maxLogs?: number;
  showStatus?: boolean;
  showResultPreviews?: boolean;
}

export function createWorkflowSnapshot(meta: WorkflowMeta): WorkflowSnapshot {
  return {
    name: meta.name,
    description: meta.description,
    phases: [],
    logs: [],
    agents: [],
    loops: [],
    agentCount: 0,
    runningCount: 0,
    doneCount: 0,
    errorCount: 0,
  };
}

export function recomputeWorkflowSnapshot(snapshot: WorkflowSnapshot): WorkflowSnapshot {
  const runningCount = snapshot.agents.filter((agent) => agent.status === "running").length;
  const doneCount = snapshot.agents.filter((agent) => agent.status === "done").length;
  const errorCount = snapshot.agents.filter((agent) => agent.status === "error").length;
  return { ...snapshot, agentCount: snapshot.agents.length, runningCount, doneCount, errorCount };
}

export function createWidgetWorkflowDisplay(
  ctx: Pick<ExtensionContext, "ui" | "hasUI">,
  options: WorkflowDisplayOptions = {},
): WorkflowDisplay {
  const key = options.key ?? "workflow";
  const placement = options.placement ?? "belowEditor";
  const showStatus = options.showStatus ?? false;

  const render = (snapshot: WorkflowSnapshot, completed = false) => {
    if (!ctx.hasUI) return;
    if (showStatus) ctx.ui.setStatus(key, statusLine(snapshot, completed));
    ctx.ui.setWidget(key, renderWorkflowLines(snapshot, options), { placement });
  };

  return {
    update(snapshot) {
      render(snapshot, false);
    },
    complete(snapshot) {
      render(snapshot, true);
    },
    clear() {
      if (!ctx.hasUI) return;
      if (showStatus) ctx.ui.setStatus(key, undefined);
      ctx.ui.setWidget(key, undefined);
    },
  };
}

export function createToolUpdateWorkflowDisplay(
  onUpdate: ((result: { content: Array<{ type: "text"; text: string }>; details: unknown }) => void) | undefined,
  ctx?: Pick<ExtensionContext, "ui" | "hasUI">,
  options: WorkflowDisplayOptions & { streamToolUpdates?: boolean } = {},
): WorkflowDisplay {
  const widget = ctx ? createWidgetWorkflowDisplay(ctx, options) : undefined;
  const streamToolUpdates = options.streamToolUpdates ?? !ctx?.hasUI;

  const emit = (snapshot: WorkflowSnapshot, completed = false) => {
    if (streamToolUpdates) {
      onUpdate?.({
        content: [{ type: "text", text: renderWorkflowText(snapshot, completed, options) }],
        details: snapshot,
      });
    }
    if (completed) widget?.complete(snapshot);
    else widget?.update(snapshot);
  };

  return {
    update(snapshot) {
      emit(snapshot, false);
    },
    complete(snapshot) {
      emit(snapshot, true);
    },
    clear() {
      widget?.clear();
    },
  };
}

export function renderWorkflowLines(snapshot: WorkflowSnapshot, options: WorkflowDisplayOptions = {}): string[] {
  const maxAgents = options.maxAgents ?? 8;
  const maxLogs = options.maxLogs ?? 2;
  const showResultPreviews = options.showResultPreviews ?? false;
  const state =
    snapshot.errorCount > 0
      ? `, ${snapshot.errorCount} errors`
      : snapshot.runningCount > 0
        ? `, ${snapshot.runningCount} running`
        : "";
  const loopSummary = snapshot.loops.length
    ? `, ${snapshot.loops.length} loop${snapshot.loops.length === 1 ? "" : "s"}`
    : "";
  const ids = [
    snapshot.runId ? `run ${snapshot.runId}` : undefined,
    snapshot.dashboardUrl ? "web dashboard" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const lines = [
    `◆ Workflow: ${snapshot.name} (${snapshot.doneCount}/${snapshot.agentCount} done${state}${loopSummary})${ids ? ` · ${ids}` : ""}`,
  ];
  if (snapshot.dashboardUrl) lines.push(`  dashboard: ${snapshot.dashboardUrl}`);

  const agentPhaseNames = snapshot.agents
    .map((agent) => agent.phase)
    .filter((phase): phase is string => Boolean(phase));
  const phaseNames = unique([
    ...snapshot.phases,
    ...(snapshot.currentPhase ? [snapshot.currentPhase] : []),
    ...agentPhaseNames,
  ]);
  const rendered = new Set<WorkflowAgentSnapshot>();

  for (const phase of phaseNames) {
    const agents = snapshot.agents.filter((agent) => agent.phase === phase);
    if (agents.length === 0 && snapshot.currentPhase !== phase) continue;
    for (const agent of agents) rendered.add(agent);
    const done = agents.filter((agent) => agent.status === "done").length;
    const running = agents.filter((agent) => agent.status === "running").length;
    const errors = agents.filter((agent) => agent.status === "error").length;
    const skipped = agents.filter((agent) => agent.status === "skipped").length;
    const complete = agents.length > 0 && done + errors + skipped === agents.length;
    const marker = running > 0 || (!complete && snapshot.currentPhase === phase) ? "▶" : complete ? "✓" : " ";
    lines.push(
      `  ${marker} ${phase} ${done}/${agents.length}${running ? ` · ${running} running` : ""}${errors ? ` · ${errors} errors` : ""}${skipped ? ` · ${skipped} skipped` : ""}`,
    );

    const visibleAgents = agents.slice(-maxAgents);
    for (const agent of visibleAgents) {
      const order = `#${agent.id}`;
      const result = showResultPreviews && agent.resultPreview ? ` — ${agent.resultPreview}` : "";
      lines.push(
        `    ${order} ${statusIcon(agent.status)} ${shorten(agent.label, 48)}${agentStatusSuffix(agent)}${result}`,
      );
    }
    if (agents.length > visibleAgents.length)
      lines.push(`    … ${agents.length - visibleAgents.length} earlier agents`);
  }

  const unphased = snapshot.agents.filter((agent) => !rendered.has(agent));
  if (unphased.length) {
    lines.push("  Unphased");
    for (const agent of unphased.slice(-maxAgents)) {
      const result = showResultPreviews && agent.resultPreview ? ` — ${agent.resultPreview}` : "";
      lines.push(
        `    #${agent.id} ${statusIcon(agent.status)} ${shorten(agent.label, 48)}${agentStatusSuffix(agent)}${result}`,
      );
    }
  }

  if (snapshot.loops.length) {
    for (const loop of snapshot.loops) {
      lines.push(`  ◆ Loop: ${shorten(loop.key, 48)} (rev ${loop.revision}, ${loopStatusLabel(loop.status)})`);
      const visibleActions = loop.actions.slice(-maxAgents);
      for (const action of visibleActions) {
        const result = showResultPreviews && action.resultPreview ? ` — ${action.resultPreview}` : "";
        lines.push(
          `    #${action.id} ${loopActionStatusIcon(action.status)} ${shorten(loopActionLabel(action), 48)}${loopActionStatusSuffix(action)}${result}`,
        );
      }
      if (loop.actions.length > visibleActions.length) {
        lines.push(`    … ${loop.actions.length - visibleActions.length} earlier loop actions`);
      }
    }
  }

  const visibleLogs = snapshot.logs.slice(-maxLogs);
  if (visibleLogs.length) {
    if (lines.length > 1) lines.push("");
    for (const log of visibleLogs) lines.push(`  log: ${log}`);
  }
  return lines;
}

export function renderWorkflowText(
  snapshot: WorkflowSnapshot,
  completed = false,
  options: WorkflowDisplayOptions = {},
): string {
  const header = completed ? "Workflow completed" : "Workflow running";
  const lines = [header, ...renderWorkflowLines(snapshot, options)];
  if (completed && snapshot.finalResponse) {
    lines.push("", "Final response to parent agent:", snapshot.finalResponse);
  }
  return lines.join("\n");
}

function statusLine(snapshot: WorkflowSnapshot, completed: boolean): string {
  const loops = snapshot.loops.length ? `, ${snapshot.loops.length} loop${snapshot.loops.length === 1 ? "" : "s"}` : "";
  if (completed) return `workflow ✓ ${snapshot.name}: ${snapshot.doneCount}/${snapshot.agentCount}${loops}`;
  if (snapshot.runningCount > 0)
    return `workflow ${snapshot.name}: ${snapshot.runningCount} running, ${snapshot.doneCount}/${snapshot.agentCount} done${loops}`;
  return `workflow ${snapshot.name}: ${snapshot.doneCount}/${snapshot.agentCount} done${loops}`;
}

function agentStatusSuffix(agent: WorkflowAgentSnapshot): string {
  const parts: string[] = [];
  if (agent.cached) parts.push("cached");
  if (agent.mode) parts.push(agent.mode);
  if (agent.execution) {
    const requested = agent.execution.requested;
    if (Object.keys(requested).length) parts.push(`requested ${shorten(JSON.stringify(requested), 72)}`);
    parts.push(`selected ${shorten(JSON.stringify(agent.execution.selected), 72)}`);
    parts.push(
      agent.execution.effective
        ? `actual ${shorten(JSON.stringify(agent.execution.effective), 72)}`
        : "actual unresolved",
    );
    parts.push(`policy ${agent.execution.toolPolicy}`);
    parts.push(`fp ${agent.execution.toolEnvironmentFingerprint.slice(0, 12)}`);
    if (agent.execution.failure) parts.push(`failure ${shorten(agent.execution.failure.message, 60)}`);
  }
  if (agent.resultRef) parts.push(shorten(agent.resultRef, 60));
  if (agent.errorRef) parts.push(`error: ${shorten(agent.errorRef, 50)}`);
  return parts.length ? ` · ${parts.join(" · ")}` : "";
}

function loopStatusLabel(status: WorkflowLoopStatus): string {
  switch (status) {
    case "running":
      return "active";
    case "complete":
      return "complete";
    case "blocked":
      return "blocked";
    case "failed":
      return "failed";
    case "unknown":
      return "unknown";
  }
}

function loopActionLabel(action: WorkflowLoopActionSnapshot): string {
  if (action.label) return action.label;
  if (action.kind && action.key) return `${action.kind}: ${action.key}`;
  return action.key;
}

function loopActionStatusSuffix(action: WorkflowLoopActionSnapshot): string {
  switch (action.status) {
    case "cached":
      return " · cached";
    case "error":
      return action.error ? ` · error: ${shorten(action.error, 40)}` : " · error";
    case "blocked":
      return " · blocked";
    default:
      return "";
  }
}

function loopActionStatusIcon(status: WorkflowLoopActionStatus): string {
  switch (status) {
    case "running":
      return "●";
    case "done":
      return "✓";
    case "cached":
      return "↻";
    case "error":
      return "✗";
    case "blocked":
      return "!";
    case "unknown":
      return "○";
  }
}

function statusIcon(status: WorkflowAgentStatus): string {
  switch (status) {
    case "queued":
      return "○";
    case "running":
      return "●";
    case "done":
      return "✓";
    case "error":
      return "✗";
    case "skipped":
      return "-";
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function shorten(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function preview(value: unknown, max = 80): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
