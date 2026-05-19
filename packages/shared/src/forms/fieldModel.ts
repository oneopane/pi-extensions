import { jsonSkeletonFromSchema } from "./schemaForm";
import type { CompiledForm, FormField, FormValidator, SchemaFormOptions } from "./types";
import { parseSchemaValue, validateSchemaValue } from "./validation";
import { isZodLikeSchema } from "./zodCompat";

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function childPath(parent: string, key: string): string { return parent === "$" ? `$.${key}` : `${parent}.${key}`; }
function labelFromKey(key: string | undefined, fallback: string): string { return key ? key.replace(/[-_]/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : fallback; }

export function compileForm(options: SchemaFormOptions): CompiledForm {
  const initialValue = options.initial !== undefined ? options.initial : options.validator?.defaultValue?.() ?? jsonSkeletonFromSchema(options.schema);
  const validator: FormValidator = options.validator ?? {
    validate: value => validateSchemaValue(options.schema, value),
    defaultValue: () => jsonSkeletonFromSchema(options.schema)
  };
  const root = fieldFromSchema(options.schema, "$", undefined, options.title, true);
  const unsupportedReasons = collectUnsupportedReasons(root);
  return {
    title: options.title,
    root,
    initialValue,
    validator,
    capabilities: {
      jsonFallback: unsupportedReasons.length > 0,
      generatedFields: unsupportedReasons.length === 0,
      unsupportedReasons: unsupportedReasons.length ? unsupportedReasons : undefined
    }
  };
}

export function parseCompiledFormValue(form: CompiledForm, schema: unknown, value: unknown): { ok: true; value: unknown } | { ok: false; issues: ReturnType<FormValidator["validate"]>["issues"] } {
  // Preserve Zod transforms/coercions when the compiled form came from a Zod schema.
  if (isZodLikeSchema(schema)) return parseSchemaValue(schema, value);
  const validation = form.validator.validate(value);
  return validation.ok ? { ok: true, value } : { ok: false, issues: validation.issues };
}

export function fieldFromSchema(schema: unknown, path = "$", key?: string, label = labelFromKey(key, "Value"), required = true): FormField {
  return isZodLikeSchema(schema)
    ? fieldFromZod(schema, path, key, label, required)
    : fieldFromJsonCompat(schema, path, key, label, required);
}

function fieldFromZod(schema: unknown, path: string, key: string | undefined, label: string, required: boolean): FormField {
  const record = schema as Record<string, any>;
  const def = record.def ?? record._def ?? {};
  const type = def.type ?? record.type;
  const description = typeof record.description === "string" ? record.description : undefined;

  if (type === "default" || type === "catch") {
    const inner = fieldFromZod(def.innerType, path, key, label, required);
    return "defaultValue" in inner ? { ...inner, defaultValue: jsonSkeletonFromSchema(schema) } : inner;
  }
  if (type === "optional") return fieldFromZod(def.innerType, path, key, label, false);
  if (type === "nullable") return fieldFromZod(def.innerType, path, key, label, required);
  if (type === "object") {
    const shape = typeof def.shape === "function" ? def.shape() : def.shape;
    const fields = isRecord(shape) ? Object.entries(shape).map(([childKey, child]) => fieldFromZod(child, childPath(path, childKey), childKey, labelFromKey(childKey, childKey), true)) : [];
    return { kind: "object", path, key, label, description, required, fields };
  }
  if (type === "array") return { kind: "array", path, key, label, description, required, item: def.element ? fieldFromZod(def.element, `${path}[0]`, undefined, "Item", true) : undefined };
  if (type === "string" || type === "number" || type === "boolean") return { kind: type, path, key, label, description, required, defaultValue: jsonSkeletonFromSchema(schema) };
  if (type === "int" || type === "integer") return { kind: "integer", path, key, label, description, required, defaultValue: 0 };
  if (type === "enum") return { kind: "enum", path, key, label, description, required, options: Object.values(def.entries ?? {}).map(value => ({ label: String(value), value })) };
  if (type === "literal") {
    const value = Array.isArray(def.values) ? def.values[0] : def.value;
    return { kind: "literal", path, key, label, description, required, value };
  }
  return { kind: "json", path, key, label, description, required, reason: `Unsupported Zod schema type: ${String(type ?? "unknown")}`, schema };
}

function fieldFromJsonCompat(schema: unknown, path: string, key: string | undefined, label: string, required: boolean): FormField {
  if (!isRecord(schema)) return { kind: "json", path, key, label, required, reason: "Schema is not an object", schema };
  const description = typeof schema.description === "string" ? schema.description : undefined;
  if (Array.isArray(schema.enum)) return { kind: "enum", path, key, label, description, required, options: schema.enum.map(value => ({ label: String(value), value })) };
  if ("const" in schema) return { kind: "literal", path, key, label, description, required, value: schema.const };
  const type = Array.isArray(schema.type) ? schema.type.find(item => item !== "null") : schema.type;
  if (type === "object" || isRecord(schema.properties)) {
    const requiredKeys = new Set(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : Object.keys(isRecord(schema.properties) ? schema.properties : {}));
    const fields = Object.entries(isRecord(schema.properties) ? schema.properties : {}).map(([childKey, child]) => fieldFromJsonCompat(child, childPath(path, childKey), childKey, labelFromKey(childKey, childKey), requiredKeys.has(childKey)));
    return { kind: "object", path, key, label, description, required, fields };
  }
  if (type === "array") return { kind: "array", path, key, label, description, required, item: schema.items ? fieldFromJsonCompat(schema.items, `${path}[0]`, undefined, "Item", true) : undefined };
  if (type === "string" || type === "number" || type === "integer" || type === "boolean") return { kind: type, path, key, label, description, required, defaultValue: jsonSkeletonFromSchema(schema) };
  return { kind: "json", path, key, label, description, required, reason: `Unsupported JSON compatibility schema type: ${String(type ?? "unknown")}`, schema };
}

function collectUnsupportedReasons(field: FormField): string[] {
  const own = field.kind === "json" ? [field.reason] : [];
  if (field.kind === "object") return [...own, ...field.fields.flatMap(collectUnsupportedReasons)];
  if (field.kind === "array" && field.item) return [...own, ...collectUnsupportedReasons(field.item)];
  return own;
}
