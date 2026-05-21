import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { PamObjectRef } from "../core/objects";
import { formatPamObjectRef, parsePamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { listPamObjects } from "../services/projections";
import { dashboardLines, getSessionPath } from "../registerSupport";
import { executePamObjectAction } from "../services/actions";
import { openPamObjectInspector } from "./inspectView";
import { openLineageView } from "./lineageView";
import { openPamManualModal } from "./manualView";
import { openPamLoopWatcher } from "./loopWatcherView";
import { formatLoopCompletionDescription, listPamLoopRuns } from "./loopWatchModel";
import { openPolicyTraceView } from "./policyTraceView";
import { openTimelineView } from "./timelineView";
import { openTopologyView } from "./topologyView";

type DashboardSectionId = "overview" | "activeWork" | "attention" | "runs" | "queue" | "failures" | "annotations" | "manual";
type DashboardAction =
  | { kind: "inspect"; ref: PamObjectRef }
  | { kind: "watch-loop"; ref: PamObjectRef }
  | { kind: "manual" }
  | { kind: "timeline"; ref: PamObjectRef }
  | { kind: "topology"; ref: PamObjectRef }
  | { kind: "lineage"; ref: PamObjectRef }
  | { kind: "policy"; ref: PamObjectRef }
  | null;

interface DashboardRow {
  label: string;
  detail?: string;
  ref?: PamObjectRef;
  action?: "manual" | "watch-loop";
  muted?: boolean;
}

interface DashboardData {
  snapshot: any;
  activeWork: DashboardRow[];
  runs: DashboardRow[];
}

const SECTIONS: Array<{ id: DashboardSectionId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "activeWork", label: "Active Work" },
  { id: "attention", label: "Attention" },
  { id: "runs", label: "Runs" },
  { id: "queue", label: "Queue" },
  { id: "failures", label: "Failures" },
  { id: "annotations", label: "Annotations" },
  { id: "manual", label: "Manual" }
];
const BODY_LINES = 18;

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

function fit(text: string, width: number): string {
  const w = Math.max(0, width);
  const truncated = truncateToWidth(text, w, "…", false);
  return truncated + " ".repeat(Math.max(0, w - visibleWidth(truncated)));
}

function styled(theme: any, color: string, text: string): string { return theme?.fg ? theme.fg(color, text) : text; }
function statusMark(status?: string): string {
  if (["failed", "blocked", "output_invalid", "error", "critical"].includes(status ?? "")) return "!";
  if (["running", "open", "queued", "draft", "acknowledged", "warn"].includes(status ?? "")) return "~";
  if (["succeeded", "resolved", "allowed"].includes(status ?? "")) return "✓";
  return "·";
}

function rowRef(ref?: PamObjectRef): string { return ref ? formatPamObjectRef(ref) : ""; }
function parseRef(value?: string): PamObjectRef | undefined { return value ? parsePamObjectRef(value) : undefined; }

async function loadDashboardData(serviceCtx: ServiceContext, snapshot: any): Promise<DashboardData> {
  const runProjections = await listPamObjects(serviceCtx, "run", { limit: 10 }).catch(() => []);
  const loops = await listPamLoopRuns(serviceCtx, { limit: 10, includeCompleted: true }).catch(() => []);
  return {
    snapshot,
    activeWork: loops.map(loop => ({
      label: `${statusMark(loop.status)} loop ${loop.ref}`,
      detail: formatLoopCompletionDescription(loop),
      ref: { type: "programRun" as const, id: loop.programRunId },
      action: "watch-loop" as const
    })),
    runs: runProjections.map(projection => ({
      label: `${statusMark(projection.status)} ${formatPamObjectRef(projection.ref)} · ${projection.title}`,
      detail: projection.status,
      ref: projection.ref
    }))
  };
}

