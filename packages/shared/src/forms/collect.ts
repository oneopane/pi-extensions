import { compileForm } from "./fieldModel";
import { headlessFormRenderer } from "./headlessRenderer";
import { jsonEditorFormRenderer } from "./jsonEditorRenderer";
import { hasUi } from "./renderer";
import type { FormRenderer } from "./renderer";
import type { FormResult, SchemaFormOptions } from "./types";

const defaultRenderers: FormRenderer[] = [jsonEditorFormRenderer, headlessFormRenderer];

export async function collectSchemaInput<T = unknown>(ctx: unknown, options: SchemaFormOptions): Promise<FormResult<T>> {
  const form = compileForm(options);
  const renderer = selectRenderer(form, ctx, options);
  return renderer.collect<T>(ctx, form, options);
}

export function selectRenderer(form: ReturnType<typeof compileForm>, ctx: unknown, options: SchemaFormOptions): FormRenderer {
  if (!hasUi(ctx)) return headlessFormRenderer;
  if (options.preferredRenderer === "json") return jsonEditorFormRenderer;
  if (options.preferredRenderer === "headless") return headlessFormRenderer;
  return defaultRenderers.find(renderer => renderer.supports(form, ctx, options).supported) ?? headlessFormRenderer;
}
