import { jsonSkeletonFromSchema } from "./schemaForm";
import type { CompiledForm, FormField, FormUiSchema, FormValidator, SchemaFormOptions } from "./types";
import { parseSchemaValue, parseSchemaValueAsync, validateSchemaValue } from "./validation";
import { shouldUseZodSchema } from "./zodCompat";

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function childPath(parent: string, key: string): string { return parent === "$" ? `$.${key}` : `${parent}.${key}`; }
function labelFromKey(key: string | undefined, fallback: string): string { return key ? key.replace(/[-_]/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : fallback; }
function fieldUi(uiSchema: FormUiSchema | undefined, path: string, key?: string): Record<string, any> | undefined {
  const fields = uiSchema?.fields;
  if (!fields || typeof fields !== "object") return undefined;
  const value = (fields as Record<string, unknown>)[path] ?? (key ? (fields as Record<string, unknown>)[key] : undefined);
  return value && typeof value === "object" ? value as Record<string, any> : undefined;
}
function applyUi<T extends FormField>(field: T, uiSchema: FormUiSchema | undefined): T {
  const ui = fieldUi(uiSchema, field.path, field.key);
  if (!ui) return field;
  return { ...field, label: typeof ui.label === "string" ? ui.label : field.label, description: typeof ui.description === "string" ? ui.description : field.description, readonly: ui.readonly === true || field.readonly, hidden: ui.hidden === true || field.hidden, ui };
}

export function compileForm(options: SchemaFormOptions): CompiledForm {
  const initialValue = options.initial !== undefined ? options.initial : options.validator?.defaultValue?.() ?? jsonSkeletonFromSchema(options.schema, options.schemaKind);
  const validator: FormValidator = options.validator ?? {
    validate: value => validateSchemaValue(options.schema, value, options.schemaKind),
    defaultValue: () => jsonSkeletonFromSchema(options.schema, options.schemaKind)
  };
  const root = fieldFromSchema(options.schema, "$", undefined, options.title, true, options);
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

export function parseCompiledFormValue(form: CompiledForm, schema: unknown, value: unknown, schemaKind: SchemaFormOptions["schemaKind"] = "auto"): { ok: true; value: unknown } | { ok: false; issues: ReturnType<FormValidator["validate"]>["issues"] } {
  // Preserve Zod transforms/coercions when the compiled form came from a Zod schema.
  if (shouldUseZodSchema(schema, schemaKind)) return parseSchemaValue(schema, value, schemaKind);
  const validation = form.validator.validate(value);
  return validation.ok ? { ok: true, value } : { ok: false, issues: validation.issues };
}

export async function parseCompiledFormValueAsync(form: CompiledForm, schema: unknown, value: unknown, schemaKind: SchemaFormOptions["schemaKind"] = "auto"): Promise<{ ok: true; value: unknown } | { ok: false; issues: ReturnType<FormValidator["validate"]>["issues"] }> {
  if (shouldUseZodSchema(schema, schemaKind) || schemaKind === "zod") return parseSchemaValueAsync(schema, value, schemaKind);
  const validation = form.validator.validate(value);
  return validation.ok ? { ok: true, value } : { ok: false, issues: validation.issues };
}

export function fieldFromSchema(schema: unknown, path = "$", key?: string, label = labelFromKey(key, "Value"), required = true, options: Pick<SchemaFormOptions, "schemaKind" | "uiSchema"> = {}): FormField {
  return shouldUseZodSchema(schema, options.schemaKind)
    ? fieldFromZod(schema, path, key, label, required, options.uiSchema)
    : fieldFromJsonCompat(schema, path, key, label, required, options.uiSchema);
}

function fieldFromZod(schema: unknown, path: string, key: string | undefined, label: string, required: boolean, uiSchema?: FormUiSchema): FormField {
  const record = schema as Record<string, any>;
  const def = record.def ?? record._def ?? {};
  const type = def.type ?? record.type;
  const description = typeof record.description === "string" ? record.description : undefined;

  if (type === "default" || type === "catch") {
    const inner = fieldFromZod(def.innerType, path, key, label, false, uiSchema);
    return "defaultValue" in inner ? { ...inner, required: false, defaulted: true, defaultValue: jsonSkeletonFromSchema(schema, "zod") } : { ...inner, required: false, defaulted: true };
  }
  if (type === "optional") return fieldFromZod(def.innerType, path, key, label, false, uiSchema);
  if (type === "nullable") return { ...fieldFromZod(def.innerType, path, key, label, required, uiSchema), nullable: true };
  if (type === "object") {
    const shape = typeof def.shape === "function" ? def.shape() : def.shape;
    const fields = orderFields(isRecord(shape) ? Object.entries(shape).map(([childKey, child]) => fieldFromZod(child, childPath(path, childKey), childKey, labelFromKey(childKey, childKey), true, uiSchema)) : [], uiSchema);
    const catchall = def.catchall as Record<string, any> | undefined;
    const unknownKeys = catchall?.def?.type === "never" || catchall?._def?.type === "never" ? "strict" : catchall ? "passthrough" : undefined;
    return applyUi({ kind: "object", path, key, label, description, required, unknownKeys, fields }, uiSchema);
  }
  if (type === "array") return applyUi({ kind: "array", path, key, label, description, required, item: def.element ? fieldFromZod(def.element, `${path}[0]`, undefined, "Item", true, uiSchema) : undefined }, uiSchema);
  if (type === "string" || type === "number" || type === "boolean") return applyUi({ kind: type, path, key, label, description, required, defaultValue: jsonSkeletonFromSchema(schema, "zod") }, uiSchema);
  if (type === "int" || type === "integer") return applyUi({ kind: "integer", path, key, label, description, required, defaultValue: 0 }, uiSchema);
  if (type === "enum") return applyUi({ kind: "enum", path, key, label, description, required, options: Object.values(def.entries ?? {}).map(value => ({ label: String(value), value })) }, uiSchema);
  if (type === "literal") {
    const value = Array.isArray(def.values) ? def.values[0] : def.value;
    return applyUi({ kind: "literal", path, key, label, description, required, value }, uiSchema);
  }
  return applyUi({ kind: "json", path, key, label, description, required, reason: `Unsupported Zod schema type: ${String(type ?? "unknown")}`, schema }, uiSchema);
}

function fieldFromJsonCompat(schema: unknown, path: string, key: string | undefined, label: string, required: boolean, uiSchema?: FormUiSchema): FormField {
  if (!isRecord(schema)) return applyUi({ kind: "json", path, key, label, required, reason: "Schema is not an object", schema }, uiSchema);
  const description = typeof schema.description === "string" ? schema.description : undefined;
  const nullable = Array.isArray(schema.type) && schema.type.includes("null");
  if (Array.isArray(schema.enum)) return applyUi({ kind: "enum", path, key, label, description, required, nullable, options: schema.enum.map(value => ({ label: String(value), value })) }, uiSchema);
  if ("const" in schema) return applyUi({ kind: "literal", path, key, label, description, required, nullable, value: schema.const }, uiSchema);
  const type = Array.isArray(schema.type) ? schema.type.find(item => item !== "null") : schema.type;
  if (type === "object" || isRecord(schema.properties)) {
    const requiredKeys = new Set(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : Object.keys(isRecord(schema.properties) ? schema.properties : {}));
    const fields = orderFields(Object.entries(isRecord(schema.properties) ? schema.properties : {}).map(([childKey, child]) => fieldFromJsonCompat(child, childPath(path, childKey), childKey, labelFromKey(childKey, childKey), requiredKeys.has(childKey), uiSchema)), uiSchema);
    return applyUi({ kind: "object", path, key, label, description, required, nullable, fields }, uiSchema);
  }
  if (type === "array") return applyUi({ kind: "array", path, key, label, description, required, nullable, item: schema.items ? fieldFromJsonCompat(schema.items, `${path}[0]`, undefined, "Item", true, uiSchema) : undefined }, uiSchema);
  if (type === "string" || type === "number" || type === "integer" || type === "boolean") return applyUi({ kind: type, path, key, label, description, required, nullable, defaultValue: jsonSkeletonFromSchema(schema, "json-schema-compat") }, uiSchema);
  return applyUi({ kind: "json", path, key, label, description, required, nullable, reason: `Unsupported JSON compatibility schema type: ${String(type ?? "unknown")}`, schema }, uiSchema);
}

function orderFields(fields: FormField[], uiSchema: FormUiSchema | undefined): FormField[] {
  const order = Array.isArray(uiSchema?.order) ? uiSchema.order.filter((item): item is string => typeof item === "string") : [];
  if (!order.length) return fields;
  const rank = new Map(order.map((item, index) => [item, index]));
  return [...fields].sort((a, b) => (rank.get(a.key ?? a.path) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key ?? b.path) ?? Number.MAX_SAFE_INTEGER));
}

function collectUnsupportedReasons(field: FormField): string[] {
  const own = field.kind === "json" ? [field.reason] : [];
  if (field.kind === "object") return [...own, ...field.fields.flatMap(collectUnsupportedReasons)];
  if (field.kind === "array" && field.item) return [...own, ...collectUnsupportedReasons(field.item)];
  return own;
}
