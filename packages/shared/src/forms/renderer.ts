import type { CompiledForm, FormResult, SchemaFormOptions } from "./types";

export interface FormSupportResult {
  supported: boolean;
  reason?: string;
}

export interface FormRenderer {
  kind: "json" | "headless" | "tui" | "rpc" | string;
  supports(form: CompiledForm, ctx: unknown, options: SchemaFormOptions): FormSupportResult;
  collect<T = unknown>(ctx: unknown, form: CompiledForm, options: SchemaFormOptions): Promise<FormResult<T>>;
}

export function contextObject(ctx: unknown): Record<string, any> {
  return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {};
}

export function hasUi(ctx: unknown): boolean {
  const c = contextObject(ctx);
  return c.hasUI === true && !!c.ui;
}
