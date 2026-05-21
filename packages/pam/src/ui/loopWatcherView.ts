import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { buildLoopWatchModel, type LoopWatchIteration, type LoopWatchModel, type LoopWatchSession } from "./loopWatchModel";
import { readLoopTranscriptTail, type LoopTranscriptTail } from "./loopTranscript";
import { openPamObjectInspector } from "./inspectView";
import { openTimelineView } from "./timelineView";

export type LoopWatcherAction =
  | { kind: "inspect"; ref: PamObjectRef }
  | { kind: "timeline"; ref: PamObjectRef }
  | null;

export interface LoopWatcherData {
  model: LoopWatchModel;
  transcript?: LoopTranscriptTail;
}

interface LoopWatcherLoaders {
  refreshData: () => Promise<LoopWatcherData>;
}

const ITERATION_LINES = 8;
const TRANSCRIPT_LINES = 13;

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }
function styled(theme: any, color: string, text: string): string { return theme?.fg ? theme.fg(color, text) : text; }
function fit(text: string, width: number): string {
  const w = Math.max(0, width);
  const truncated = truncateToWidth(text, w, "…", false);
  return truncated + " ".repeat(Math.max(0, w - visibleWidth(truncated)));
}
function statusMark(status?: string): string {
  if (["failed", "blocked", "output_invalid", "error"].includes(status ?? "")) return "!";
  if (["running", "queued", "paused"].includes(status ?? "")) return "~";
  if (["succeeded", "completed"].includes(status ?? "")) return "✓";
  return "·";
}
function sessionLabel(session: LoopWatchSession | undefined): string {
  if (!session) return "no session";
  return `${session.agentId ?? "agent"} ${session.sessionId ?? session.bindingId} ${session.grouping}`;
}

export class PamLoopWatcherModal implements Component {
  private mode: "transcript" | "state" = "transcript";
  private selectedIteration = 0;
  private selectedSession = 0;
  private follow = true;
  private refreshing = false;
  private refreshError?: string;
  private lastRefreshAt?: string;
  private disposed = false;
  private timer?: ReturnType<typeof setInterval>;
  private liveIntervalMs = 1500;

  constructor(
    private data: LoopWatcherData,
    private readonly tui: { requestRender?: () => void } | undefined,
    private readonly theme: any,
    private readonly done: (action: LoopWatcherAction) => void,
    private readonly loaders: LoopWatcherLoaders
  ) {
    this.selectFollowTarget();
  }

  private currentIteration(): LoopWatchIteration | undefined { return this.data.model.iterations[this.selectedIteration]; }
  private currentSession(): LoopWatchSession | undefined { return this.currentIteration()?.sessions[this.selectedSession]; }

  private selectFollowTarget(): void {
    const iterations = this.data.model.iterations;
    if (!iterations.length) { this.selectedIteration = 0; this.selectedSession = 0; return; }
    if (this.follow) {
      this.selectedIteration = Math.max(0, iterations.length - 1);
      this.selectedSession = 0;
    }
    this.clampSelection();
  }

  private clampSelection(): void {
    const iterations = this.data.model.iterations;
    this.selectedIteration = Math.max(0, Math.min(Math.max(0, iterations.length - 1), this.selectedIteration));
    const sessions = this.currentIteration()?.sessions ?? [];
    this.selectedSession = Math.max(0, Math.min(Math.max(0, sessions.length - 1), this.selectedSession));
  }

  private moveIteration(delta: number): void {
    this.follow = false;
    this.selectedIteration += delta;
    this.selectedSession = 0;
    this.clampSelection();
  }

  private cycleSession(): void {
    this.follow = false;
    const sessions = this.currentIteration()?.sessions ?? [];
    if (!sessions.length) return;
    this.selectedSession = (this.selectedSession + 1) % sessions.length;
  }

  private refresh(): void {
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    this.refreshError = undefined;
    this.tui?.requestRender?.();
    void this.loaders.refreshData().then(data => {
      if (this.disposed) return;
      this.data = data;
      this.refreshing = false;
      this.lastRefreshAt = new Date().toLocaleTimeString();
      this.selectFollowTarget();
      this.tui?.requestRender?.();
    }).catch(error => {
      if (this.disposed) return;
      this.refreshing = false;
      this.refreshError = error instanceof Error ? error.message : String(error);
      this.tui?.requestRender?.();
    });
  }

