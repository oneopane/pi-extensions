import { parseCompiledFormValueAsync } from "./fieldModel";
import { parseJsonInput, schemaFormUsesFallback } from "./schemaForm";
import { formatIssues, formatJson } from "./schemaFormView";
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
    const fallback = options.fallbackJson ?? (options.mode === "json" || options.mode === "form" || schemaFormUsesFallback(options.schema, options.schemaKind) || form.capabilities.jsonFallback);
    const title = fallback ? `${options.title} (JSON)` : options.title;
    const maxAttempts = retryAttempts(options.retryOnInvalid);
    let nextText = formatJson(form.initialValue);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const edited = await ui.editor(title, nextText);
      if (edited === undefined || edited === null) return { status: "cancelled" };
      let value: unknown;
      try {
        value = parseJsonInput(String(edited));
      } catch (error) {
        const invalid: FormResult<T> = { status: "invalid", issues: [{ path: "$", message: error instanceof Error ? error.message : String(error), source: "form" }] };
        if (attempt + 1 >= maxAttempts) return invalid;
        notifyIssues(ui, invalid.issues, options);
        nextText = String(edited);
        continue;
      }
      const result = await parseCompiledFormValueAsync(form, options.schema, value, options.schemaKind);
      if (result.ok) return { status: "submitted", value: result.value as T };
      if (attempt + 1 >= maxAttempts) return { status: "invalid", issues: result.issues };
      notifyIssues(ui, result.issues, options);
      nextText = String(edited);
    }
    return { status: "cancelled" };
  }
};

function retryAttempts(retryOnInvalid: SchemaFormOptions["retryOnInvalid"]): number {
  if (!retryOnInvalid) return 1;
  if (retryOnInvalid === true) return 2;
  return Math.max(1, retryOnInvalid.maxAttempts ?? 2);
}

function notifyIssues(ui: any, issues: unknown[], options: SchemaFormOptions): void {
  const showIssues = options.retryOnInvalid === true || (typeof options.retryOnInvalid === "object" ? options.retryOnInvalid.showIssues !== false : false);
  if (showIssues && typeof ui?.notify === "function") ui.notify(`Invalid form input:\n${formatIssues(issues)}`, "error");
}
