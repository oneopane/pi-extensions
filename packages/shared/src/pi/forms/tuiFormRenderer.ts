import { jsonEditorFormRenderer } from "../../forms/jsonEditorRenderer";
import type { FormRenderer } from "../../forms/renderer";
import { contextObject, hasUi } from "../../forms/renderer";

/**
 * Pi adapter seam for a future generated TUI form renderer.
 *
 * The shared forms core intentionally does not import pi-tui components. This
 * renderer advertises support only when `ctx.ui.custom` is available and then
 * currently delegates to the stable JSON editor renderer. Rich field widgets can
 * replace the `collect` implementation here without changing core form APIs.
 */
export const piTuiFormRenderer: FormRenderer = {
  kind: "tui",
  supports: (_form, ctx) => ({
    supported: hasUi(ctx) && typeof contextObject(ctx).ui?.custom === "function",
    reason: "Requires Pi ctx.ui.custom"
  }),
  collect: (ctx, form, options) => jsonEditorFormRenderer.collect(ctx, form, { ...options, mode: options.mode ?? "json" })
};
