import { parseCompiledFormValue } from "./fieldModel";
import { parseJsonInput, schemaFormUsesFallback } from "./schemaForm";
import { formatJson } from "./schemaFormView";
import type { CompiledForm, FormResult, SchemaFormOptions } from "./types";
import { formModeWarning } from "./widgets";
import { contextObject, hasUi, type FormRenderer } from "./renderer";

export const jsonEditorFormRenderer: FormRenderer = {
  kind: "json",
  supports: (_form, ctx) => ({ supported: hasUi(ctx) && typeof contextObject(ctx).ui?.editor === "function", reason: "Requires ctx.ui.editor" }),
  async collect<T = unknown>(ctx: unknown, form: CompiledForm, options: SchemaFormOptions): Promise<FormResult<T>> {
    const ui = contextObject(ctx).ui;
    const warning = formModeWarning(options);
    if (warning && typeof ui?.notify === "function") ui.notify(warning, "warning");
    const fallback = options.fallbackJson ?? (options.mode === "json" || options.mode === "form" || schemaFormUsesFallback(options.schema) || form.capabilities.jsonFallback);
    const title = fallback ? `${options.title} (JSON)` : options.title;
    const maxAttempts = retryAttempts(options.retryOnInvalid);
    let nextInitial = form.initialValue;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const edited = await ui.editor(title, formatJson(nextInitial));
      if (edited === undefined || edited === null) return { status: "cancelled" };
      let value: unknown;
      try {
        value = parseJsonInput(String(edited));
      } catch (error) {
        const invalid: FormResult<T> = { status: "invalid", issues: [{ path: "$", message: error instanceof Error ? error.message : String(error), source: "form" }] };
        if (attempt + 1 >= maxAttempts) return invalid;
        nextInitial = String(edited);
        continue;
      }
      const result = parseCompiledFormValue(form, options.schema, value);
      if (result.ok) return { status: "submitted", value: result.value as T };
      if (attempt + 1 >= maxAttempts) return { status: "invalid", issues: result.issues };
      nextInitial = value;
    }
    return { status: "cancelled" };
  }
};

function retryAttempts(retryOnInvalid: SchemaFormOptions["retryOnInvalid"]): number {
  if (!retryOnInvalid) return 1;
  if (retryOnInvalid === true) return 2;
  return Math.max(1, retryOnInvalid.maxAttempts ?? 2);
}
