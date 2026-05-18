import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection, PamObjectRef, TimelineEvent } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { inspectPamObject, timelineProjectionService } from "../services/projections";
import { SimpleMenu, type SimpleMenuItem, textBlock } from "./components";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

function severityMark(severity?: string): string { return severity === "error" || severity === "critical" ? "!" : severity === "warn" ? "~" : "·"; }

export function timelineLines(ref: PamObjectRef, events: TimelineEvent[]): string[] {
  return [`PAM Timeline · ${formatPamObjectRef(ref)}`, `${events.length} event(s)`, "", ...events.map(event => `  ${severityMark(event.severity)} ${event.timestamp} ${event.label}${event.refs?.length ? ` (${event.refs.map(formatPamObjectRef).join(", ")})` : ""}`)];
}

function timelineItems(root: PamObjectRef, events: TimelineEvent[]): SimpleMenuItem<PamObjectRef>[] {
  return events.flatMap(event => (event.refs ?? []).filter(ref => formatPamObjectRef(ref) !== formatPamObjectRef(root)).map(ref => ({ label: `Inspect ${formatPamObjectRef(ref)}`, description: `${event.timestamp} ${event.label}`, value: ref }))).filter((item, index, all) => all.findIndex(other => formatPamObjectRef(other.value) === formatPamObjectRef(item.value)) === index);
}

export async function openTimelineView(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, ref: PamObjectRef): Promise<TimelineEvent[]> {
  const events = await timelineProjectionService(serviceCtx, ref);
  const projection: PamObjectProjection = await inspectPamObject(serviceCtx, ref);
  const lines = timelineLines(ref, events);
  const items = timelineItems(ref, events);
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.custom !== "function") {
    notify(ctx, lines.join("\n"), projection.severity === "error" || projection.severity === "critical" ? "error" : "info");
    sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} timeline (${events.length} events)`);
    return events;
  }
  const selected = await contextObject(ctx).ui.custom((tui: any, theme: any, _kb: any, done: (value: PamObjectRef | null) => void) => {
    const style = { accent: (text: string) => theme?.fg ? theme.fg("accent", text) : text, muted: (text: string) => theme?.fg ? theme.fg("dim", text) : text, selected: (text: string) => theme?.bg && theme?.fg ? theme.bg("selectedBg", theme.fg("accent", text)) : text };
    const menu = items.length ? new SimpleMenu<PamObjectRef>(`PAM Timeline · ${formatPamObjectRef(ref)}`, lines, items, done, style) : textBlock([...lines, "", "esc close"]);
    return { render: (width: number) => menu.render(width), invalidate: () => menu.invalidate(), handleInput: (data: string) => { menu.handleInput?.(data); if (typeof tui?.requestRender === "function") tui.requestRender(); } };
  }, { overlay: true, overlayOptions: { width: "85%", margin: 1 } });
  if (selected) await openPamObjectInspector(pi, ctx, serviceCtx, selected);
  sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} timeline (${events.length} events)`);
  return events;
}
