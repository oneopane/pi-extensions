import type { FormIssue, FormValidationResult, SchemaKind } from "./types";
import { parseZodSchemaValueAsync, shouldUseZodSchema, validateZodSchemaValue, zodKindIssue } from "./zodCompat";

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }

export function validateSchemaValue(schema: unknown, value: unknown, schemaKind: SchemaKind = "auto"): FormValidationResult {
  if (schemaKind === "zod" && !shouldUseZodSchema(schema, schemaKind)) return { ok: false, issues: zodKindIssue() };
  if (shouldUseZodSchema(schema, schemaKind)) return validateZodSchemaValue(schema, value);
  const issues: FormIssue[] = [];
  validate(schema, value, "$", issues);
  return { ok: issues.length === 0, issues };
}

export function parseSchemaValue(schema: unknown, value: unknown, schemaKind: SchemaKind = "auto"): { ok: true; value: unknown } | { ok: false; issues: FormIssue[] } {
  if (schemaKind === "zod" && !shouldUseZodSchema(schema, schemaKind)) return { ok: false, issues: zodKindIssue() };
  if (shouldUseZodSchema(schema, schemaKind)) {
    const validation = validateZodSchemaValue(schema, value);
    if (!validation.ok) return { ok: false, issues: validation.issues };
    const result = schema.safeParse(value);
    return result.success ? { ok: true, value: result.data } : { ok: false, issues: validation.issues };
  }
  const validation = validateSchemaValue(schema, value, schemaKind);
  return validation.ok ? { ok: true, value } : { ok: false, issues: validation.issues };
}

export async function parseSchemaValueAsync(schema: unknown, value: unknown, schemaKind: SchemaKind = "auto"): Promise<{ ok: true; value: unknown } | { ok: false; issues: FormIssue[] }> {
  if (schemaKind === "zod" && !shouldUseZodSchema(schema, schemaKind)) return { ok: false, issues: zodKindIssue() };
  if (shouldUseZodSchema(schema, schemaKind)) return parseZodSchemaValueAsync(schema, value);
  const validation = validateSchemaValue(schema, value, schemaKind);
  return validation.ok ? { ok: true, value } : { ok: false, issues: validation.issues };
}

function validate(schema: unknown, value: unknown, path: string, issues: FormIssue[]): void {
  if (!isRecord(schema)) return;
  if ("const" in schema && value !== schema.const) issues.push({ path, message: `Expected const ${JSON.stringify(schema.const)}`, source: "json-schema-compat" });
  if (Array.isArray(schema.enum) && !schema.enum.some(item => item === value)) issues.push({ path, message: `Expected one of ${schema.enum.map(item => JSON.stringify(item)).join(", ")}`, source: "json-schema-compat" });

  if (Array.isArray(schema.anyOf)) {
    if (!schema.anyOf.some(child => validateNoIssues(child, value))) issues.push({ path, message: "Value does not match anyOf schemas", source: "json-schema-compat" });
    return;
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter(child => validateNoIssues(child, value)).length;
    if (matches !== 1) issues.push({ path, message: `Value matches ${matches} oneOf schemas; expected exactly 1`, source: "json-schema-compat" });
    return;
  }
  if (Array.isArray(schema.allOf)) {
    for (const child of schema.allOf) validate(child, value, path, issues);
    return;
  }

  const type = Array.isArray(schema.type) ? schema.type : typeof schema.type === "string" ? [schema.type] : undefined;
  if (type && !type.some(t => matchesType(t, value))) {
    issues.push({ path, message: `Expected type ${type.join("|")}`, source: "json-schema-compat" });
    return;
  }

  const effectiveType = type?.find(t => t !== "null") ?? (isRecord(schema.properties) ? "object" : undefined);
  if (effectiveType === "object" || isRecord(schema.properties)) validateObject(schema, value, path, issues);
  if (effectiveType === "array") validateArray(schema, value, path, issues);
}

function validateObject(schema: Record<string, unknown>, value: unknown, path: string, issues: FormIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: "Expected object", source: "json-schema-compat" });
    return;
  }
  const properties = isRecord(schema.properties) ? schema.properties : {};
  for (const key of Array.isArray(schema.required) ? schema.required : []) {
    if (typeof key === "string" && !(key in value)) issues.push({ path: `${path}.${key}`, message: "Required property missing", source: "json-schema-compat" });
  }
  for (const [key, child] of Object.entries(properties)) {
    if (key in value) validate(child, value[key], `${path}.${key}`, issues);
  }
}

function validateArray(schema: Record<string, unknown>, value: unknown, path: string, issues: FormIssue[]): void {
  if (!Array.isArray(value)) {
    issues.push({ path, message: "Expected array", source: "json-schema-compat" });
    return;
  }
  if (schema.minItems !== undefined && value.length < Number(schema.minItems)) issues.push({ path, message: `Expected at least ${schema.minItems} item(s)`, source: "json-schema-compat" });
  if (schema.maxItems !== undefined && value.length > Number(schema.maxItems)) issues.push({ path, message: `Expected at most ${schema.maxItems} item(s)`, source: "json-schema-compat" });
  if (schema.items !== undefined) value.forEach((item, index) => validate(schema.items, item, `${path}[${index}]`, issues));
}

function validateNoIssues(schema: unknown, value: unknown): boolean {
  const result = validateSchemaValue(schema, value);
  return result.ok;
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return Number.isInteger(value);
    case "string": return typeof value === "string";
    case "array": return Array.isArray(value);
    case "object": return isRecord(value);
    default: return true;
  }
}
