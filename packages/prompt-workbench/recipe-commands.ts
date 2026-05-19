import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PromptRecipe } from "@oneopane/shared/prompt";
import type { LoadedPromptRecipe, RecipeLoadDiagnostic, RecipeLoadResult } from "./recipe-loader";

export const CORE_PROMPT_COMMANDS = ["prompt:workbench", "prompt:improve", "prompt:refine", "prompt:recipes", "prompt:export", "prompt:feedback"] as const;

export type RecipeCommandDiagnosticCode =
  | "recipe-command-reserved"
  | "recipe-command-occupied"
  | "recipe-command-duplicate"
  | "recipe-command-invalid-namespace"
  | string;

export interface RecipeCommandDiagnostic {
  severity: "warning" | "error";
  code: RecipeCommandDiagnosticCode;
  message: string;
  commandName?: string;
  recipeId?: string;
  path?: string;
}

export interface RecipeCommandEntry {
  commandName: string;
  description: string;
  loaded: LoadedPromptRecipe;
}

export interface RecipeCommandMapResult {
  entries: RecipeCommandEntry[];
  diagnostics: RecipeCommandDiagnostic[];
}

export interface RecipeCommandMapOptions {
  /** Commands that recipe commands may never replace. */
  reservedCommands?: Iterable<string>;
  /** Existing commands to keep during parallel migration, such as hardcoded preset commands. */
  occupiedCommands?: Iterable<string>;
  /** Defaults to true so external recipes cannot create commands outside the prompt namespace. */
  requirePromptNamespace?: boolean;
}

export interface RecipeCommandRegistrationResult extends RecipeCommandMapResult {
  loadDiagnostics: RecipeLoadDiagnostic[];
}

export type RecipeCommandHandlerFactory = (entry: RecipeCommandEntry) => (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;

export function buildRecipeCommandMap(loadResult: RecipeLoadResult, options: RecipeCommandMapOptions = {}): RecipeCommandMapResult {
  const reservedCommands = new Set(options.reservedCommands ?? CORE_PROMPT_COMMANDS);
  const occupiedCommands = new Set(options.occupiedCommands ?? []);
  const requirePromptNamespace = options.requirePromptNamespace ?? true;
  const diagnostics: RecipeCommandDiagnostic[] = [];
  const byCommand = new Map<string, RecipeCommandEntry>();

  for (const loaded of loadResult.loaded) {
    // Ignore lower-precedence copies of recipe IDs that were overridden by the recipe loader.
    if (loadResult.recipes.get(loaded.recipe.id) !== loaded) continue;

    const command = loaded.recipe.command;
    if (!command?.enabled) continue;
    const commandName = command.name?.trim() || `prompt:${loaded.recipe.id}`;
    if (requirePromptNamespace && !commandName.startsWith("prompt:")) {
      diagnostics.push({
        severity: "warning",
        code: "recipe-command-invalid-namespace",
        message: `Recipe '${loaded.recipe.id}' command '${commandName}' was skipped because Prompt Workbench recipe commands must be in the prompt: namespace`,
        commandName,
        recipeId: loaded.recipe.id,
        path: loaded.source.path,
      });
      continue;
    }
    if (reservedCommands.has(commandName)) {
      diagnostics.push({
        severity: "warning",
        code: "recipe-command-reserved",
        message: `Recipe '${loaded.recipe.id}' command '${commandName}' was skipped because it is a reserved Prompt Workbench command`,
        commandName,
        recipeId: loaded.recipe.id,
        path: loaded.source.path,
      });
      continue;
    }
    if (occupiedCommands.has(commandName)) {
      diagnostics.push({
        severity: "warning",
        code: "recipe-command-occupied",
        message: `Recipe '${loaded.recipe.id}' command '${commandName}' was skipped because an existing command owns that name during migration`,
        commandName,
        recipeId: loaded.recipe.id,
        path: loaded.source.path,
      });
      continue;
    }

    const existing = byCommand.get(commandName);
    if (existing) {
      diagnostics.push({
        severity: "warning",
        code: "recipe-command-duplicate",
        message: `Recipe '${loaded.recipe.id}' command '${commandName}' overrides recipe '${existing.loaded.recipe.id}' for the same generated command`,
        commandName,
        recipeId: loaded.recipe.id,
        path: loaded.source.path,
      });
      byCommand.delete(commandName);
    }

    byCommand.set(commandName, {
      commandName,
      description: recipeCommandDescription(loaded.recipe),
      loaded,
    });
  }

  return { entries: [...byCommand.values()], diagnostics };
}

export function registerRecipeCommands(
  pi: ExtensionAPI,
  loadResult: RecipeLoadResult,
  handlerFactory: RecipeCommandHandlerFactory,
  options: RecipeCommandMapOptions = {},
): RecipeCommandRegistrationResult {
  const commandMap = buildRecipeCommandMap(loadResult, options);
  for (const entry of commandMap.entries) {
    const handler = handlerFactory(entry);
    pi.registerCommand(entry.commandName, {
      description: entry.description,
      handler: async (args, ctx) => { await handler(args, ctx); },
    });
  }
  return {
    ...commandMap,
    loadDiagnostics: loadResult.diagnostics,
  };
}

function recipeCommandDescription(recipe: PromptRecipe): string {
  return recipe.command?.description?.trim()
    || recipe.description?.trim()
    || `Improve rough notes using the ${recipe.label ?? recipe.id} recipe`;
}
