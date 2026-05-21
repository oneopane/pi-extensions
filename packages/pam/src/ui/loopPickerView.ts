import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { PamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { listPamLoopRuns, formatLoopCompletionDescription, formatLoopListRow, type LoopRunSummary } from "./loopWatchModel";
import { openPamLoopWatcher } from "./loopWatcherView";
import { openPamObjectInspector } from "./inspectView";
import { openTimelineView } from "./timelineView";

export type LoopPickerAction =
  | { kind: "watch"; ref: PamObjectRef }
  | { kind: "inspect"; ref: PamObjectRef }
  | { kind: "timeline"; ref: PamObjectRef }
  | null;

const BODY_LINES = 14;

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
  if (["succeeded", "completed", "exhausted"].includes(status ?? "")) return "✓";
  return "·";
}

export function formatLoopPickerText(loops: LoopRunSummary[]): string {
  if (!loops.length) return "No active or recent PAM loops found.";
  return ["Active/recent PAM loops", ...loops.map(formatLoopListRow), "", "Open with: /pam loop watch programRun:<id>"].join("\n");
}

export class PamLoopPickerModal implements Component {
  private selected = 0;
  private scroll = 0;
  private refreshing = false;
  private refreshError?: string;
  private lastRefreshAt?: string;
  private disposed = false;

  constructor(
    private loops: LoopRunSummary[],
    private readonly tui: { requestRender?: () => void } | undefined,
    private readonly theme: any,
    private readonly done: (action: LoopPickerAction) => void,
    private readonly refreshLoops: () => Promise<LoopRunSummary[]>
  ) {}

  private clampSelection(): void {
    this.selected = Math.max(0, Math.min(Math.max(0, this.loops.length - 1), this.selected));
    this.scroll = Math.max(0, Math.min(Math.max(0, this.loops.length - BODY_LINES), this.scroll));
    if (this.selected < this.scroll) this.scroll = this.selected;
    if (this.selected >= this.scroll + BODY_LINES) this.scroll = Math.max(0, this.selected - BODY_LINES + 1);
  }

  private move(delta: number): void { this.selected += delta; this.clampSelection(); }
  private current(): LoopRunSummary | undefined { return this.loops[this.selected]; }
  private currentRef(): PamObjectRef | undefined { const current = this.current(); return current ? { type: "programRun", id: current.programRunId } : undefined; }
  private activate(kind: "watch" | "inspect" | "timeline" = "watch"): void {
    const ref = this.currentRef();
    if (ref) this.done({ kind, ref });
  }

  private refresh(): void {
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    this.refreshError = undefined;
    this.tui?.requestRender?.();
    void this.refreshLoops().then(loops => {
      if (this.disposed) return;
      this.loops = loops;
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

  render(width: number): string[] {
    const w = Math.max(1, width);
    const inner = Math.max(0, w - 2);
    const border = (text: string) => styled(this.theme, "border", text);
    const accent = (text: string) => styled(this.theme, "accent", text);
    const dim = (text: string) => styled(this.theme, "dim", text);
    const selectedStyle = (text: string) => this.theme?.bg && this.theme?.fg ? this.theme.bg("selectedBg", this.theme.fg("accent", text)) : accent(text);
    const hline = (left: string, fill: string, right: string) => w <= 1 ? fit(left, w) : border(`${left}${fill.repeat(inner)}${right}`);
    const boxed = (content: string) => w <= 2 ? fit(content, w) : border("│") + fit(content, inner) + border("│");
    const status = this.refreshing ? "refreshing…" : this.refreshError ? `refresh failed: ${this.refreshError}` : this.lastRefreshAt ? `last ${this.lastRefreshAt}` : `${this.loops.length} loop(s)`;
    const out: string[] = [];
    out.push(hline("╭", "─", "╮"));
    out.push(boxed(` ${accent("Active PAM Loops")} ${dim(status)}`));
    out.push(hline("├", "─", "┤"));
    const visible = this.loops.slice(this.scroll, this.scroll + BODY_LINES);
    if (!visible.length) out.push(boxed(` ${dim("No active or recent PAM loops found.")}`));
    for (let i = 0; i < BODY_LINES; i += 1) {
      const loop = visible[i];
      if (!loop) { if (visible.length) out.push(boxed("")); continue; }
      const absolute = this.scroll + i;
      const prefix = absolute === this.selected ? "›" : " ";
      const text = `${prefix} ${statusMark(loop.status)} ${loop.ref}  ${formatLoopCompletionDescription(loop)}`;
      out.push(boxed(` ${absolute === this.selected ? selectedStyle(text) : text}`));
    }
    out.push(hline("├", "─", "┤"));
    out.push(boxed(` ${dim(`Enter watch • I inspect • T timeline • R refresh • ↑↓ move • q close • scroll ${this.scroll}/${Math.max(0, this.loops.length - BODY_LINES)}`)}`));
    out.push(hline("╰", "─", "╯"));
    return out.map(line => truncateToWidth(line, w, "", false));
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || data === "q") return this.done(null);
    if (data === "R" || data === "r") this.refresh();
    else if (matchesKey(data, Key.up) || data === "k") this.move(-1);
    else if (matchesKey(data, Key.down) || data === "j") this.move(1);
    else if (matchesKey(data, Key.pageUp)) this.move(-BODY_LINES);
    else if (matchesKey(data, Key.pageDown)) this.move(BODY_LINES);
    else if (matchesKey(data, Key.enter)) return this.activate("watch");
    else if (data === "I" || data === "i") return this.activate("inspect");
    else if (data === "T" || data === "t") return this.activate("timeline");
    else return;
    this.tui?.requestRender?.();
  }

  invalidate(): void {}
  dispose(): void { this.disposed = true; }
}

async function loadLoops(serviceCtx: ServiceContext): Promise<LoopRunSummary[]> { return listPamLoopRuns(serviceCtx, { limit: 30, includeCompleted: true }); }

export async function openPamLoopPicker(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext): Promise<void> {
  const ui = contextObject(ctx).ui;
  const loops = await loadLoops(serviceCtx);
  if (!hasUi(ctx) || typeof ui?.custom !== "function") {
    notify(ctx, formatLoopPickerText(loops), "info");
    return;
  }

  const action = await ui.custom((tui: any, theme: any, _kb: any, done: (action: LoopPickerAction) => void) => {
    let modal: PamLoopPickerModal;
    const finish = (next: LoopPickerAction) => { modal.dispose(); done(next); };
    modal = new PamLoopPickerModal(loops, tui, theme, finish, () => loadLoops(serviceCtx));
    return modal;
  }, { overlay: true, overlayOptions: { anchor: "center", width: "88%", minWidth: 64, maxHeight: "80%", margin: 1 } });

  if (action?.kind === "watch") await openPamLoopWatcher(pi, ctx, serviceCtx, action.ref.id);
  else if (action?.kind === "inspect") await openPamObjectInspector(pi, ctx, serviceCtx, action.ref, { emitMessage: false });
  else if (action?.kind === "timeline") await openTimelineView(pi, ctx, serviceCtx, action.ref);
}
