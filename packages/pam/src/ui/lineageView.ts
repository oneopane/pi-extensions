import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection, PamObjectRef, PamRelationEdge } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { inspectPamObject, lineageProjectionService } from "../services/projections";
import { SimpleMenu, type SimpleMenuItem } from "./components";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }
function statusMark(status?: string): string { return ["failed", "blocked", "output_invalid"].includes(status ?? "") ? "!" : ["running", "open", "queued", "draft"].includes(status ?? "") ? "~" : "✓"; }

export function lineageLines(root: PamObjectRef, edges: PamRelationEdge[], nodes: PamObjectProjection[]): string[] {
  const statusFor = (ref: PamObjectRef) => nodes.find(node => formatPamObjectRef(node.ref) === formatPamObjectRef(ref))?.status;
  return [
    `PAM Lineage · ${formatPamObjectRef(root)}`,
    `${nodes.length} node(s), ${edges.length} edge(s)`,
    "",
    "Nodes:",
    ...nodes.map(node => `  ${statusMark(node.status)} ${formatPamObjectRef(node.ref)} ${node.title}${node.status ? ` [${node.status}]` : ""}`),
    "",
    "Edges:",
    ...(edges.length ? edges.map(edge => `  ${statusMark(statusFor(edge.to))} ${formatPamObjectRef(edge.from)} -${edge.relation}-> ${formatPamObjectRef(edge.to)}`) : ["  none"])
  ];
}

function lineageItems(root: PamObjectRef, nodes: PamObjectProjection[]): SimpleMenuItem<PamObjectRef>[] {
  return nodes.filter(node => formatPamObjectRef(node.ref) !== formatPamObjectRef(root)).map(node => ({ label: `Inspect ${formatPamObjectRef(node.ref)}`, description: `${node.title}${node.status ? ` · ${node.status}` : ""}`, value: node.ref }));
}

export async function openLineageView(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, ref: PamObjectRef): Promise<{ root: PamObjectRef; edges: PamRelationEdge[]; nodes: PamObjectProjection[] }> {
  const lineage = await lineageProjectionService(serviceCtx, ref);
  const projection = await inspectPamObject(serviceCtx, ref);
  const lines = lineageLines(lineage.root, lineage.edges, lineage.nodes);
  const items = lineageItems(ref, lineage.nodes);
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.custom !== "function") {
    notify(ctx, lines.join("\n"), projection.severity === "error" || projection.severity === "critical" ? "error" : "info");
    sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} lineage (${lineage.nodes.length} nodes)`);
    return lineage;
  }
  const selected = await contextObject(ctx).ui.custom((tui: any, theme: any, _kb: any, done: (value: PamObjectRef | null) => void) => {
    const style = { accent: (text: string) => theme?.fg ? theme.fg("accent", text) : text, muted: (text: string) => theme?.fg ? theme.fg("dim", text) : text, selected: (text: string) => theme?.bg && theme?.fg ? theme.bg("selectedBg", theme.fg("accent", text)) : text };
    const menu = new SimpleMenu<PamObjectRef>(`PAM Lineage · ${formatPamObjectRef(ref)}`, lines, items, done, style);
    return { render: (width: number) => menu.render(width), invalidate: () => menu.invalidate(), handleInput: (data: string) => { menu.handleInput?.(data); if (typeof tui?.requestRender === "function") tui.requestRender(); } };
  }, { overlay: true, overlayOptions: { width: "85%", margin: 1 } });
  if (selected) await openPamObjectInspector(pi, ctx, serviceCtx, selected);
  sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} lineage (${lineage.nodes.length} nodes)`);
  return lineage;
}