  private setLive(enabled: boolean): void {
    this.follow = enabled;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (enabled) {
      this.refresh();
      this.timer = setInterval(() => this.refresh(), this.liveIntervalMs);
      if (typeof (this.timer as any).unref === "function") (this.timer as any).unref();
    }
    this.tui?.requestRender?.();
  }

  private action(kind: "inspect" | "timeline"): void {
    this.done({ kind, ref: { type: "programRun", id: this.data.model.programRunId } });
  }

  private headerText(): string {
    const model = this.data.model;
    const current = this.currentIteration();
    const iteration = current ? `iteration ${current.iteration + 1}${model.maxIterations ? `/${model.maxIterations}` : ""}` : "no iterations";
    return `PAM Loop ${model.programRunId} · ${model.status} · ${iteration} · follow ${this.follow ? "on" : "off"}`;
  }

  private footerText(): string {
    const refreshed = this.lastRefreshAt ? `last ${this.lastRefreshAt}` : "last never";
    const status = this.refreshing ? "refreshing…" : this.refreshError ? `refresh failed: ${this.refreshError}` : refreshed;
    return `S state • F follow • R refresh • J/K iteration • Tab session • O inspect • T timeline • q close • ${status}`;
  }

  private iterationRows(width: number): string[] {
    const rows = this.data.model.iterations.length ? this.data.model.iterations : [{ iteration: 0, status: "waiting", checkpointIds: [], observationIds: [], sessions: [] } as LoopWatchIteration];
    return rows.slice(-ITERATION_LINES).map((iteration, index, visible) => {
      const absolute = this.data.model.iterations.length ? this.data.model.iterations.length - visible.length + index : 0;
      const selected = absolute === this.selectedIteration;
      const session = iteration.sessions[0];
      const prefix = selected ? "›" : " ";
      const text = `${prefix} ${statusMark(iteration.status)} ${iteration.iteration} ${iteration.itemSummary ?? iteration.summary ?? "iteration"} ${session ? `· ${sessionLabel(session)}` : "· waiting for session"}`;
      return fit(selected ? styled(this.theme, "accent", text) : text, width);
    });
  }

  private transcriptRows(width: number): string[] {
    const current = this.currentIteration();
    const session = this.currentSession();
    const out = [`Transcript · iteration ${current?.iteration ?? "?"} · ${sessionLabel(session)}`];
    if (this.data.transcript?.warnings.length) out.push(...this.data.transcript.warnings.slice(0, 2).map(warning => `warning: ${warning}`));
    if (!session) out.push(this.data.model.missingSessionReason ?? "Waiting for session binding for this iteration.");
    else if (!this.data.transcript?.lines.length) out.push("No transcript lines available yet.");
    else out.push(...this.data.transcript.lines.slice(-TRANSCRIPT_LINES).map(line => line.text));
    return out.slice(0, TRANSCRIPT_LINES + 3).map(line => fit(line, width));
  }

  private stateRows(width: number): string[] {
    const model = this.data.model;
    const current = this.currentIteration();
    const rows = [
      `Loop State · ${model.programRunId}`,
      `status: ${model.status}`,
      `iterations: ${model.iterations.length}${model.maxIterations ? `/${model.maxIterations}` : ""}`,
      `current: ${current ? `${current.iteration} ${current.status ?? ""} ${current.summary ?? current.itemSummary ?? ""}` : "none"}`,
      `checkpoints: ${model.checkpoints.map(checkpoint => checkpoint.checkpointId).join(", ") || "none"}`,
      `observations: ${model.observations.map(observation => observation.observationId).join(", ") || "none"}`,
      `sessions: ${model.sessions.length} bound, ${model.unmatchedSessions.length} unmatched`,
      `selected session: ${sessionLabel(this.currentSession())}`
    ];
    if (current?.state !== undefined) rows.push(`state: ${JSON.stringify(current.state)}`);
    return rows.map(line => fit(line, width));
  }

