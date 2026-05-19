import type { CompiledForm, FormResult, SchemaFormOptions } from "./types";
import type { FormRenderer } from "./renderer";
import { parseCompiledFormValueAsync } from "./fieldModel";

export const headlessFormRenderer: FormRenderer = {
  kind: "headless",
  supports: () => ({ supported: true }),
  async collect<T = unknown>(_ctx: unknown, form: CompiledForm, options: SchemaFormOptions): Promise<FormResult<T>> {
    if (options.noUiBehavior === "cancel" || options.returnSkeletonWithoutUi === false) return { status: "cancelled" };
    if (options.noUiBehavior === "error") return { status: "invalid", issues: [{ path: "$", message: "No UI available for form collection", source: "form" }] };
    const value = options.noUiBehavior === "submit-initial" && options.initial !== undefined ? options.initial : form.initialValue;
    const parsed = await parseCompiledFormValueAsync(form, options.schema, value, options.schemaKind);
    if (!parsed.ok) return { status: "invalid", issues: parsed.issues };
    return { status: "submitted", value: parsed.value as T };
  }
};
