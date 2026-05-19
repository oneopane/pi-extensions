import type { FormIssue, FormValidationResult } from "./types";

export interface ZodLikeSchema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false; error: { issues?: unknown[] } };
  safeParseAsync?(value: unknown): Promise<{ success: true; data: unknown } | { success: false; error: { issues?: unknown[] } }>;
  _def?: unknown;
  def?: unknown;
}

export function isZodLikeSchema(schema: unknown): schema is ZodLikeSchema {
  if (!schema || typeof schema !== "object") return false;
  return typeof (schema as { safeParse?: unknown }).safeParse === "function" && ("_def" in schema || "def" in schema || "type" in schema);
}

export function shouldUseZodSchema(schema: unknown, schemaKind: "auto" | "zod" | "json-schema-compat" = "auto"): schema is ZodLikeSchema {
  if (schemaKind === "json-schema-compat") return false;
  if (schemaKind === "zod") return isZodLikeSchema(schema);
  return isZodLikeSchema(schema);
}

export function zodKindIssue(): FormIssue[] {
  return [{ path: "$", message: "schemaKind is 'zod' but schema is not a Zod-like schema", code: "invalid_schema_kind", source: "form" }];
}

export function validateZodSchemaValue(schema: ZodLikeSchema, value: unknown): FormValidationResult {
  try {
    const result = schema.safeParse(value);
    if (result.success) return { ok: true, issues: [] };
    return { ok: false, issues: normalizeZodIssues(result.error?.issues) };
  } catch (error) {
    return { ok: false, issues: [{ path: "$", message: asyncZodMessage(error), code: "async_schema", source: "zod" }] };
  }
}

export async function parseZodSchemaValueAsync(schema: ZodLikeSchema, value: unknown): Promise<{ ok: true; value: unknown } | { ok: false; issues: FormIssue[] }> {
  try {
    const result = typeof schema.safeParseAsync === "function" ? await schema.safeParseAsync(value) : schema.safeParse(value);
    return result.success ? { ok: true, value: result.data } : { ok: false, issues: normalizeZodIssues(result.error?.issues) };
  } catch (error) {
    return { ok: false, issues: [{ path: "$", message: error instanceof Error ? error.message : String(error), code: "zod_parse_error", source: "zod" }] };
  }
}

function asyncZodMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message || "Zod schema requires asynchronous validation; use async collection";
}

function normalizeZodIssues(rawIssues: unknown): FormIssue[] {
  if (!Array.isArray(rawIssues)) return [{ path: "$", message: "Invalid value", source: "zod" }];
  return rawIssues.map((issue): FormIssue => {
    const record = issue && typeof issue === "object" ? issue as Record<string, unknown> : {};
    return {
      path: zodPathToFormPath(Array.isArray(record.path) ? record.path : []),
      message: typeof record.message === "string" ? record.message : "Invalid value",
      code: typeof record.code === "string" ? record.code : undefined,
      source: "zod"
    };
  });
}

function zodPathToFormPath(path: unknown[]): string {
  let output = "$";
  for (const part of path) output += typeof part === "number" ? `[${part}]` : `.${String(part)}`;
  return output;
}

export function zodSkeletonFromSchema(schema: unknown): unknown {
  if (!isZodLikeSchema(schema)) return {};
  try {
    const parsedUndefined = schema.safeParse(undefined);
    if (parsedUndefined.success) return parsedUndefined.data;
  } catch {
    // Async-only Zod schemas cannot be synchronously parsed for defaults; fall back to introspection.
  }
  return skeletonFromDef(schema);
}

function skeletonFromDef(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return {};
  const record = schema as Record<string, any>;
  const def = (record.def ?? record._def) as Record<string, any> | undefined;
  const type = def?.type ?? record.type;

  if (type === "default") {
    const defaultValue = def?.defaultValue;
    return typeof defaultValue === "function" ? defaultValue() : defaultValue;
  }
  if (type === "catch") {
    const catchValue = def?.catchValue;
    return typeof catchValue === "function" ? catchValue() : catchValue;
  }
  if (type === "optional") return undefined;
  if (type === "nullable") return null;
  if (type === "object") {
    const shape = typeof def?.shape === "function" ? def.shape() : def?.shape;
    const result: Record<string, unknown> = {};
    if (shape && typeof shape === "object") {
      for (const [key, child] of Object.entries(shape)) {
        const value = skeletonFromDef(child);
        if (value !== undefined) result[key] = value;
      }
    }
    return result;
  }
  if (type === "array") return [];
  if (type === "string") return "";
  if (type === "number" || type === "int" || type === "integer") return 0;
  if (type === "boolean") return false;
  if (type === "enum") return Object.values(def?.entries ?? {})[0] ?? "";
  if (type === "literal") return Array.isArray(def?.values) ? def.values[0] : def?.value;
  if (def?.innerType) return skeletonFromDef(def.innerType);
  return {};
}

export function zodSchemaUsesJsonFallback(schema: unknown): boolean {
  if (!isZodLikeSchema(schema)) return false;
  return zodDefUsesFallback(schema);
}

function zodDefUsesFallback(schema: unknown): boolean {
  if (!schema || typeof schema !== "object") return true;
  const record = schema as Record<string, any>;
  const def = (record.def ?? record._def) as Record<string, any> | undefined;
  const type = def?.type ?? record.type;
  if (type === "default" || type === "catch" || type === "optional" || type === "nullable") return zodDefUsesFallback(def?.innerType);
  if (type === "object") {
    const shape = typeof def?.shape === "function" ? def.shape() : def?.shape;
    return !shape || typeof shape !== "object" ? true : Object.values(shape).some(zodDefUsesFallback);
  }
  if (type === "array") return def?.element ? zodDefUsesFallback(def.element) : false;
  return !(type === "string" || type === "number" || type === "boolean" || type === "int" || type === "integer" || type === "enum" || type === "literal");
}