function overviewRows(snapshot: any): DashboardRow[] {
  const counts = snapshot.counts ?? {};
  const queue = snapshot.queue ?? {};
  const rows: DashboardRow[] = [
    { label: `backend: ${snapshot.backend ?? "unknown"}`, detail: `store: ${snapshot.store ?? "unknown"}` },
    { label: `gate: ${snapshot.gateState?.status ?? "unknown"}`, detail: snapshot.gateState?.ruleId ?? snapshot.gateState?.reason },
    { label: `runs: ${counts.runs ?? 0}`, detail: JSON.stringify(counts.runsByStatus ?? {}) },
    { label: `tasks: ${JSON.stringify(counts.tasksByStatus ?? {})}` },
    { label: `queue: in=${queue.inbox ?? 0} out=${queue.outbox ?? 0}`, detail: queue.nextTaskId ? `next ${queue.nextTaskId}` : "next none" },
    { label: `attention: open=${snapshot.attention?.open ?? 0} ack=${snapshot.attention?.acknowledged ?? 0}`, detail: `critical=${snapshot.attention?.critical ?? 0} error=${snapshot.attention?.error ?? 0} warn=${snapshot.attention?.warn ?? 0}` }
  ];
  if (snapshot.activeRun?.runId) rows.push({ label: `active: ${snapshot.activeRun.runId}`, detail: snapshot.activeRun.status, ref: { type: "run", id: snapshot.activeRun.runId } });
  return rows;
}

function attentionRows(snapshot: any): DashboardRow[] {
  const items = snapshot.attention?.items ?? [];
  return items.length ? items.map((item: any) => ({
    label: `${statusMark(item.severity)} ${item.severity ?? "info"}/${item.status ?? "open"} ${item.title ?? "attention"}`,
    detail: item.summary ?? item.ref,
    ref: parseRef(item.ref)
  })) : [{ label: "PAM attention is clear.", muted: true }];
}

function queueRows(snapshot: any): DashboardRow[] {
  const queue = snapshot.queue ?? {};
  const rows: DashboardRow[] = [
    { label: `inbox: ${queue.inbox ?? 0}` },
    { label: `outbox: ${queue.outbox ?? 0}` }
  ];
  if (queue.nextTaskId) rows.push({ label: `next task: ${queue.nextTaskId}`, ref: { type: "task", id: queue.nextTaskId } });
  for (const taskId of queue.runningTaskIds ?? []) rows.push({ label: `running task: ${taskId}`, ref: { type: "task", id: taskId } });
  return rows;
}

function failureRows(snapshot: any): DashboardRow[] {
  const failures = snapshot.recentFailures ?? [];
  return failures.length ? failures.map((failure: any) => {
    const ref = failure.kind === "task" ? { type: "task", id: failure.id } as PamObjectRef
      : failure.taskId ? { type: "task", id: failure.taskId } as PamObjectRef
      : failure.runId ? { type: "run", id: failure.runId } as PamObjectRef
      : undefined;
    return { label: `${statusMark(failure.status ?? failure.eventType)} ${failure.kind}:${failure.id}`, detail: failure.reason ?? failure.status ?? failure.eventType, ref };
  }) : [{ label: "No recent failures.", muted: true }];
}

function annotationRows(snapshot: any): DashboardRow[] {
  const annotations = snapshot.annotations ?? [];
  return annotations.length ? annotations.map((annotation: any) => ({
    label: `${statusMark(annotation.severity)} ${annotation.severity ?? "info"}/${annotation.classification ?? "note"} ${annotation.annotationId ?? "annotation"}`,
    detail: annotation.note,
    ref: annotation.runId ? { type: "run", id: annotation.runId } as PamObjectRef : annotation.taskId ? { type: "task", id: annotation.taskId } as PamObjectRef : undefined
  })) : [{ label: "No recent annotations.", muted: true }];
}

function manualRows(): DashboardRow[] { return [{ label: "Open PAM user manual", detail: "Press enter or m", action: "manual" }]; }

export class PamDashboardModal implements Component {
  private sectionIndex = 0;
  private selected = 0;
  private scroll = 0;
  private refreshing = false;
  private refreshError?: string;
  private live = false;
  private liveIntervalMs = 5000;
  private timer?: ReturnType<typeof setInterval>;
  private disposed = false;
  private lastRefreshAt?: string;

  constructor(
    private data: DashboardData,
    private readonly tui: { requestRender?: () => void } | undefined,
    private readonly theme: any,
    private readonly done: (action: DashboardAction) => void,
    private readonly refreshData: () => Promise<DashboardData>,
    private readonly runAttentionAction: (kind: "acknowledge" | "resolve-attention", ref: PamObjectRef) => Promise<void> = async () => {}
  ) {}

  private currentSection(): DashboardSectionId { return SECTIONS[this.sectionIndex]?.id ?? "overview"; }

