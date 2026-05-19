import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { validatePromptRecipe, type PromptAssetSource, type PromptRecipe, type RecipeValidationIssue } from "@oneopane/shared/prompt";
import { validateRecipeDefaultsForImproveOptions, type RecipeDefaultOptionValidationIssue } from "./recipe-adapter";
import { isRecipeFileName, parseRecipeFileContent } from "./recipe-file-parser";
import { getRecipeSearchDirs, type RecipePathResolverOptions, type RecipeSearchDir } from "./recipe-paths";

export type RecipeLoadSeverity = "info" | "warning" | "error";

export type RecipeLoadDiagnosticCode =
  | "recipe-directory-unreadable"
  | "recipe-file-unreadable"
  | "invalid-recipe-json"
  | "invalid-recipe-yaml"
  | "unsupported-recipe-extension"
  | "invalid-recipe"
  | "recipe-validation-warning"
  | "recipe-overridden"
  | "unknown-default-option"
  | "invalid-default-option-value"
  | string;

export interface RecipeLoadDiagnostic {
  severity: RecipeLoadSeverity;
  code: RecipeLoadDiagnosticCode;
  message: string;
  /** File or directory path related to the diagnostic. */
  path?: string;
  /** JSONPath-like field path inside the recipe, when applicable. */
  fieldPath?: string;
  recipeId?: string;
}

export interface LoadedPromptRecipe {
  recipe: PromptRecipe;
  source: PromptAssetSource;
  /** Shared recipe validation warnings retained with the loaded recipe. */
  issues: RecipeValidationIssue[];
}

export interface RecipeLoadResult {
  recipes: Map<string, LoadedPromptRecipe>;
  /** All valid loaded recipes in load order, including recipes later overridden in the final map. */
  loaded: LoadedPromptRecipe[];
  diagnostics: RecipeLoadDiagnostic[];
  searchDirs: RecipeSearchDir[];
}

export interface LoadPromptRecipesOptions extends RecipePathResolverOptions {
  searchDirs?: RecipeSearchDir[];
}

export async function loadPromptRecipes(cwd: string, options: LoadPromptRecipesOptions = {}): Promise<RecipeLoadResult> {
  const searchDirs = options.searchDirs ?? getRecipeSearchDirs(cwd, options);
  const recipes = new Map<string, LoadedPromptRecipe>();
  const loaded: LoadedPromptRecipe[] = [];
  const diagnostics: RecipeLoadDiagnostic[] = [];

  for (const searchDir of searchDirs) {
    const files = await listRecipeFiles(searchDir, diagnostics);
    for (const file of files) {
      const loadedRecipe = await loadRecipeFile(file, searchDir, diagnostics);
      if (!loadedRecipe) continue;

      const previous = recipes.get(loadedRecipe.recipe.id);
      if (previous) {
        diagnostics.push({
          severity: "info",
          code: "recipe-overridden",
          message: `Recipe '${loadedRecipe.recipe.id}' from ${loadedRecipe.source.path} overrides recipe from ${previous.source.path ?? "unknown source"}`,
          path: loadedRecipe.source.path,
          recipeId: loadedRecipe.recipe.id,
        });
      }

      recipes.set(loadedRecipe.recipe.id, loadedRecipe);
      loaded.push(loadedRecipe);
    }
  }

  return { recipes, loaded, diagnostics, searchDirs };
}

async function listRecipeFiles(searchDir: RecipeSearchDir, diagnostics: RecipeLoadDiagnostic[]): Promise<string[]> {
  if (!existsSync(searchDir.dir)) return [];
  try {
    const entries = await readdir(searchDir.dir, { withFileTypes: true });
    return entries
      .filter(entry => entry.isFile() && isRecipeFileName(entry.name))
      .map(entry => join(searchDir.dir, entry.name))
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "recipe-directory-unreadable",
      message: `Recipe directory could not be read: ${error instanceof Error ? error.message : String(error)}`,
      path: searchDir.dir,
    });
    return [];
  }
}

async function loadRecipeFile(file: string, searchDir: RecipeSearchDir, diagnostics: RecipeLoadDiagnostic[]): Promise<LoadedPromptRecipe | undefined> {
  let content: string;
  try {
    content = await readFile(file, "utf8");
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "recipe-file-unreadable",
      message: `Recipe file could not be read: ${error instanceof Error ? error.message : String(error)}`,
      path: file,
    });
    return undefined;
  }

  const parseResult = parseRecipeFileContent(content, file);
  diagnostics.push(...parseResult.diagnostics.map(diagnostic => ({
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: diagnostic.message,
    path: diagnostic.path ?? file,
  })));
  if (parseResult.value === undefined) return undefined;

  const recipeValue = normalizeLegacyRecipeSchema(parseResult.value, file, diagnostics);
  const validation = validatePromptRecipe(recipeValue);
  diagnostics.push(...validation.issues.map(issue => recipeIssueToLoadDiagnostic(issue, file, validation.recipe?.id)));
  if (!validation.ok || !validation.recipe) return undefined;

  const defaultIssues = validateRecipeDefaultsForImproveOptions(validation.recipe.defaults);
  diagnostics.push(...defaultIssues.map(issue => defaultIssueToLoadDiagnostic(issue, file, validation.recipe!.id)));

  const source: PromptAssetSource = {
    scope: searchDir.scope,
    path: resolve(file),
    uri: pathToFileURL(resolve(file)).href,
    sha256: sha256(content),
  };

  return {
    recipe: validation.recipe,
    source,
    issues: validation.issues,
  };
}

function normalizeLegacyRecipeSchema(value: unknown, file: string, diagnostics: RecipeLoadDiagnostic[]): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== "prompt-workbench.recipe.v1") return value;
  diagnostics.push({
    severity: "warning",
    code: "recipe-validation-warning",
    message: "Legacy Prompt Workbench recipe schemaVersion was normalized to prompt.recipe.v1",
    path: file,
    fieldPath: "$.schemaVersion",
    recipeId: typeof record.id === "string" ? record.id : undefined,
  });
  return { ...record, schemaVersion: "prompt.recipe.v1" };
}

function recipeIssueToLoadDiagnostic(issue: RecipeValidationIssue, file: string, recipeId?: string): RecipeLoadDiagnostic {
  return {
    severity: issue.severity,
    code: issue.severity === "warning" ? "recipe-validation-warning" : "invalid-recipe",
    message: issue.message,
    path: file,
    fieldPath: issue.path,
    recipeId,
  };
}

function defaultIssueToLoadDiagnostic(issue: RecipeDefaultOptionValidationIssue, file: string, recipeId: string): RecipeLoadDiagnostic {
  return {
    severity: issue.severity,
    code: issue.code,
    message: issue.message,
    path: file,
    fieldPath: issue.path,
    recipeId,
  };
}

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}
