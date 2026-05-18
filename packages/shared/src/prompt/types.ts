export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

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
