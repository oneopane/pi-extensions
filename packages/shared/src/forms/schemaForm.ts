import { isZodLikeSchema, zodSkeletonFromSchema } from "./zodCompat";

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function firstSchema(schema: Record<string, unknown>, key: "anyOf" | "oneOf" | "allOf"): Record<string, unknown> | undefined { const values = schema[key]; return Array.isArray(values) ? values.find(isRecord) : undefined; }

export function jsonSkeletonFromSchema(schema: unknown): unknown {
  if (isZodLikeSchema(schema)) return zodSkeletonFromSchema(schema);
  if (!isRecord(schema)) return {};
  if ("default" in schema) return schema.default;
  if ("const" in schema) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  const alternate = firstSchema(schema, "anyOf") ?? firstSchema(schema, "oneOf") ?? firstSchema(schema, "allOf");
  if (alternate) return jsonSkeletonFromSchema(alternate);
  const type = Array.isArray(schema.type) ? schema.type.find(item => item !== "null") : schema.type;
  if (type === "object" || isRecord(schema.properties)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const required = new Set(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : Object.keys(properties));
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(properties)) if (required.has(key)) result[key] = jsonSkeletonFromSchema(child);
    return result;
  }
  if (type === "array") return [];
  if (type === "string") return "";
  if (type === "integer" || type === "number") return 0;
  if (type === "boolean") return false;
  return {};
}

function isSimpleSchema(schema: unknown): boolean {
  if (!isRecord(schema)) return true;
  const type = Array.isArray(schema.type) ? schema.type.find(item => item !== "null") : schema.type;
  if (schema.anyOf || schema.oneOf || schema.allOf) return false;
  if (type === "object" || isRecord(schema.properties)) return Object.values(isRecord(schema.properties) ? schema.properties : {}).every(isSimpleSchema);
  if (type === "array") return !isRecord(schema.items) || isSimpleSchema(schema.items);
  return [undefined, "string", "number", "integer", "boolean", "array", "object"].includes(type as any) || Array.isArray(schema.enum) || "const" in schema;
}

export function schemaFormUsesFallback(schema: unknown): boolean { return isZodLikeSchema(schema) ? false : !isSimpleSchema(schema); }

export function parseJsonInput(text: string): unknown {
  try { return JSON.parse(text); }
  catch (error) { throw new Error(`Invalid JSON input: ${error instanceof Error ? error.message : String(error)}`); }
}
