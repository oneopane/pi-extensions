import { isJsonObject, isJsonValue, PROMPT_RECIPE_SCHEMA_VERSION, type Json } from "./types";
import { hasPromptPrimitive, validatePrimitiveApplication } from "./primitive-registry";
import { validatePromptFragment, type PromptMaterialFragment } from "./fragments";
import type { DeliverableContract } from "./artifacts";
import { isKnownPromptTargetProfileId } from "./target-profiles";
import type { PromptPrimitiveApplication } from "./primitive-types";
import {
  type PromptRecipe,
  type PromptRecipeValidationOptions,
  type RecipeCommandSpec,
  type RecipeOptionsUi,
  type RecipeOptionsUiGroup,
  type RecipePrimitiveParamRef,
  type PromptRecipeEvalFixture,
  type RecipeTargetSpec,
  type RecipeValidationIssue,
  type RecipeValidationResult,
} from "./recipe-types";

export function validatePromptRecipe(value: unknown, options: PromptRecipeValidationOptions = {}): RecipeValidationResult {
  return normalizePromptRecipe(value, options);
}

export function parsePromptRecipe(value: unknown, options: PromptRecipeValidationOptions = {}): PromptRecipe {
  const result = normalizePromptRecipe(value, options);
  if (!result.ok || !result.recipe) {
    const message = result.issues.map(issue => `${issue.path ?? "$"}: ${issue.message}`).join("; ") || "Invalid prompt recipe";
    throw new Error(message);
  }
  return result.recipe;
}

export function normalizePromptRecipe(value: unknown, options: PromptRecipeValidationOptions = {}): RecipeValidationResult {
  const issues: RecipeValidationIssue[] = [];
  const input = parseMaybeJson(value, issues);
  if (!isPlainRecord(input)) {
    return { ok: false, issues: [...issues, issue("error", "invalid-recipe", "Prompt recipe must be an object", "$")] };
  }

  const schemaVersion = readString(input, "schemaVersion", issues, true);
  if (schemaVersion !== PROMPT_RECIPE_SCHEMA_VERSION) {
    issues.push(issue("error", "invalid-schema-version", `Recipe schemaVersion must be '${PROMPT_RECIPE_SCHEMA_VERSION}'`, "$.schemaVersion"));
  }

  const assetType = input.assetType;
  if (assetType === undefined) {
    if (options.requireAssetType) issues.push(issue("error", "missing-required-field", "Recipe assetType is required", "$.assetType"));
  } else if (assetType !== "recipe") {
    issues.push(issue("error", "invalid-asset-type", "Recipe assetType must be 'recipe'", "$.assetType"));
  }

  const id = readString(input, "id", issues, true)?.trim() ?? "";
  const label = readString(input, "label", issues, true)?.trim() ?? "";
  const description = readString(input, "description", issues, true)?.trim() ?? "";
  const tags = readStringArray(input.tags, issues, "$.tags");
  const selectionHints = readStringArray(input.selectionHints, issues, "$.selectionHints");
  const metadata = readJsonObject(input.metadata, issues, "$.metadata");
  const defaults = readJsonObject(input.defaults, issues, "$.defaults");
  const command = readCommand(input.command, id, issues);
  const primitives = readPrimitives(input.primitives, issues);
  const optionsUi = readOptionsUi(input.optionsUi, issues);
  const improvementGuidance = readOptionalString(input, "improvementGuidance", issues);
  const downstreamResponseGuidance = readOptionalString(input, "downstreamResponseGuidance", issues);
  const deliverable = readDeliverable(input.deliverable, issues);
  const target = readTarget(input.target, issues);
  const fragments = readFragments(input.fragments, issues);
  const evalFixtures = readEvalFixtures(input.evalFixtures, issues);
  if (!deliverable) {
    issues.push(issue("warning", "missing-deliverable-contract", "Recipe deliverable contract is recommended and will be required by a future schema version", "$.deliverable"));
  }

  const hasErrors = issues.some(item => item.severity === "error");
  const recipe: PromptRecipe | undefined = hasErrors ? undefined : {
    schemaVersion: PROMPT_RECIPE_SCHEMA_VERSION,
    assetType: "recipe",
    id,
    label,
    description,
    ...(tags ? { tags } : {}),
    ...(metadata ? { metadata } : {}),
    ...(command ? { command } : {}),
    ...(primitives ? { primitives } : {}),
    ...(defaults ? { defaults } : {}),
    ...(optionsUi ? { optionsUi } : {}),
    ...(improvementGuidance !== undefined ? { improvementGuidance } : {}),
    ...(downstreamResponseGuidance !== undefined ? { downstreamResponseGuidance } : {}),
    ...(deliverable ? { deliverable } : {}),
    ...(target ? { target } : {}),
    ...(fragments ? { fragments } : {}),
    ...(selectionHints ? { selectionHints } : {}),
    ...(evalFixtures ? { evalFixtures } : {}),
  };

  return { ok: !hasErrors, recipe, issues };
}

