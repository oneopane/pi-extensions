import { compileForm } from "./fieldModel";
import { headlessFormRenderer } from "./headlessRenderer";
import { jsonEditorFormRenderer } from "./jsonEditorRenderer";
import { hasUi } from "./renderer";
import type { FormRenderer } from "./renderer";
import type { FormResult, SchemaFormOptions } from "./types";

const defaultRenderers: FormRenderer[] = [jsonEditorFormRenderer, headlessFormRenderer];

function unsupportedRenderer(message: string): FormRenderer {
  return {
    kind: "unsupported",
    supports: () => ({ supported: true }),
    collect: async () => ({ status: "invalid", issues: [{ path: "$", message, source: "form" }] })
  };
}

export async function collectSchemaInput<T = unknown>(ctx: unknown, options: SchemaFormOptions): Promise<FormResult<T>> {
  const form = compileForm(options);
  const renderer = selectRenderer(form, ctx, options);
  return renderer.collect<T>(ctx, form, options);
}

export function selectRenderer(form: ReturnType<typeof compileForm>, ctx: unknown, options: SchemaFormOptions): FormRenderer {
  if (!hasUi(ctx)) return headlessFormRenderer;

  if (options.preferredRenderer === "headless") return headlessFormRenderer;
  if (options.preferredRenderer === "json") return jsonEditorFormRenderer.supports(form, ctx, options).supported
    ? jsonEditorFormRenderer
    : unsupportedRenderer("JSON form renderer requested but ctx.ui.editor is unavailable");
  if (options.preferredRenderer === "tui" || options.preferredRenderer === "rpc") {
    if (options.fallbackJson === false) return unsupportedRenderer(`${options.preferredRenderer.toUpperCase()} form renderer requested but unavailable`);
    return jsonEditorFormRenderer.supports(form, ctx, options).supported ? jsonEditorFormRenderer : headlessFormRenderer;
  }

  if (options.mode === "json") return jsonEditorFormRenderer.supports(form, ctx, options).supported
    ? jsonEditorFormRenderer
    : unsupportedRenderer("JSON form mode requested but ctx.ui.editor is unavailable");
  if (options.mode === "form" && options.fallbackJson === false) return unsupportedRenderer("Generated form renderer unavailable and fallbackJson is false");

  return defaultRenderers.find(renderer => renderer.supports(form, ctx, options).supported) ?? headlessFormRenderer;
}
