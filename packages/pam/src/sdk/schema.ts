import { z as zod, toJSONSchema, type ZodTypeAny } from "zod";

export type JsonSchema = Record<string, unknown>;
export interface SchemaValidationIssue { path: string; message: string }
export type SchemaValidationResult<T = unknown> = { success: true; data: T } | { success: false; error: { issues: SchemaValidationIssue[] } };
export type ProjectSafeParseResult<T = unknown> = { success: boolean; data?: T; error?: { issues: Array<{ path: PropertyKey[]; message: string }> }; ok: boolean; value?: T; issues?: SchemaValidationIssue[] };
export type TypedSchema<T = unknown> = { parse(data: unknown): T; safeParse(data: unknown): ProjectSafeParseResult<T>; jsonSchema?: JsonSchema; [key: string]: any };

type Shape = Record<string, ZodTypeAny>;
export type InferSchema<T> = T extends ZodTypeAny ? zod.infer<T> : never;
export type InferShape<T extends Shape> = zod.infer<ReturnType<typeof zod.object<T>>>;

const sourceJsonSchemas = new WeakMap<object, JsonSchema>();

function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function cloneSchema(schema: JsonSchema): JsonSchema { return JSON.parse(JSON.stringify(schema)); }
function isZodSchema(value: unknown): value is ZodTypeAny { return isObject(value) && typeof (value as any).safeParse === "function" && ("_def" in value || "def" in value || "type" in value); }
function zodPath(path: PropertyKey[]): string { return path.reduce<string>((out, part) => out + (typeof part === "number" ? `[${part}]` : `.${String(part)}`), "$"); }
export function zodIssuesToSchemaIssues(issues: Array<{ path: PropertyKey[]; message: string }>): SchemaValidationIssue[] { return issues.map(issue => ({ path: zodPath(issue.path), message: issue.message })); }

function attachProjectSchemaAliases<T = unknown>(schema: ZodTypeAny, jsonSchema?: JsonSchema): TypedSchema<T> {
  const record = schema as any;
  if (record.__pamProjectSchemaAliases) return record as TypedSchema<T>;
  const originalSafeParse = schema.safeParse.bind(schema);
  Object.defineProperty(record, "__pamProjectSchemaAliases", { value: true, configurable: false });
  Object.defineProperty(record, "safeParse", {
    configurable: true,
    value(input: unknown) {
      const result = originalSafeParse(input);
      if (result.success) return { ...result, ok: true, value: result.data };
      return { ...result, ok: false, issues: zodIssuesToSchemaIssues(result.error.issues) };
    }
  });
  Object.defineProperty(record, "jsonSchema", {
    configurable: true,
    get() { return cloneSchema(jsonSchema ?? sourceJsonSchemas.get(schema as object) ?? cleanJsonSchema(toJSONSchema(schema))); }
  });
  if (jsonSchema) sourceJsonSchemas.set(schema as object, cloneSchema(jsonSchema));
  return record as TypedSchema<T>;
}

function cleanJsonSchema(value: unknown): JsonSchema {
  if (!isObject(value)) return {};
  const { $schema: _schema, minimum, maximum, ...rest } = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(rest)) {
    if ((key === "minimum" && child === -9007199254740991) || (key === "maximum" && child === 9007199254740991)) continue;
    if (Array.isArray(child)) out[key] = child.map(item => isObject(item) ? cleanJsonSchema(item) : item);
    else if (isObject(child)) {
      if (key === "properties") out[key] = Object.fromEntries(Object.entries(child).map(([prop, schema]) => [prop, isObject(schema) ? cleanJsonSchema(schema) : schema]));
      else out[key] = cleanJsonSchema(child);
    } else out[key] = child;
  }
  return out;
}

export function isTypedSchema(value: unknown): value is TypedSchema { return isZodSchema(value); }

export function normalizeSchema<T = unknown>(value: unknown): TypedSchema<T> {
  if (isZodSchema(value)) return attachProjectSchemaAliases<T>(value);
  if (isObject(value) && isZodSchema((value as any).zodSchema)) return attachProjectSchemaAliases<T>((value as any).zodSchema);
  if (isObject(value) && (typeof value.type === "string" || Array.isArray(value.type) || value.const !== undefined || Array.isArray(value.enum) || Array.isArray(value.anyOf) || Array.isArray(value.oneOf))) return z.jsonSchema(value as JsonSchema) as TypedSchema<T>;
  throw new Error("Expected a Zod schema or JSON Schema object");
}

export function toJsonSchema(value: unknown): JsonSchema {
  const schema = normalizeSchema(value);
  const original = sourceJsonSchemas.get(schema as object);
  if (original) return cloneSchema(original);
  return cleanJsonSchema(toJSONSchema(schema as any));
}

function jsonSchemaToZod(schema: JsonSchema): ZodTypeAny {
  if (schema.const !== undefined) return zod.literal(schema.const as never);
  if (Array.isArray(schema.enum)) return schema.enum.length ? zod.enum(schema.enum.map(String) as [string, ...string[]]) : zod.never();
  const variants = Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : undefined;
  if (variants?.length) return zod.union(variants.map(item => jsonSchemaToZod(isObject(item) ? item : {})) as [ZodTypeAny, ZodTypeAny, ...ZodTypeAny[]]);
  const type = Array.isArray(schema.type) ? schema.type.find(item => item !== "null") : schema.type;
  if (type === "string") return zod.string();
  if (type === "number") return zod.number();
  if (type === "integer") return zod.int();
  if (type === "boolean") return zod.boolean();
  if (type === "null") return zod.null();
  if (type === "array") return zod.array(jsonSchemaToZod(isObject(schema.items) ? schema.items as JsonSchema : {}));
  if (type === "object" || isObject(schema.properties)) {
    const properties = isObject(schema.properties) ? schema.properties as Record<string, JsonSchema> : {};
    const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : Object.keys(properties));
    const shape: Record<string, ZodTypeAny> = {};
    for (const [key, child] of Object.entries(properties)) {
      const childSchema = jsonSchemaToZod(child);
      shape[key] = required.has(key) ? childSchema : childSchema.optional();
    }
    const objectSchema = zod.object(shape);
    return schema.additionalProperties === true ? objectSchema.passthrough() : schema.additionalProperties === false ? objectSchema.strict() : objectSchema;
  }
  return zod.unknown();
}

const zWithProjectAliases = new Proxy(zod as any, {
  get(target, prop, receiver) {
    if (prop === "integer") return (...args: unknown[]) => attachProjectSchemaAliases((target.int as Function)(...args));
    if (prop === "jsonSchema") return <T = unknown>(jsonSchema: JsonSchema) => attachProjectSchemaAliases<T>(jsonSchemaToZod(jsonSchema), jsonSchema);
    if (prop === "record") return (value: ZodTypeAny) => attachProjectSchemaAliases(target.record(target.string(), value));
    const value = Reflect.get(target, prop, receiver);
    if (typeof value !== "function") return value;
    return (...args: unknown[]) => {
      const result = value.apply(target, args);
      return isZodSchema(result) ? attachProjectSchemaAliases(result) : result;
    };
  }
});

export const z = zWithProjectAliases;
