import { copyFile, mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { listPromptTargetProfiles } from "@oneopane/shared/prompt";
import { buildRecipeCommandMap } from "./recipe-commands";
import { loadPromptRecipes, type RecipeLoadResult } from "./recipe-loader";

export type PromptWorkbenchRecipeProvenanceCategory = "package/resource" | "template-derived" | "project" | "env" | "explicit" | "user-global";

export function recipeProvenanceCategory(source: { source?: string; scope?: string; path?: string; uri?: string }): PromptWorkbenchRecipeProvenanceCategory {
  if (source.source === "explicit") return "explicit";
  if (source.source === "env") return "env";
  if (source.source === "project" || source.scope === "project") return "project";
  if (source.source === "template" || source.uri?.startsWith("prompt-template:")) return "template-derived";
  if (source.source === "package" || source.source === "resource" || source.uri?.startsWith("pi-resource:")) return "package/resource";
  return "user-global";
}

function linesForRecipeLoad(loadResult: RecipeLoadResult): string[] {
  const commandMap = buildRecipeCommandMap(loadResult);
  const lines: string[] = [];
  lines.push("# Prompt Workbench recipes");
  lines.push("");
  lines.push("## Search directories");
  if (loadResult.searchDirs.length === 0) lines.push("- none");
  for (const dir of loadResult.searchDirs) lines.push(`- ${dir.dir}\n  - source: ${dir.source}\n  - category: ${recipeProvenanceCategory(dir)}\n  - scope: ${dir.scope}\n  - precedence: ${dir.precedence}`);
  lines.push("");
  lines.push("## Loaded recipes");
  if (loadResult.loaded.length === 0) lines.push("- none");
  for (const loaded of loadResult.loaded) {
    const final = loadResult.recipes.get(loaded.recipe.id) === loaded ? "active" : "overridden";
    const command = loaded.recipe.command?.enabled ? (loaded.recipe.command.name ?? `prompt:${loaded.recipe.id}`) : "disabled";
    lines.push(`- ${loaded.recipe.id} (${final}) — ${loaded.recipe.label}\n  - command: ${command}\n  - source: ${loaded.source.scope}:${loaded.source.path ?? loaded.source.uri ?? "unknown"}\n  - provenance: ${recipeProvenanceCategory(loaded.source as any)}\n  - target: ${loaded.recipe.target?.defaultProfile ?? "generic.prompt.v1"}`);
  }
  lines.push("");
  lines.push("## Diagnostics");
  if (loadResult.diagnostics.length === 0 && commandMap.diagnostics.length === 0) lines.push("- none");
  for (const diagnostic of loadResult.diagnostics) lines.push(`- ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  for (const diagnostic of commandMap.diagnostics) lines.push(`- ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  lines.push("");
  lines.push("## Command map");
  if (commandMap.entries.length === 0) lines.push("- no generated recipe commands");
  for (const entry of commandMap.entries) lines.push(`- /${entry.commandName} → ${entry.loaded.recipe.id}${entry.commandName.startsWith("prompt:") ? "" : " [invalid namespace]"}`);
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

function commandParts(args: string): string[] {
  return args.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(part => part.replace(/^(["'])(.*)\1$/, "$2")) ?? [];
}

export async function importPromptRecipeFile(sourcePath: string, cwd: string, targetDir = resolve(cwd, ".pi", "prompt-workbench", "recipes")): Promise<string> {
  const source = resolve(cwd, sourcePath);
  await mkdir(targetDir, { recursive: true });
  const target = join(targetDir, basename(source));
  await copyFile(source, target);
  return target;
}

async function importRecipeFile(parts: string[], cwd: string): Promise<string> {
  const sourcePath = parts.find((part, index) => index > 0 && !part.startsWith("-"));
  if (!sourcePath) throw new Error("/prompt:recipes import requires a recipe file path");
  return importPromptRecipeFile(sourcePath, cwd);
}

export async function showRecipesDoctor(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext, currentLoadResult?: RecipeLoadResult): Promise<RecipeLoadResult> {
  const parts = commandParts(args);
  const action = parts[0];
  let importPath: string | undefined;
  if (action === "import") importPath = await importRecipeFile(parts, process.cwd());
  const wantsReload = parts.includes("reload") || parts.includes("doctor") || action === "import" || !currentLoadResult;
  const loadResult = wantsReload ? await loadPromptRecipes(process.cwd()) : currentLoadResult!;
  const output = [
    importPath ? `Imported recipe data file to ${importPath}. No downstream work was executed.` : "",
    renderRecipesDoctor(loadResult),
  ].filter(Boolean).join("\n\n");
  if (ctx.hasUI) ctx.ui.notify(output, "info");
  else await pi.sendMessage({ customType: "prompt-workbench:recipes", content: output, display: true, details: { recipeCount: loadResult.recipes.size, diagnosticCount: loadResult.diagnostics.length, importedPath: importPath, executionAllowed: false } }, { triggerTurn: false });
  return loadResult;
}

export function getPromptWorkbenchCompletionItems(loadResult: RecipeLoadResult): string[] {
  return [
    ...[...loadResult.recipes.keys()],
    ...listPromptTargetProfiles().map(profile => profile.id),
    "artifact-json",
    "handoff-envelope-json",
    "prompt-markdown",
    "pi-command-markdown",
    "context-command-spec",
    "--format",
    "--output",
    "--output-dir",
    "--title",
    "--description",
    "--command-name",
    "--argument-hint",
    "--include-raw-capture",
    "--include-context-excerpts",
    "--include-inline-text",
    "--include-session-context",
    "--include-sensitive-context",
    "--file-slice",
    "--context-file-slice",
    "--no-context",
    "--overwrite",
    "--suffix-on-collision",
    "--allow-absolute-output",
    "--patch",
    "accepted",
    "rejected",
    "manual-edited",
    "downstream-success",
    "downstream-failure",
    "doctor",
    "reload",
    "import",
  ];
}

export function getPromptWorkbenchArgumentCompletions(prefix: string, loadResult: RecipeLoadResult): Array<{ value: string; label: string; description?: string }> | null {
  const parts = commandParts(prefix);
  const current = prefix.endsWith(" ") ? "" : parts[parts.length - 1] ?? "";
  const matches = getPromptWorkbenchCompletionItems(loadResult)
    .filter(item => item.startsWith(current))
    .map(item => ({ value: item, label: item, description: item.startsWith("--") ? "Prompt Workbench flag" : "Prompt Workbench item" }));
  return matches.length ? matches : null;
}