  private rowsFor(section = this.currentSection()): DashboardRow[] {
    if (section === "overview") return overviewRows(this.data.snapshot);
    if (section === "activeWork") return this.data.activeWork?.length ? this.data.activeWork : [{ label: "No active or recent PAM loops found.", muted: true }];
    if (section === "attention") return attentionRows(this.data.snapshot);
    if (section === "runs") return this.data.runs.length ? this.data.runs : [{ label: "No runs yet.", muted: true }];
    if (section === "queue") return queueRows(this.data.snapshot);
    if (section === "failures") return failureRows(this.data.snapshot);
    if (section === "annotations") return annotationRows(this.data.snapshot);
    return manualRows();
  }

  private clampSelection(): void {
    const rows = this.rowsFor();
    this.selected = Math.max(0, Math.min(Math.max(0, rows.length - 1), this.selected));
    this.scroll = Math.max(0, Math.min(Math.max(0, rows.length - BODY_LINES), this.scroll));
    if (this.selected < this.scroll) this.scroll = this.selected;
    if (this.selected >= this.scroll + BODY_LINES) this.scroll = Math.max(0, this.selected - BODY_LINES + 1);
  }

  private cycleSection(delta: number): void {
    this.sectionIndex = (this.sectionIndex + delta + SECTIONS.length) % SECTIONS.length;
    this.selected = 0;
    this.scroll = 0;
    this.clampSelection();
  }

  private move(delta: number): void {
    this.selected += delta;
    this.clampSelection();
  }

  private activate(kind: "inspect" | "timeline" | "topology" | "lineage" | "policy" = "inspect"): void {
    const row = this.rowsFor()[this.selected];
    if (!row) return;
    if (row.action === "manual" && kind === "inspect") return this.done({ kind: "manual" });
    if (row.action === "watch-loop" && kind === "inspect" && row.ref) return this.done({ kind: "watch-loop", ref: row.ref });
    if (row.ref) return this.done({ kind, ref: row.ref } as DashboardAction);
  }

  private refresh(): void {
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    this.refreshError = undefined;
    this.tui?.requestRender?.();
    void this.refreshData().then(data => {
      if (this.disposed) return;
      this.data = data;
      this.refreshing = false;
      this.lastRefreshAt = new Date().toLocaleTimeString();
      this.clampSelection();
      this.tui?.requestRender?.();
    }).catch(error => {
      if (this.disposed) return;
      this.refreshing = false;
      this.refreshError = error instanceof Error ? error.message : String(error);
      this.tui?.requestRender?.();
    });
  }

  private setLive(enabled: boolean): void {
    if (this.live === enabled) return;
    this.live = enabled;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (enabled) {
      this.refresh();
      this.timer = setInterval(() => this.refresh(), this.liveIntervalMs);
      if (typeof (this.timer as any).unref === "function") (this.timer as any).unref();
    }
    this.tui?.requestRender?.();
  }

  private helpText(): string {
    const last = this.lastRefreshAt ? `last refreshed ${this.lastRefreshAt}` : "last refreshed never";
    return `l live ${this.live ? "on" : "off"} • r refresh • ${last} • enter/o inspect • a ack • x resolve • ? manual • q/esc close`;
  }

  private attentionAction(kind: "acknowledge" | "resolve-attention"): void {
    const row = this.rowsFor()[this.selected];
    if (this.currentSection() !== "attention" || row?.ref?.type !== "attentionItem") return;
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    this.refreshError = undefined;
    this.tui?.requestRender?.();
    void this.runAttentionAction(kind, row.ref).then(() => this.refresh()).catch(error => {
      if (this.disposed) return;
      this.refreshing = false;
      this.refreshError = error instanceof Error ? error.message : String(error);
      this.tui?.requestRender?.();
    });
  }

  render(width: number): string[] {
    return width >= 104 ? this.renderTwoPane(width) : this.renderSinglePane(width);
  }

