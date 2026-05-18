import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ServiceContext } from "../services/context";
import { basePamUiActions } from "./actionDefinitions";
import { collectSchemaInput } from "./schemaForm";
import { pickPamRef } from "./refPicker";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

export async function openPamActionRunnerModal(_pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext): Promise<unknown> {
  const actions = basePamUiActions();
  let action = actions[0];
  if (hasUi(ctx) && typeof contextObject(ctx).ui?.select === "function") {
    const labels = actions.map(item => `${item.label}${item.description ? ` · ${item.description}` : ""}`);
    const selected = await contextObject(ctx).ui.select("PAM action", labels);
    const index = labels.indexOf(selected);
    if (index >= 0) action = actions[index];
  }
  const ref = action.refTypes ? await pickPamRef(ctx, serviceCtx, { allowedTypes: action.refTypes, title: `${action.label}: select object` }) : undefined;
  const input = action.inputSchema ? await collectSchemaInput(ctx, { title: action.label, schema: action.inputSchema }) : undefined;
  if (action.confirm) {
    const title = typeof action.confirm === "object" ? action.confirm.title : action.label;
    const message = typeof action.confirm === "object" ? action.confirm.message : `Run ${action.label}?`;
    if (!hasUi(ctx) || typeof contextObject(ctx).ui?.confirm !== "function") throw new Error(`${title}: ${message}`);
    if (!await contextObject(ctx).ui.confirm(title, message)) { notify(ctx, "PAM action cancelled", "warning"); return undefined; }
  }
  const result = await action.run({ ctx, serviceCtx, ref, input });
  notify(ctx, typeof (result as any)?.command === "string" ? `Action selected: ${(result as any).command}` : `Action ${action.label} complete`, "info");
  return result;
}
