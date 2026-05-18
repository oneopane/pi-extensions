export type JsonSchema = Record<string, unknown>;

export interface SchemaValidationIssue { path: string; message: string }
export interface SchemaValidationResult<T = unknown> { ok: boolean; value?: T; issues: SchemaValidationIssue[] }

export interface TypedSchema<T = unknown> {
  readonly __pamSchema: true;
  readonly jsonSchema: JsonSchema;
  readonly optional?: boolean;
  parse(value: unknown): T;
  safeParse(value: unknown): SchemaValidationResult<T>;
}

type Shape = Record<string, TypedSchema<any>>;

type InferSchema<T> = T extends TypedSchema<infer U> ? U : never;
type InferShape<T extends Shape> = { [K in keyof T as T[K]["optional"] extends true ? never : K]: InferSchema<T[K]> } & { [K in keyof T as T[K]["optional"] extends true ? K : never]?: InferSchema<T[K]> };

function issue(path: string, message: string): SchemaValidationIssue { return { path, message }; }
function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function cloneSchema(schema: JsonSchema): JsonSchema { return JSON.parse(JSON.stringify(schema)); }
function typeOf(value: unknown): string { return Array.isArray(value) ? "array" : value === null ? "null" : typeof value; }

function validateJsonSchema(schema: JsonSchema, value: unknown, path = "$", required = true): SchemaValidationIssue[] {
  if (value === undefined && !required) return [];
  if (schema.const !== undefined && value !== schema.const) return [issue(path, `expected const ${JSON.stringify(schema.const)}`)];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return [issue(path, `expected one of ${schema.enum.map(v => JSON.stringify(v)).join(", ")}`)];
  const variants = (Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : undefined) as JsonSchema[] | undefined;
  if (variants) {
    const successes = variants.filter(variant => validateJsonSchema(variant, value, path, required).length === 0);
    if (successes.length > 0) return [];
    return [issue(path, "did not match any union variant")];
  }
  const schemaType = schema.type;
  if (schemaType === undefined) return [];
  if (Array.isArray(schemaType)) {
    if (schemaType.some(t => validateJsonSchema({ ...schema, type: t }, value, path, required).length === 0)) return [];
    return [issue(path, `expected one of types ${schemaType.join(", ")}; got ${typeOf(value)}`)];
  }
  if (schemaType === "string") return typeof value === "string" ? [] : [issue(path, `expected string; got ${typeOf(value)}`)];
  if (schemaType === "number") return typeof value === "number" && Number.isFinite(value) ? [] : [issue(path, `expected number; got ${typeOf(value)}`)];
  if (schemaType === "integer") return Number.isInteger(value) ? [] : [issue(path, `expected integer; got ${typeOf(value)}`)];
  if (schemaType === "boolean") return typeof value === "boolean" ? [] : [issue(path, `expected boolean; got ${typeOf(value)}`)];
  if (schemaType === "null") return value === null ? [] : [issue(path, `expected null; got ${typeOf(value)}`)];
  if (schemaType === "array") {
    if (!Array.isArray(value)) return [issue(path, `expected array; got ${typeOf(value)}`)];
    const itemSchema = isObject(schema.items) ? schema.items as JsonSchema : {};
    return value.flatMap((item, index) => validateJsonSchema(itemSchema, item, `${path}[${index}]`));
  }
  if (schemaType === "object") {
    if (!isObject(value)) return [issue(path, `expected object; got ${typeOf(value)}`)];
    const properties = isObject(schema.properties) ? schema.properties as Record<string, JsonSchema> : {};
    const requiredKeys = Array.isArray(schema.required) ? schema.required.map(String) : [];
    const issues: SchemaValidationIssue[] = [];
    for (const key of requiredKeys) if (!(key in value)) issues.push(issue(`${path}.${key}`, "required"));
    for (const [key, childSchema] of Object.entries(properties)) if (key in value) issues.push(...validateJsonSchema(childSchema, value[key], `${path}.${key}`));
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!(key in properties)) issues.push(issue(`${path}.${key}`, "unexpected property"));
    }
    return issues;
  }
  return [];
}

