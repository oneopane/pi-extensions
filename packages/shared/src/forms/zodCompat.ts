import type { FormIssue, FormValidationResult } from "./types";

export interface ZodLikeSchema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false; error: { issues?: unknown[] } };
  _def?: unknown;
  def?: unknown;
}

export function isZodLikeSchema(schema: unknown): schema is ZodLikeSchema {
  if (!schema || typeof schema !== "object") return false;
  return typeof (schema as { safeParse?: unknown }).safeParse === "function" && ("_def" in schema || "def" in schema || "type" in schema);
}

export function validateZodSchemaValue(schema: ZodLikeSchema, value: unknown): FormValidationResult {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, issues: [] };
  return { ok: false, issues: normalizeZodIssues(result.error?.issues) };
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
  const parsedUndefined = schema.safeParse(undefined);
  if (parsedUndefined.success) return parsedUndefined.data;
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
