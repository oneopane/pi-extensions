import { readFile } from "node:fs/promises";
import type { ServiceContext } from "./context";
import { parseYamlOrJsonOrchestration, validateOrchestrationDocument } from "../orchestrationSchema";

type JsonObject = Record<string, unknown>;

export interface SchemaValidationRequest { schemaPath?: string; artifactPath?: string; definition?: string }
export interface SchemaValidationResult { ok: boolean; schemaPath: string; artifactPath?: string; definition?: string; errors: string[]; checked: string[]; scope: string }

function isObject(value: unknown): value is JsonObject { return !!value && typeof value === "object" && !Array.isArray(value); }
function typeMatches(value: unknown, expected: unknown): boolean {
  const types = Array.isArray(expected) ? expected : [expected];
  return types.some(t => t === "array" ? Array.isArray(value) : t === "object" ? isObject(value) : t === "integer" ? Number.isInteger(value) : typeof value === t);
}
function resolveRef(root: JsonObject, ref: string): JsonObject | undefined {
  if (!ref.startsWith("#/")) return undefined;
  let current: unknown = root;
  for (const raw of ref.slice(2).split("/")) current = isObject(current) ? current[raw.replace(/~1/g, "/").replace(/~0/g, "~")] : undefined;
  return isObject(current) ? current : undefined;
}
function validateNode(root: JsonObject, schema: JsonObject, value: unknown, path: string, errors: string[], checked: string[]): void {
  checked.push(path || "$schema");
  if (typeof schema.$ref === "string") { const resolved = resolveRef(root, schema.$ref); if (!resolved) errors.push(`${path}: unresolved ref ${schema.$ref}`); else validateNode(root, resolved, value, path, errors, checked); return; }
  if (Array.isArray(schema.allOf)) { for (const child of schema.allOf) if (isObject(child)) validateNode(root, child, value, path, errors, checked); }
  if ("const" in schema && value !== schema.const) errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${path}: expected one of ${schema.enum.map(String).join(",")}`);
  if (schema.type && !typeMatches(value, schema.type)) { errors.push(`${path}: expected type ${JSON.stringify(schema.type)}`); return; }
  if (Array.isArray(schema.required)) {
    if (!isObject(value)) errors.push(`${path}: required fields need object value`);
    else for (const key of schema.required) if (typeof key === "string" && !(key in value)) errors.push(`${path}.${key}: missing required field`);
  }
  if (isObject(schema.properties) && isObject(value)) for (const [key, child] of Object.entries(schema.properties)) if (key in value && isObject(child)) validateNode(root, child, value[key], `${path}.${key}`, errors, checked);
  if (isObject(schema.additionalProperties) && isObject(value)) for (const [key, childValue] of Object.entries(value)) if (!isObject(schema.properties) || !(key in schema.properties)) validateNode(root, schema.additionalProperties, childValue, `${path}.${key}`, errors, checked);
  if (isObject(schema.items) && Array.isArray(value)) value.forEach((item, i) => validateNode(root, schema.items as JsonObject, item, `${path}[${i}]`, errors, checked));
}

export async function validateSchemaService(_ctx: ServiceContext, request: SchemaValidationRequest = {}): Promise<SchemaValidationResult> {
  const schemaPath = request.schemaPath ?? (request.definition === "orchestration" || request.artifactPath?.match(/\.ya?ml$/i) ? new URL("../../schemas/pam-orchestration.schema.json", import.meta.url).pathname : new URL("../../schemas/pam-artifacts.schema.json", import.meta.url).pathname);
  const schema = JSON.parse(await readFile(schemaPath, "utf8")) as JsonObject;
  const errors: string[] = [];
  const checked: string[] = [];
  if (!isObject(schema.definitions)) errors.push("$.definitions: missing schema definitions object");
  if (!schema.$schema || !schema.$id) errors.push("$: schema must include $schema and $id");
  const definition = request.definition ?? (request.artifactPath ? undefined : "envelope");
  if (request.artifactPath) {
    const rawArtifact = await readFile(request.artifactPath, "utf8");
    const artifact = request.artifactPath.match(/\.ya?ml$/i) ? parseYamlOrJsonOrchestration(rawArtifact) : JSON.parse(rawArtifact);
    if (schemaPath.includes("pam-orchestration.schema.json")) {
      const orchestration = validateOrchestrationDocument(artifact);
      errors.push(...orchestration.errors);
    }
    const artifactType = isObject(artifact) && typeof artifact.artifactType === "string" ? artifact.artifactType : definition;
    const schemaNode = definition === "orchestration" ? schema : definition ? (schema.definitions as JsonObject | undefined)?.[definition] : artifactType ? (schema.definitions as JsonObject | undefined)?.[artifactType] : schema;
    if (!isObject(schemaNode)) errors.push(`definition not found: ${definition ?? artifactType ?? "<artifactType>"}`); else validateNode(schema, schemaNode, artifact, "$", errors, checked);
  } else if (definition && definition !== "orchestration" && !(definition in (schema.definitions as JsonObject))) errors.push(`definition not found: ${definition}`);
  return { ok: errors.length === 0, schemaPath, artifactPath: request.artifactPath, definition, errors, checked, scope: schemaPath.includes("pam-orchestration.schema.json") ? "Phase 4 validates versioned YAML/JSON PAM orchestration documents." : "Validates existing PAM JSON schemas and JSON artifacts." };
}
