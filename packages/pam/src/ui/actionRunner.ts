import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectAction, PamObjectProjection } from "../core/objects";
import { executePamObjectAction } from "../services/actions";
import type { ServiceContext } from "../services/context";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function getSessionPath(ctx: unknown): string | undefined {
  const sessionManager = contextObject(ctx).sessionManager;
  const getSessionFile = sessionManager?.getSessionFile;
  return typeof getSessionFile === "function" ? getSessionFile.call(sessionManager) : undefined;
}

export async function runPamObjectAction(
  _pi: ExtensionAPI,
  ctx: unknown,
  serviceCtx: ServiceContext,
  action: PamObjectAction
): Promise<PamObjectProjection | { ok: true; message: string; ref?: PamObjectAction["target"] } | undefined> {
  if (!action.enabled) throw new Error(action.reasonDisabled ?? `Action disabled: ${action.label}`);

  if (action.requiresConfirmation || action.risk === "review" || action.risk === "dangerous") {
    if (!hasUi(ctx) || typeof contextObject(ctx).ui?.confirm !== "function") {
      throw new Error(`Action requires interactive confirmation: ${action.label}`);
    }
    const risk = action.risk ?? "review";
    const confirmed = await contextObject(ctx).ui.confirm(`PAM ${risk} action`, `${action.label}\nTarget: ${action.target.type}:${action.target.id}`);
    if (!confirmed) return undefined;
  }

  return executePamObjectAction(serviceCtx, action, {
    operator: "pi-user",
    sessionPath: getSessionPath(ctx)
  });
}