  private renderSinglePane(width: number, options: { compactHeader?: boolean } = {}): string[] {
    const w = Math.max(1, width);
    const inner = Math.max(0, w - 2);
    const border = (text: string) => styled(this.theme, "border", text);
    const hline = (left: string, fill: string, right: string) => w <= 1 ? fit(left, w) : border(`${left}${fill.repeat(inner)}${right}`);
    const boxed = (content: string) => w <= 2 ? fit(content, w) : border("│") + fit(content, inner) + border("│");
    const accent = (text: string) => styled(this.theme, "accent", text);
    const dim = (text: string) => styled(this.theme, "dim", text);
    const selectedStyle = (text: string) => this.theme?.bg && this.theme?.fg ? this.theme.bg("selectedBg", this.theme.fg("accent", text)) : accent(text);
    const rows = this.rowsFor();
    this.clampSelection();
    const visibleRows = rows.slice(this.scroll, this.scroll + BODY_LINES);
    const section = SECTIONS[this.sectionIndex]!;
    const tabs = SECTIONS.map((s, i) => i === this.sectionIndex ? accent(`[${s.label}]`) : s.label).join(" ");
    const status = this.refreshing ? styled(this.theme, "warning", "refreshing…") : this.refreshError ? styled(this.theme, "error", `refresh failed: ${this.refreshError}`) : dim(`backend ${this.data.snapshot.backend ?? "unknown"}`);
    const out: string[] = [];

    out.push(hline("╭", "─", "╮"));
    out.push(boxed(options.compactHeader ? ` ${accent("PAM Dashboard")}` : ` ${accent("PAM Dashboard")} ${dim(this.helpText())}`));
    out.push(boxed(` ${tabs}`));
    out.push(hline("├", "─", "┤"));
    out.push(boxed(` ${accent(section.label)} ${dim(`${rows.length} item(s)`)} ${status}`));

    for (let i = 0; i < BODY_LINES; i += 1) {
      const row = visibleRows[i];
      if (!row) { out.push(boxed("")); continue; }
      const absolute = this.scroll + i;
      const prefix = absolute === this.selected ? "› " : "  ";
      const ref = row.ref ? dim(` ${rowRef(row.ref)}`) : "";
      const detail = row.detail ? dim(` — ${row.detail}`) : "";
      const text = `${prefix}${row.label}${ref}${detail}`;
      const line = absolute === this.selected ? selectedStyle(text) : row.muted ? dim(text) : text;
      out.push(boxed(line));
    }

    out.push(hline("├", "─", "┤"));
    const selectedRow = rows[this.selected];
    const actions = selectedRow?.ref ? "enter/o inspect • a ack • x resolve • t timeline • g topology • L lineage • p policy" : "enter/o inspect • m/? manual";
    out.push(boxed(` ${dim(`${actions} • tab sections • ↑↓ move • scroll ${this.scroll}/${Math.max(0, rows.length - BODY_LINES)}`)}`));
    out.push(hline("╰", "─", "╯"));
    return out.map(line => truncateToWidth(line, w, "", false));
  }

  detailLinesFor(row: DashboardRow | undefined, width: number): string[] {
    const liveBadge = this.live ? "LIVE on" : "live off";
    const last = this.lastRefreshAt ? `last refreshed ${this.lastRefreshAt}` : "last refreshed never";
    const refreshStatus = this.refreshing ? "refreshing…" : this.refreshError ? `refresh failed: ${this.refreshError}` : last;
    const out = [
      `Details · ${liveBadge}`,
      refreshStatus,
      "l live • r refresh • ? manual • q close",
      ""
    ];
    if (!row) return out.concat(["No selection."]).map(line => fit(line, width));
    out.push(row.label);
    if (row.detail) out.push(`Detail: ${row.detail}`);
    if (row.ref) {
      out.push(`Ref: ${rowRef(row.ref)}`, "Enter opens inspector", "enter/o inspect • t timeline • g topology • L lineage • p policy");
      if (row.ref.type === "attentionItem") out.push("a acknowledge • x resolve");
    }
    else if (row.action === "manual") out.push("Press Enter or m to open manual.");
    else out.push("No PAM ref for this row.");
    if (row?.action === "watch-loop") out.push("Enter opens loop watcher.");
    return out.map(line => fit(line, width));
  }

