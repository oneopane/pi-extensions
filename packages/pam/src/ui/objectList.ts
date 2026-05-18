import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection, PamObjectRef, PamObjectType } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { listPamObjects, searchPamObjects } from "../services/projections";
import { openPamObjectInspector } from "./inspectView";
import { projectionSummaryContent } from "./renderers";

const OBJECT_TYPES: PamObjectType[] = ["run", "task", "invocation", "manifest", "agent", "revision", "policy", "program", "artifact", "flowGraph", "attentionItem", "programRun", "nodeRun", "checkpoint", "budgetLedger", "contextHandle", "observation", "agentSessionBinding", "loopRun", "recursiveWorkspace"];

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void {
  const ui = contextObject(ctx).ui;
  if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level);
}

export function isPamObjectType(value: string | undefined): value is PamObjectType {
  return Boolean(value && (OBJECT_TYPES as string[]).includes(value));
}

function labelForProjection(projection: PamObjectProjection): string {
  const status = projection.status ? ` · ${projection.status}` : "";
  return `${formatPamObjectRef(projection.ref)} · ${projection.title}${status}`;
}

function listLines(title: string, projections: PamObjectProjection[]): string[] {
  return [title, ...projections.slice(0, 25).map(projectionSummaryContent)];
}

export async function openPamObjectList(
  pi: ExtensionAPI,
  ctx: unknown,
  serviceCtx: ServiceContext,
  options: { mode: "search"; query: string; limit?: number } | { mode: "browse"; type: PamObjectType; query?: string; limit?: number }
): Promise<PamObjectRef | undefined> {
  const limit = options.limit ?? 30;
  const projections = options.mode === "search"
    ? await searchPamObjects(serviceCtx, options.query, { limit })
    : await listPamObjects(serviceCtx, options.type, { query: options.query, limit });

  const title = options.mode === "search"
    ? `PAM Search${options.query ? ` · ${options.query}` : ""}`
    : `PAM Browse · ${options.type}${options.query ? ` · ${options.query}` : ""}`;

  if (!projections.length) {
    if (hasUi(ctx) && typeof contextObject(ctx).ui?.select === "function") {
      await contextObject(ctx).ui.select(title, [`No matching PAM objects for ${options.mode === "search" ? options.query || "<empty>" : options.type}`]);
    } else {
      notify(ctx, `${title}: no matching PAM objects`, "info");
    }
    return undefined;
  }

  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.select !== "function") {
    notify(ctx, listLines(title, projections).join("\n"), "info");
    return projections[0]?.ref;
  }

  const labels = projections.map(labelForProjection);
  const selected = await contextObject(ctx).ui.select(title, labels);
  if (!selected) return undefined;
  const projection = projections[labels.indexOf(selected)];
  if (!projection) return undefined;
  await openPamObjectInspector(pi, ctx, serviceCtx, projection.ref);
  return projection.ref;
}