function parseMaybeJson(value: unknown, issues: RecipeValidationIssue[]): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch (error) {
    issues.push(issue("error", "invalid-json", `Recipe JSON could not be parsed: ${error instanceof Error ? error.message : String(error)}`, "$"));
    return undefined;
  }
}

function readString(input: Record<string, unknown>, key: string, issues: RecipeValidationIssue[], required: boolean): string | undefined {
  const value = input[key];
  if (value === undefined) {
    if (required) issues.push(issue("error", "missing-required-field", `Recipe ${key} is required`, `$.${key}`));
    return undefined;
  }
  if (typeof value !== "string" || !value.trim()) {
    issues.push(issue("error", "invalid-field", `Recipe ${key} must be a non-empty string`, `$.${key}`));
    return undefined;
  }
  return value;
}

function readOptionalString(input: Record<string, unknown>, key: string, issues: RecipeValidationIssue[]): string | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    issues.push(issue("error", "invalid-field", `Recipe ${key} must be a string`, `$.${key}`));
    return undefined;
  }
  return value;
}

function readStringArray(value: unknown, issues: RecipeValidationIssue[], path: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some(item => typeof item !== "string")) {
    issues.push(issue("error", "invalid-field", `${path} must be an array of strings`, path));
    return undefined;
  }
  return [...value];
}

function readJsonObject(value: unknown, issues: RecipeValidationIssue[], path: string): Record<string, Json> | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value)) {
    issues.push(issue("error", "invalid-field", `${path} must be a JSON object`, path));
    return undefined;
  }
  return value;
}

function readCommand(value: unknown, recipeId: string, issues: RecipeValidationIssue[]): RecipeCommandSpec | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    issues.push(issue("error", "invalid-command", "Recipe command must be an object", "$.command"));
    return undefined;
  }
  if (typeof value.enabled !== "boolean") {
    issues.push(issue("error", "invalid-command", "Recipe command.enabled must be a boolean", "$.command.enabled"));
    return undefined;
  }
  const name = value.name;
  const description = value.description;
  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    issues.push(issue("error", "invalid-command", "Recipe command.name must be a non-empty string when provided", "$.command.name"));
  }
  if (description !== undefined && typeof description !== "string") {
    issues.push(issue("error", "invalid-command", "Recipe command.description must be a string when provided", "$.command.description"));
  }
  if (issues.some(item => item.severity === "error" && item.path?.startsWith("$.command"))) return undefined;
  return {
    enabled: value.enabled,
    ...(value.enabled ? { name: typeof name === "string" && name.trim() ? name.trim() : `prompt:${recipeId}` } : typeof name === "string" ? { name: name.trim() } : {}),
    ...(typeof description === "string" ? { description } : {}),
  };
}

function readPrimitives(value: unknown, issues: RecipeValidationIssue[]): PromptPrimitiveApplication[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(issue("error", "invalid-primitives", "Recipe primitives must be an array", "$.primitives"));
    return undefined;
  }
  const applications: PromptPrimitiveApplication[] = [];
  for (const [index, item] of value.entries()) {
    const result = validatePrimitiveApplication(item, undefined, `$.primitives[${index}]`);
    for (const primitiveIssue of result.issues) {
      issues.push(issue(
        primitiveIssue.severity,
        primitiveIssue.code === "unknown-primitive" ? "unknown-primitive" : primitiveIssue.code === "invalid-params" ? "invalid-primitive-params" : primitiveIssue.code,
        primitiveIssue.message,
        primitiveIssue.path,
        primitiveIssue.primitiveId,
      ));
    }
    if (result.application) applications.push(result.application);
  }
  return applications;
}

function readOptionsUi(value: unknown, issues: RecipeValidationIssue[]): RecipeOptionsUi | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    issues.push(issue("error", "invalid-options-ui", "Recipe optionsUi must be an object", "$.optionsUi"));
    return undefined;
  }
  if (value.groups === undefined) return {};
  if (!Array.isArray(value.groups)) {
    issues.push(issue("error", "invalid-options-ui", "Recipe optionsUi.groups must be an array", "$.optionsUi.groups"));
    return undefined;
  }
  const groups: RecipeOptionsUiGroup[] = [];
  for (const [index, groupValue] of value.groups.entries()) {
    const group = readOptionsUiGroup(groupValue, issues, `$.optionsUi.groups[${index}]`);
    if (group) groups.push(group);
  }
  return { groups };
}

