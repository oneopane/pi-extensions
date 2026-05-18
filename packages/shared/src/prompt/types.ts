export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

export function isJsonValue(value: unknown, seen = new WeakSet<object>()): value is Json {
  if (value === null) return true;
  const kind = typeof value;
  if (kind === "boolean" || kind === "number" || kind === "string") return Number.isFinite(value as number) || kind !== "number";
  if (kind !== "object") return false;
  const objectValue = value as object;
  if (seen.has(objectValue)) return false;
  seen.add(objectValue);
  if (Array.isArray(value)) return value.every(item => isJsonValue(item, seen));
  return Object.values(value as Record<string, unknown>).every(item => isJsonValue(item, seen));
}

export function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && isJsonValue(value);
}

export const PROMPT_RECIPE_SCHEMA_VERSION = "prompt.recipe.v1" as const;
export const PROMPT_PRIMITIVE_SCHEMA_VERSION = "prompt.primitive.v1" as const;
export const PROMPT_RENDER_CONTEXT_SCHEMA_VERSION = "prompt.render_context.v1" as const;
export const PROMPT_RENDER_MANIFEST_SCHEMA_VERSION = "prompt.render_manifest.v1" as const;
export const PROMPT_TRANSFORMER_CONTRACT_SCHEMA_VERSION = "prompt.transformer_contract.v1" as const;

export type PromptRecipeSchemaVersion = typeof PROMPT_RECIPE_SCHEMA_VERSION;
export type PromptPrimitiveSchemaVersion = typeof PROMPT_PRIMITIVE_SCHEMA_VERSION;
export type PromptRenderContextSchemaVersion = typeof PROMPT_RENDER_CONTEXT_SCHEMA_VERSION;
export type PromptRenderManifestSchemaVersion = typeof PROMPT_RENDER_MANIFEST_SCHEMA_VERSION;
export type PromptTransformerContractSchemaVersion = typeof PROMPT_TRANSFORMER_CONTRACT_SCHEMA_VERSION;

export type PromptPath = string;