  private renderTwoPane(width: number): string[] {
    const w = Math.max(1, width);
    const leftWidth = Math.min(44, Math.floor(w * 0.42));
    const rightWidth = Math.max(20, w - leftWidth - 1);
    const rows = this.renderSinglePane(leftWidth, { compactHeader: true });
    const current = this.rowsFor()[this.selected];
    const details = this.detailLinesFor(current, Math.max(1, rightWidth - 2));
    const border = (text: string) => styled(this.theme, "border", text);
    const rightBoxed = (content: string) => rightWidth <= 2 ? fit(content, rightWidth) : border("│") + fit(content, rightWidth - 2) + border("│");
    const right: string[] = [];
    right.push(border("╭" + "─".repeat(Math.max(0, rightWidth - 2)) + "╮"));
    for (let i = 0; i < rows.length - 2; i += 1) right.push(rightBoxed(` ${details[i] ?? ""}`));
    right.push(border("╰" + "─".repeat(Math.max(0, rightWidth - 2)) + "╯"));
    return rows.map((line, i) => truncateToWidth(line + border("│") + (right[i] ?? fit("", rightWidth)), w, "", false));
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || data === "q") return this.done(null);
    if (data === "m" || data === "?") return this.done({ kind: "manual" });
    if (data === "r") return this.refresh();
    if (data === "l") return this.setLive(!this.live);
    if (data === "a") return this.attentionAction("acknowledge");
    if (data === "x") return this.attentionAction("resolve-attention");
    if (matchesKey(data, Key.tab)) this.cycleSection(1);
    else if (matchesKey(data, Key.shift(Key.tab))) this.cycleSection(-1);
    else if (matchesKey(data, Key.up)) this.move(-1);
    else if (matchesKey(data, Key.down)) this.move(1);
    else if (matchesKey(data, Key.pageUp)) this.move(-BODY_LINES);
    else if (matchesKey(data, Key.pageDown)) this.move(BODY_LINES);
    else if (matchesKey(data, Key.enter) || data === "o") this.activate("inspect");
    else if (data === "t") this.activate("timeline");
    else if (data === "g") this.activate("topology");
    else if (data === "L") this.activate("lineage");
    else if (data === "p") this.activate("policy");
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

export async function openPamDashboardModal(
  pi: ExtensionAPI,
  ctx: unknown,
  serviceCtx: ServiceContext,
  snapshot: any,
  refreshSnapshot: () => Promise<any>
): Promise<void> {
  const ui = contextObject(ctx).ui;
  if (!hasUi(ctx) || typeof ui?.custom !== "function") {
    notify(ctx, dashboardLines(snapshot).slice(0, 8).join("\n"), "info");
    return;
  }

  let currentSnapshot = snapshot;
  let data = await loadDashboardData(serviceCtx, currentSnapshot);
  while (true) {
    const action = await ui.custom((tui: any, theme: any, _kb: any, done: (action: DashboardAction) => void) => {
      let modal: PamDashboardModal;
      const finish = (action: DashboardAction) => { modal.dispose(); done(action); };
      modal = new PamDashboardModal(
        data,
        tui,
        theme,
        finish,
        async () => {
          currentSnapshot = await refreshSnapshot();
          return loadDashboardData(serviceCtx, currentSnapshot);
        },
        async (kind, ref) => {
          await executePamObjectAction(serviceCtx, { actionId: `${kind}:${ref.type}:${ref.id}`, kind, label: kind === "acknowledge" ? "Acknowledge" : "Resolve", target: ref, enabled: true }, { operator: "pi-user", sessionPath: getSessionPath(ctx) });
          notify(ctx, `${kind === "acknowledge" ? "Acknowledged" : "Resolved"} ${rowRef(ref)}`, "success");
        }
      );
      return modal;
    }, { overlay: true, overlayOptions: { anchor: "center", width: "90%", minWidth: 72, maxHeight: "85%", margin: 1 } });

    if (action?.kind === "manual") {
      const manualResult = await openPamManualModal(ctx, { backToDashboard: true });
      if (manualResult === "back") {
        currentSnapshot = await refreshSnapshot();
        data = await loadDashboardData(serviceCtx, currentSnapshot);
        continue;
      }
    }
    if (action?.kind === "watch-loop") await openPamLoopWatcher(pi, ctx, serviceCtx, action.ref.id);
    else if (action?.kind === "inspect") await openPamObjectInspector(pi, ctx, serviceCtx, action.ref, { emitMessage: false });
    else if (action?.kind === "timeline") await openTimelineView(pi, ctx, serviceCtx, action.ref);
    else if (action?.kind === "topology") await openTopologyView(pi, ctx, serviceCtx, action.ref);
    else if (action?.kind === "lineage") await openLineageView(pi, ctx, serviceCtx, action.ref);
    else if (action?.kind === "policy") await openPolicyTraceView(pi, ctx, serviceCtx, action.ref);
    break;
  }
}
