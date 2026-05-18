import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection, PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { attentionProjectionService, searchPamObjects } from "../services/projections";
import { openPamObjectInspector } from "./inspectView";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void {
  const ui = contextObject(ctx).ui;
  if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level);
}

function labelForProjection(projection: PamObjectProjection): string {
  const status = projection.status ? ` · ${projection.status}` : "";
  return `${formatPamObjectRef(projection.ref)} · ${projection.title}${status}`;
}

async function paletteObjects(serviceCtx: ServiceContext): Promise<PamObjectProjection[]> {
  const attention = await attentionProjectionService(serviceCtx, { limit: 10 });
  if (attention.length) return attention;
  return searchPamObjects(serviceCtx, "", { limit: 20 });
}

export async function openPamPalette(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext): Promise<PamObjectRef | undefined> {
  const projections = await paletteObjects(serviceCtx);
  if (!projections.length) {
    notify(ctx, "PAM has no inspectable objects yet. Try /pam status or create a run.", "info");
    return undefined;
  }

  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.select !== "function") {
    notify(ctx, [`PAM objects (${projections.length})`, ...projections.slice(0, 10).map(labelForProjection)].join("\n"), "info");
    return projections[0]?.ref;
  }

  const labels = projections.map(labelForProjection);
  const selected = await contextObject(ctx).ui.select("PAM attention and objects", labels);
  if (!selected) return undefined;
  const projection = projections[labels.indexOf(selected)];
  if (!projection) return undefined;
  await openPamObjectInspector(pi, ctx, serviceCtx, projection.ref);
  return projection.ref;
}
