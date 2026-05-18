import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectAction, PamObjectProjection, PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import { inspectPamObject } from "../services/projections";
import type { ServiceContext } from "../services/context";
import { SimpleMenu, type SimpleMenuItem } from "./components";
import { runPamObjectAction } from "./actionRunner";
import { projectionLines, projectionSummaryContent } from "./renderers";
import { openPolicyTraceView } from "./policyTraceView";

interface InspectChoiceRelation { kind: "relation"; ref: PamObjectRef }
interface InspectChoiceAction { kind: "action"; action: PamObjectAction }
type InspectChoice = InspectChoiceRelation | InspectChoiceAction;

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void {
  const ui = contextObject(ctx).ui;
  if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level);
}

export function sendProjectionMessage(pi: ExtensionAPI, projection: PamObjectProjection, content = projectionSummaryContent(projection)): void {
  const sendMessage = (pi as any).sendMessage;
  if (typeof sendMessage === "function") sendMessage.call(pi, { customType: "pam-object-projection", content, display: true, details: { projection } });
}

function actionShortcut(action: PamObjectAction): string | undefined {
  if (action.kind === "open-timeline") return "t";
  if (action.kind === "open-lineage") return "l";
  if (action.kind === "open-topology") return "g";
  return undefined;
}

function inspectorItems(projection: PamObjectProjection): SimpleMenuItem<InspectChoice>[] {
  return [
    ...projection.relations.map(rel => ({
      label: `Inspect ${formatPamObjectRef(rel.ref)}`,
      description: rel.label,
      group: "Relations",
      groupShortcut: "r",
      value: { kind: "relation" as const, ref: rel.ref }
    })),
    ...projection.actions.map(action => ({
      label: action.enabled ? action.label : `${action.label} (disabled)`,
      description: action.enabled ? `${action.kind}${action.risk && action.risk !== "safe" ? ` · ${action.risk}` : ""}` : action.reasonDisabled,
      group: "Actions",
      groupShortcut: "a",
      shortcut: actionShortcut(action),
      value: { kind: "action" as const, action }
    }))
  ];
}

async function showProjectionModal(ctx: unknown, projection: PamObjectProjection): Promise<InspectChoice | null> {
  const ui = contextObject(ctx).ui;
  if (!hasUi(ctx) || typeof ui?.custom !== "function") return null;
  return ui.custom((tui: any, theme: any, _kb: any, done: (value: InspectChoice | null) => void) => {
    const style = {
      accent: (text: string) => theme?.fg ? theme.fg("accent", text) : text,
      muted: (text: string) => theme?.fg ? theme.fg("dim", text) : text,
      selected: (text: string) => theme?.bg && theme?.fg ? theme.bg("selectedBg", theme.fg("accent", text)) : text
    };
    const menu = new SimpleMenu<InspectChoice>(`PAM Inspect · ${formatPamObjectRef(projection.ref)}`, projectionLines(projection), inspectorItems(projection), done, style);
    return {
      render: (width: number) => menu.render(width),
      invalidate: () => menu.invalidate(),
      handleInput: (data: string) => { menu.handleInput?.(data); if (typeof tui?.requestRender === "function") tui.requestRender(); }
    };
  }, { overlay: true, overlayOptions: { width: "85%", margin: 1 } });
}

export async function openPamObjectInspector(
  pi: ExtensionAPI,
  ctx: unknown,
  serviceCtx: ServiceContext,
  initialRef: PamObjectRef,
  options: { interactive?: boolean; emitMessage?: boolean } = {}
): Promise<PamObjectProjection> {
  let projection = await inspectPamObject(serviceCtx, initialRef);
  const interactive = options.interactive !== false && hasUi(ctx);

  for (let depth = 0; depth < 8; depth += 1) {
    if (!interactive) break;
    const choice = await showProjectionModal(ctx, projection);
    if (!choice) break;
    if (choice.kind === "relation") {
      projection = await inspectPamObject(serviceCtx, choice.ref);
      continue;
    }
    if (!choice.action.enabled) {
      notify(ctx, choice.action.reasonDisabled ?? "Action is disabled", "warning");
      continue;
    }
    if (choice.action.kind === "explain-policy") {
      await openPolicyTraceView(pi, ctx, serviceCtx, choice.action.target);
      continue;
    }
    if (choice.action.kind === "open-timeline") {
      await (await import("./timelineView")).openTimelineView(pi, ctx, serviceCtx, choice.action.target);
      continue;
    }
    if (choice.action.kind === "open-lineage") {
      await (await import("./lineageView")).openLineageView(pi, ctx, serviceCtx, choice.action.target);
      continue;
    }
    if (choice.action.kind === "open-topology") {
      await (await import("./topologyView")).openTopologyView(pi, ctx, serviceCtx, choice.action.target);
      continue;
    }
    const result = await runPamObjectAction(pi, ctx, serviceCtx, choice.action);
    if (!result) continue;
    if ("ref" in result && "title" in result) projection = result;
    else notify(ctx, result.message, "success");
  }

  if (options.emitMessage !== false) sendProjectionMessage(pi, projection);
  if (!interactive) notify(ctx, projectionSummaryContent(projection), projection.severity === "error" || projection.severity === "critical" ? "error" : "info");
  return projection;
}