function schema<T>(jsonSchema: JsonSchema, parser?: (value: unknown) => T, options: { optional?: boolean } = {}): TypedSchema<T> {
  const normalized = cloneSchema(jsonSchema);
  return {
    __pamSchema: true,
    jsonSchema: normalized,
    optional: options.optional,
    parse(value: unknown): T {
      const result = this.safeParse(value);
      if (!result.ok) throw new Error(`PAM schema validation failed: ${result.issues.map(i => `${i.path}: ${i.message}`).join("; ")}`);
      return result.value as T;
    },
    safeParse(value: unknown): SchemaValidationResult<T> {
      const issues = validateJsonSchema(normalized, value, "$", !options.optional);
      if (issues.length) return { ok: false, issues };
      return { ok: true, value: parser ? parser(value) : value as T, issues: [] };
    }
  };
}

export function isTypedSchema(value: unknown): value is TypedSchema { return isObject(value) && value.__pamSchema === true && isObject(value.jsonSchema) && typeof value.parse === "function" && typeof value.safeParse === "function"; }
export function normalizeSchema<T = unknown>(value: unknown): TypedSchema<T> {
  if (isTypedSchema(value)) return value as TypedSchema<T>;
  if (isObject(value) && isObject(value.jsonSchema) && typeof value.parse === "function") return schema<T>(value.jsonSchema as JsonSchema, v => (value.parse as (v: unknown) => T)(v));
  if (isObject(value) && (typeof value.type === "string" || Array.isArray(value.type) || value.const !== undefined || Array.isArray(value.enum) || Array.isArray(value.anyOf) || Array.isArray(value.oneOf))) return schema<T>(value as JsonSchema);
  throw new Error("Expected a PAM typed schema or JSON Schema object");
}
export function toJsonSchema(value: unknown): JsonSchema { return cloneSchema(normalizeSchema(value).jsonSchema); }

function optional<T>(inner: TypedSchema<T>): TypedSchema<T | undefined> { return schema<T | undefined>(inner.jsonSchema, value => value as T | undefined, { optional: true }); }
function object<T extends Shape>(shape: T, options: { additionalProperties?: boolean } = {}): TypedSchema<InferShape<T>> {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const [key, value] of Object.entries(shape)) {
    const child = normalizeSchema(value);
    properties[key] = child.jsonSchema;
    if (!child.optional) required.push(key);
  }
  return schema<InferShape<T>>({ type: "object", properties, required, additionalProperties: options.additionalProperties ?? false });
}

export const z = {
  any: () => schema<any>({}),
  unknown: () => schema<unknown>({}),
  string: () => schema<string>({ type: "string" }),
  number: () => schema<number>({ type: "number" }),
  integer: () => schema<number>({ type: "integer" }),
  boolean: () => schema<boolean>({ type: "boolean" }),
  literal: <T extends string | number | boolean | null>(value: T) => schema<T>({ const: value }),
  enum: <T extends readonly [string, ...string[]]>(values: T) => schema<T[number]>({ type: "string", enum: [...values] }),
  array: <T>(item: TypedSchema<T>) => schema<T[]>({ type: "array", items: normalizeSchema(item).jsonSchema }),
  record: <T>(value: TypedSchema<T>) => schema<Record<string, T>>({ type: "object", additionalProperties: normalizeSchema(value).jsonSchema }),
  union: <T extends readonly TypedSchema<any>[]>(items: T) => schema<InferSchema<T[number]>>({ anyOf: items.map(item => normalizeSchema(item).jsonSchema) }),
  optional,
  object,
  jsonSchema: <T = unknown>(jsonSchema: JsonSchema) => schema<T>(jsonSchema)
};

export type { InferSchema, InferShape };
