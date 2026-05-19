import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { listPromptTargetProfiles } from "@oneopane/shared/prompt";
import { buildRecipeCommandMap } from "./recipe-commands";
import { loadPromptRecipes, type RecipeLoadResult } from "./recipe-loader";

function linesForRecipeLoad(loadResult: RecipeLoadResult): string[] {
  const commandMap = buildRecipeCommandMap(loadResult);
  const lines: string[] = [];
  lines.push("# Prompt Workbench recipes");
  lines.push("");
  lines.push("## Search directories");
  if (loadResult.searchDirs.length === 0) lines.push("- none");
  for (const dir of loadResult.searchDirs) lines.push(`- ${dir.dir} (source=${dir.source}, scope=${dir.scope}, precedence=${dir.precedence})`);
  lines.push("");
  lines.push("## Loaded recipes");
  if (loadResult.loaded.length === 0) lines.push("- none");
  for (const loaded of loadResult.loaded) {
    const final = loadResult.recipes.get(loaded.recipe.id) === loaded ? "active" : "overridden";
    const command = loaded.recipe.command?.enabled ? (loaded.recipe.command.name ?? `prompt:${loaded.recipe.id}`) : "disabled";
    lines.push(`- ${loaded.recipe.id} (${final}) — ${loaded.recipe.label}; command=${command}; source=${loaded.source.scope}:${loaded.source.path ?? loaded.source.uri ?? "unknown"}`);
  }
  lines.push("");
  lines.push("## Diagnostics");
  if (loadResult.diagnostics.length === 0 && commandMap.diagnostics.length === 0) lines.push("- none");
  for (const diagnostic of loadResult.diagnostics) lines.push(`- ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  for (const diagnostic of commandMap.diagnostics) lines.push(`- ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  lines.push("");
  lines.push("## Command map");
  if (commandMap.entries.length === 0) lines.push("- no generated recipe commands");
  for (const entry of commandMap.entries) lines.push(`- /${entry.commandName} → ${entry.loaded.recipe.id}`);
  lines.push("");
  lines.push("## Target profiles");
  for (const profile of listPromptTargetProfiles()) lines.push(`- ${profile.id} — ${profile.label}; inert=${profile.inert}; maxBytes=${profile.maxPromptBytes ?? "n/a"}`);
  lines.push("");
  lines.push("Recipes are data-only. Reload/doctor/import flows do not execute downstream work.");
  return lines;
}

export function renderRecipesDoctor(loadResult: RecipeLoadResult): string {
  return linesForRecipeLoad(loadResult).join("\n");
}

export async function showRecipesDoctor(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext, currentLoadResult?: RecipeLoadResult): Promise<RecipeLoadResult> {
  const parts = args.split(/\s+/).filter(Boolean);
  const wantsReload = parts.includes("reload") || parts.includes("doctor") || !currentLoadResult;
  const loadResult = wantsReload ? await loadPromptRecipes(process.cwd()) : currentLoadResult!;
  const output = renderRecipesDoctor(loadResult);
  if (ctx.hasUI) ctx.ui.notify(output, "info");
  else await pi.sendMessage({ customType: "prompt-workbench:recipes", content: output, display: true, details: { recipeCount: loadResult.recipes.size, diagnosticCount: loadResult.diagnostics.length } }, { triggerTurn: false });
  return loadResult;
}

export function getPromptWorkbenchCompletionItems(loadResult: RecipeLoadResult): string[] {
  return [
    ...[...loadResult.recipes.keys()],
    ...listPromptTargetProfiles().map(profile => profile.id),
    "artifact-json",
    "handoff-envelope-json",
    "--include-raw-capture",
    "--include-context-excerpts",
    "doctor",
    "reload",
    "import",
  ];
}