  render(width: number): string[] {
    const w = Math.max(1, width);
    const inner = Math.max(0, w - 2);
    const border = (text: string) => styled(this.theme, "border", text);
    const hline = (left: string, fill: string, right: string) => w <= 1 ? fit(left, w) : border(`${left}${fill.repeat(inner)}${right}`);
    const boxed = (content: string) => w <= 2 ? fit(content, w) : border("│") + fit(content, inner) + border("│");
    const accent = (text: string) => styled(this.theme, "accent", text);
    const dim = (text: string) => styled(this.theme, "dim", text);
    const out: string[] = [];
    out.push(hline("╭", "─", "╮"));
    out.push(boxed(` ${accent(this.headerText())}`));
    out.push(hline("├", "─", "┤"));
    out.push(boxed(` ${dim("Iterations")}`));
    for (const row of this.iterationRows(inner - 1)) out.push(boxed(` ${row}`));
    out.push(hline("├", "─", "┤"));
    const body = this.mode === "state" ? this.stateRows(inner - 1) : this.transcriptRows(inner - 1);
    for (let i = 0; i < TRANSCRIPT_LINES + 3; i += 1) out.push(boxed(` ${body[i] ?? ""}`));
    out.push(hline("├", "─", "┤"));
    out.push(boxed(` ${dim(this.footerText())}`));
    out.push(hline("╰", "─", "╯"));
    return out.map(line => truncateToWidth(line, w, "", false));
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || data === "q") return this.done(null);
    if (data === "S" || data === "s") this.mode = this.mode === "state" ? "transcript" : "state";
    else if (data === "F" || data === "f") this.setLive(!this.follow);
    else if (data === "R" || data === "r") this.refresh();
    else if (data === "J" || data === "j" || matchesKey(data, Key.down)) this.moveIteration(1);
    else if (data === "K" || data === "k" || matchesKey(data, Key.up)) this.moveIteration(-1);
    else if (matchesKey(data, Key.tab)) this.cycleSession();
    else if (data === "O" || data === "o" || matchesKey(data, Key.enter)) return this.action("inspect");
    else if (data === "T" || data === "t") return this.action("timeline");
    else return;
    this.tui?.requestRender?.();
  }

  invalidate(): void {}
  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

async function loadWatcherData(serviceCtx: ServiceContext, programRunId: string): Promise<LoopWatcherData> {
  const model = await buildLoopWatchModel(serviceCtx, programRunId);
  const latest = model.iterations[model.iterations.length - 1];
  const session = latest?.sessions[0];
  const transcript = await readLoopTranscriptTail(session?.sessionFile, { maxEntries: 120, maxLines: 160 });
  return { model, transcript };
}

export async function openPamLoopWatcher(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, programRunId: string): Promise<void> {
  const ui = contextObject(ctx).ui;
  const ref: PamObjectRef = { type: "programRun", id: programRunId };
  if (!hasUi(ctx) || typeof ui?.custom !== "function") {
    const data = await loadWatcherData(serviceCtx, programRunId);
    const latest = data.model.iterations[data.model.iterations.length - 1];
    notify(ctx, [`PAM Loop ${programRunId} · ${data.model.status}`, `iterations: ${data.model.iterations.length}${data.model.maxIterations ? `/${data.model.maxIterations}` : ""}`, latest?.summary ?? latest?.itemSummary ?? "No iteration summary", `watch: /pam loop watch ${formatPamObjectRef(ref)}`].join("\n"), "info");
    return;
  }

  const initial = await loadWatcherData(serviceCtx, programRunId);
  const action = await ui.custom((tui: any, theme: any, _kb: any, done: (action: LoopWatcherAction) => void) => {
    let modal: PamLoopWatcherModal;
    const finish = (next: LoopWatcherAction) => { modal.dispose(); done(next); };
    modal = new PamLoopWatcherModal(initial, tui, theme, finish, { refreshData: () => loadWatcherData(serviceCtx, programRunId) });
    return modal;
  }, { overlay: true, overlayOptions: { anchor: "center", width: "90%", minWidth: 72, maxHeight: "85%", margin: 1 } });

  if (action?.kind === "inspect") await openPamObjectInspector(pi, ctx, serviceCtx, ref, { emitMessage: false });
  else if (action?.kind === "timeline") await openTimelineView(pi, ctx, serviceCtx, ref);
}
