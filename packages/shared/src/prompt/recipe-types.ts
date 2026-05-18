import type { PromptAssetBase } from "./assets";
import type { PromptMaterialFragment } from "./fragments";
import type { PromptPrimitiveApplication } from "./primitive-types";
import type { Json, PromptRecipeSchemaVersion } from "./types";

export const LEGACY_PROMPT_WORKBENCH_RECIPE_SCHEMA_VERSION = "prompt-workbench.recipe.v1" as const;

export type PromptRecipeInputSchemaVersion = PromptRecipeSchemaVersion | typeof LEGACY_PROMPT_WORKBENCH_RECIPE_SCHEMA_VERSION;

export interface RecipeCommandSpec {
  enabled: boolean;
  /** Defaults to prompt:<recipe.id> when enabled and omitted during normalization. */
  name?: string;
  description?: string;
}

export interface RecipePrimitiveParamRef {
  primitive: string;
  param: string;
}

export interface RecipeOptionsUiGroup {
  id: string;
  label: string;
  options?: string[];
  primitiveParams?: RecipePrimitiveParamRef[];
}

export interface RecipeOptionsUi {
  groups?: RecipeOptionsUiGroup[];
}

export interface PromptRecipe extends PromptAssetBase {
  schemaVersion: PromptRecipeSchemaVersion;
  assetType: "recipe";
  command?: RecipeCommandSpec;
  primitives?: PromptPrimitiveApplication[];
  defaults?: Record<string, Json>;
  optionsUi?: RecipeOptionsUi;
  improvementGuidance?: string;
  downstreamResponseGuidance?: string;
  fragments?: PromptMaterialFragment[];
  selectionHints?: string[];
}

export type RecipeValidationSeverity = "warning" | "error";

export type RecipeValidationCode =
  | "invalid-json"
  | "invalid-recipe"
  | "invalid-schema-version"
  | "legacy-schema-version"
  | "invalid-asset-type"
  | "missing-required-field"
  | "invalid-field"
  | "invalid-command"
  | "invalid-primitives"
  | "unknown-primitive"
  | "invalid-primitive-params"
  | "invalid-options-ui"
  | string;

export interface RecipeValidationIssue {
  severity: RecipeValidationSeverity;
  code: RecipeValidationCode;
  message: string;
  path?: string;
  primitiveId?: string;
}

export interface RecipeValidationResult {
  ok: boolean;
  recipe?: PromptRecipe;
  issues: RecipeValidationIssue[];
}

export interface PromptRecipeValidationOptions {
  /** Accept prompt-workbench.recipe.v1 and normalize to prompt.recipe.v1. Defaults to true for migration compatibility. */
  acceptLegacySchemaVersion?: boolean;
  /** Require assetType: recipe in authored input. Defaults to false because early proposal examples omitted assetType. */
  requireAssetType?: boolean;
}