function readOptionsUiGroup(value: unknown, issues: RecipeValidationIssue[], path: string): RecipeOptionsUiGroup | undefined {
  if (!isPlainRecord(value)) {
    issues.push(issue("error", "invalid-options-ui", "Recipe options UI group must be an object", path));
    return undefined;
  }
  const id = readGroupString(value, "id", issues, `${path}.id`);
  const label = readGroupString(value, "label", issues, `${path}.label`);
  const options = readStringArray(value.options, issues, `${path}.options`);
  const primitiveParams = readPrimitiveParamRefs(value.primitiveParams, issues, `${path}.primitiveParams`);
  if (!id || !label) return undefined;
  return {
    id,
    label,
    ...(options ? { options } : {}),
    ...(primitiveParams ? { primitiveParams } : {}),
  };
}

function readGroupString(value: Record<string, unknown>, key: string, issues: RecipeValidationIssue[], path: string): string | undefined {
  const item = value[key];
  if (typeof item !== "string" || !item.trim()) {
    issues.push(issue("error", "invalid-options-ui", `${path} must be a non-empty string`, path));
    return undefined;
  }
  return item.trim();
}

function readPrimitiveParamRefs(value: unknown, issues: RecipeValidationIssue[], path: string): RecipePrimitiveParamRef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(issue("error", "invalid-options-ui", `${path} must be an array`, path));
    return undefined;
  }
  const refs: RecipePrimitiveParamRef[] = [];
  for (const [index, item] of value.entries()) {
    const itemPath = `${path}[${index}]`;
    if (!isPlainRecord(item)) {
      issues.push(issue("error", "invalid-options-ui", `${itemPath} must be an object`, itemPath));
      continue;
    }
    const primitive = typeof item.primitive === "string" ? item.primitive.trim() : "";
    const param = typeof item.param === "string" ? item.param.trim() : "";
    if (!primitive) issues.push(issue("error", "invalid-options-ui", `${itemPath}.primitive must be a non-empty string`, `${itemPath}.primitive`));
    else if (!hasPromptPrimitive(primitive)) issues.push(issue("error", "unknown-primitive", `Unknown prompt primitive '${primitive}'`, `${itemPath}.primitive`, primitive));
    if (!param) issues.push(issue("error", "invalid-options-ui", `${itemPath}.param must be a non-empty string`, `${itemPath}.param`, primitive));
    if (primitive && param) refs.push({ primitive, param });
  }
  return refs;
}

function readDeliverable(value: unknown, issues: RecipeValidationIssue[]): DeliverableContract | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    issues.push(issue("error", "invalid-field", "Recipe deliverable must be an object", "$.deliverable"));
    return undefined;
  }
  const kind = readNestedString(value, "kind", issues, "$.deliverable.kind", true);
  const format = readNestedString(value, "format", issues, "$.deliverable.format", false);
  const description = readNestedString(value, "description", issues, "$.deliverable.description", false);
  const requiredSections = readStringArray(value.requiredSections, issues, "$.deliverable.requiredSections");
  const outputExpectations = readStringArray(value.outputExpectations, issues, "$.deliverable.outputExpectations");
  if (!kind) return undefined;
  return {
    kind,
    ...(format ? { format } : {}),
    ...(description ? { description } : {}),
    ...(requiredSections ? { requiredSections } : {}),
    ...(outputExpectations ? { outputExpectations } : {}),
  };
}

