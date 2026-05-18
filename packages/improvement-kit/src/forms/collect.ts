import { jsonSkeletonFromSchema, parseJsonInput, schemaFormUsesFallback } from "./schemaForm";
import { validateSchemaValue } from "./validation";
import type { FormResult, SchemaFormOptions } from "./types";
import { formModeWarning } from "./widgets";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }

export async function collectSchemaInput<T = unknown>(ctx: unknown, options: SchemaFormOptions): Promise<FormResult<T>> {
  const initial = options.initial !== undefined ? options.initial : jsonSkeletonFromSchema(options.schema);

  const editor = contextObject(ctx).ui?.editor;
  if (!hasUi(ctx) || typeof editor !== "function") {
    if (options.returnSkeletonWithoutUi === false) return { status: "cancelled" };
    return validateAndReturn<T>(options.schema, initial);
  }

  const warning = formModeWarning(options);
  const notify = contextObject(ctx).ui?.notify;
  if (warning && hasUi(ctx) && typeof notify === "function") notify.call(contextObject(ctx).ui, warning, "warning");
  const fallback = options.fallbackJson ?? (options.mode === "json" || options.mode === "form" || schemaFormUsesFallback(options.schema));
  const title = fallback ? `${options.title} (JSON)` : options.title;
  const edited = await editor.call(contextObject(ctx).ui, title, `${JSON.stringify(initial, null, 2)}\n`);
  if (edited === undefined || edited === null) return { status: "cancelled" };
  let value: unknown;
  try {
    value = parseJsonInput(String(edited));
  } catch (error) {
    return { status: "invalid", issues: [{ path: "$", message: error instanceof Error ? error.message : String(error) }] };
  }
  return validateAndReturn<T>(options.schema, value);
}

function validateAndReturn<T>(schema: unknown, value: unknown): FormResult<T> {
  const validation = validateSchemaValue(schema, value);
  if (!validation.ok) return { status: "invalid", issues: validation.issues };
  return { status: "submitted", value: value as T };
}
