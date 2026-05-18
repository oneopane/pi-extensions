import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectProjection } from "../core/objects";
import { manifestReplayEligibilityService, replayManifestService } from "../services/manifests";
import type { ServiceContext } from "../services/context";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void {
  const ui = contextObject(ctx).ui;
  if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level);
}

export async function openManifestView(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, manifestId: string): Promise<PamObjectProjection> {
  return openPamObjectInspector(pi, ctx, serviceCtx, { type: "manifest", id: manifestId });
}

export async function replayManifestFromUi(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, manifestId: string): Promise<PamObjectProjection | undefined> {
  const eligibility = await manifestReplayEligibilityService(serviceCtx, manifestId);
  if (!eligibility.replayable) {
    notify(ctx, eligibility.reason ?? `Manifest ${manifestId} is not replayable`, "warning");
    return openManifestView(pi, ctx, serviceCtx, manifestId);
  }
  if (hasUi(ctx) && typeof contextObject(ctx).ui?.confirm === "function") {
    const confirmed = await contextObject(ctx).ui.confirm("Replay PAM manifest", `Replay manifest ${manifestId}? This creates a new invocation from the recorded replay input snapshot.`);
    if (!confirmed) return undefined;
  }
  const result = await replayManifestService(serviceCtx, manifestId);
  notify(ctx, `Replayed manifest ${manifestId}: run ${result.runId}`, result.status === "succeeded" ? "success" : result.status === "failed" ? "error" : "info");
  const projection = await openPamObjectInspector(pi, ctx, serviceCtx, { type: "run", id: result.runId }, { interactive: false });
  sendProjectionMessage(pi, projection, `Replay created run ${result.runId}`);
  return projection;
}