function readTarget(value: unknown, issues: RecipeValidationIssue[]): RecipeTargetSpec | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    issues.push(issue("error", "invalid-field", "Recipe target must be an object", "$.target"));
    return undefined;
  }
  const defaultProfile = readNestedString(value, "defaultProfile", issues, "$.target.defaultProfile", false);
  const compatibleProfiles = readStringArray(value.compatibleProfiles, issues, "$.target.compatibleProfiles");
  if (defaultProfile && !isKnownPromptTargetProfileId(defaultProfile)) {
    issues.push(issue("warning", "unknown-target-profile", `Recipe target.defaultProfile '${defaultProfile}' is not a built-in target profile; it will use generic compatibility checks unless a caller provides a registry entry`, "$.target.defaultProfile"));
  }
  for (const [index, profileId] of (compatibleProfiles ?? []).entries()) {
    if (!isKnownPromptTargetProfileId(profileId)) issues.push(issue("warning", "unknown-target-profile", `Recipe target.compatibleProfiles[${index}] '${profileId}' is not a built-in target profile`, `$.target.compatibleProfiles[${index}]`));
  }
  let maxPromptBytes: number | undefined;
  if (value.maxPromptBytes !== undefined) {
    if (typeof value.maxPromptBytes !== "number" || !Number.isFinite(value.maxPromptBytes) || value.maxPromptBytes <= 0) {
      issues.push(issue("error", "invalid-field", "$.target.maxPromptBytes must be a positive number", "$.target.maxPromptBytes"));
    } else maxPromptBytes = value.maxPromptBytes;
  }
  if (!defaultProfile && !compatibleProfiles && maxPromptBytes === undefined) return {};
  return {
    ...(defaultProfile ? { defaultProfile } : {}),
    ...(compatibleProfiles ? { compatibleProfiles } : {}),
    ...(maxPromptBytes !== undefined ? { maxPromptBytes } : {}),
  };
}

function readNestedString(input: Record<string, unknown>, key: string, issues: RecipeValidationIssue[], path: string, required: boolean): string | undefined {
  const value = input[key];
  if (value === undefined) {
    if (required) issues.push(issue("error", "missing-required-field", `${path} is required`, path));
    return undefined;
  }
  if (typeof value !== "string" || !value.trim()) {
    issues.push(issue("error", "invalid-field", `${path} must be a non-empty string`, path));
    return undefined;
  }
  return value.trim();
}

function readFragments(value: unknown, issues: RecipeValidationIssue[]): PromptMaterialFragment[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(issue("error", "invalid-field", "Recipe fragments must be an array", "$.fragments"));
    return undefined;
  }
  if (!isJsonValue(value)) {
    issues.push(issue("error", "invalid-field", "Recipe fragments must be serializable data", "$.fragments"));
    return undefined;
  }
  for (const [index, fragment] of value.entries()) {
    const result = validatePromptFragment(fragment, `$.fragments[${index}]`);
    for (const fragmentIssue of result.issues) {
      issues.push(issue("error", fragmentIssue.code, fragmentIssue.message, fragmentIssue.path));
    }
  }
  return value as unknown as PromptMaterialFragment[];
}

function readEvalFixtures(value: unknown, issues: RecipeValidationIssue[]): PromptRecipeEvalFixture[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(issue("error", "invalid-field", "Recipe evalFixtures must be an array", "$.evalFixtures"));
    return undefined;
  }
  const fixtures: PromptRecipeEvalFixture[] = [];
  value.forEach((item, index) => {
    const path = `$.evalFixtures[${index}]`;
    if (!isPlainRecord(item)) {
      issues.push(issue("error", "invalid-field", `${path} must be an object`, path));
      return;
    }
    const id = readNestedString(item, "id", issues, `${path}.id`, true);
    const roughCapture = readNestedString(item, "roughCapture", issues, `${path}.roughCapture`, true);
    const label = readNestedString(item, "label", issues, `${path}.label`, false);
    const expectedArtifactFields = readJsonObject(item.expectedArtifactFields, issues, `${path}.expectedArtifactFields`);
    const expectedRenderedPromptTraits = readStringArray(item.expectedRenderedPromptTraits, issues, `${path}.expectedRenderedPromptTraits`);
    const expectedLintStatus = readNestedString(item, "expectedLintStatus", issues, `${path}.expectedLintStatus`, false);
    if (expectedLintStatus && !["pass", "warn", "fail"].includes(expectedLintStatus)) issues.push(issue("error", "invalid-field", `${path}.expectedLintStatus must be pass, warn, or fail`, `${path}.expectedLintStatus`));
    if (id && roughCapture) fixtures.push({ id, roughCapture, ...(label ? { label } : {}), ...(expectedArtifactFields ? { expectedArtifactFields } : {}), ...(expectedLintStatus === "pass" || expectedLintStatus === "warn" || expectedLintStatus === "fail" ? { expectedLintStatus } : {}), ...(expectedRenderedPromptTraits ? { expectedRenderedPromptTraits } : {}) });
  });
  return fixtures;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function issue(
  severity: "warning" | "error",
  code: RecipeValidationIssue["code"],
  message: string,
  path?: string,
  primitiveId?: string,
): RecipeValidationIssue {
  return { severity, code, message, path, primitiveId };
}
