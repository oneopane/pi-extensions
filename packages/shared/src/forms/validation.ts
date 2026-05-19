import type { FormValidationResult } from "./types";
import { invalidZodSchemaIssue, isZodLikeSchema, parseZodSchemaValueAsync, validateZodSchemaValue } from "./zodCompat";

export function validateSchemaValue(schema: unknown, value: unknown): FormValidationResult {
  if (!isZodLikeSchema(schema)) return { ok: false, issues: invalidZodSchemaIssue() };
  return validateZodSchemaValue(schema, value);
}

export function parseSchemaValue(schema: unknown, value: unknown): { ok: true; value: unknown } | { ok: false; issues: FormValidationResult["issues"] } {
  if (!isZodLikeSchema(schema)) return { ok: false, issues: invalidZodSchemaIssue() };
  const validation = validateZodSchemaValue(schema, value);
  if (!validation.ok) return { ok: false, issues: validation.issues };
  const result = schema.safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false, issues: validation.issues };
}

export async function parseSchemaValueAsync(schema: unknown, value: unknown): Promise<{ ok: true; value: unknown } | { ok: false; issues: FormValidationResult["issues"] }> {
  if (!isZodLikeSchema(schema)) return { ok: false, issues: invalidZodSchemaIssue() };
  return parseZodSchemaValueAsync(schema, value);
}
