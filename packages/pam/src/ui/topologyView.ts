import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection, PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { topologyProjectionService } from "../services/projections";
import { SimpleMenu, type SimpleMenuItem, textBlock } from "./components";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

function statusMark(status?: string): string {
  if (!status) return "·";
  if (["failed", "blocked", "output_invalid"].includes(status)) return "!";
  if (["running", "open", "queued", "draft"].includes(status)) return "~";
  return "✓";
}

export function topologyTreeLines(projection: PamObjectProjection): string[] {
  const raw = projection.raw as any;
  const lines = [`${projection.title}`, `${formatPamObjectRef(projection.ref)}${projection.status ? ` · ${projection.status}` : ""}`, ""];
  const computedTree = projection.sections?.find(section => section.title === "Topology tree" && Array.isArray(section.content))?.content as string[] | undefined;
  if (computedTree?.length) {
    lines.push("Topology tree:", ...computedTree.map(line => `  ${line}`));
  } else if (raw?.nodes && Array.isArray(raw.nodes)) {
    lines.push("Flow graph:");
    const outgoing = new Map<string, any[]>();
    for (const edge of raw.edges ?? []) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    for (const node of raw.nodes) {
      const ref = node.invocationId ? `invocation:${node.invocationId}` : node.runId ? `run:${node.runId}` : node.id;
      lines.push(`  ${statusMark(node.status)} ${node.id} ${node.label ?? node.type}${node.status ? ` [${node.status}]` : ""} → ${ref}`);
      for (const edge of outgoing.get(node.id) ?? []) lines.push(`      └─${edge.type ?? "edge"}→ ${edge.to}`);
    }
  } else if (projection.relations.length) {
    lines.push("Relations:", ...projection.relations.map(rel => `  ${statusMark((rel as any).status)} ${rel.label}`));
  } else {
    lines.push("No topology relations recorded.");
  }
  lines.push("", "Legend: ! failed/blocked · ~ active/review · ✓ completed/normal");
  return lines;
}

function topologyItems(projection: PamObjectProjection): SimpleMenuItem<PamObjectRef>[] {
  const relationItems = projection.relations.map(rel => ({ label: `Inspect ${formatPamObjectRef(rel.ref)}`, description: rel.label, value: rel.ref }));
  const raw = projection.raw as any;
  const graphItems = Array.isArray(raw?.nodes) ? raw.nodes.flatMap((node: any) => {
    if (node.invocationId) return [{ label: `Inspect invocation:${node.invocationId}`, description: `${node.label ?? node.type}${node.status ? ` · ${node.status}` : ""}`, value: { type: "invocation", id: node.invocationId } as PamObjectRef }];
    if (node.runId) return [{ label: `Inspect run:${node.runId}`, description: `${node.label ?? node.type}${node.status ? ` · ${node.status}` : ""}`, value: { type: "run", id: node.runId } as PamObjectRef }];
    return [];
  }) : [];
  return [...graphItems, ...relationItems].filter((item, index, all) => all.findIndex(other => formatPamObjectRef(other.value) === formatPamObjectRef(item.value)) === index);
}

export async function openTopologyView(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, ref: PamObjectRef): Promise<PamObjectProjection> {
  const projection = await topologyProjectionService(serviceCtx, ref);
  const lines = topologyTreeLines(projection);
  const items = topologyItems(projection);
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.custom !== "function") {
    notify(ctx, lines.join("\n"), projection.severity === "error" || projection.severity === "critical" ? "error" : "info");
    sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} topology`);
    return projection;
  }
  const selected = await contextObject(ctx).ui.custom((tui: any, theme: any, _kb: any, done: (value: PamObjectRef | null) => void) => {
    const style = { accent: (text: string) => theme?.fg ? theme.fg("accent", text) : text, muted: (text: string) => theme?.fg ? theme.fg("dim", text) : text, selected: (text: string) => theme?.bg && theme?.fg ? theme.bg("selectedBg", theme.fg("accent", text)) : text };
    const menu = items.length ? new SimpleMenu<PamObjectRef>(`PAM Topology · ${formatPamObjectRef(ref)}`, lines, items, done, style) : textBlock(lines);
    return { render: (width: number) => menu.render(width), invalidate: () => menu.invalidate(), handleInput: (data: string) => { menu.handleInput?.(data); if (typeof tui?.requestRender === "function") tui.requestRender(); } };
  }, { overlay: true, overlayOptions: { width: "85%", margin: 1 } });
  if (selected) await openPamObjectInspector(pi, ctx, serviceCtx, selected);
  sendProjectionMessage(pi, projection, `${formatPamObjectRef(ref)} topology`);
  return projection;
}
