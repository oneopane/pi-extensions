import { describe, expect, test } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRecipeCommandMap } from "../recipe-commands";
import { loadPromptRecipes } from "../recipe-loader";

const testDir = dirname(fileURLToPath(import.meta.url));
const recipePackDir = resolve(testDir, "..", "recipe-packs", "current-presets");

const EXPECTED_RECIPE_IDS = [
  "acceptance-criteria",
  "coding-agent-request",
  "concise-instruction",
  "design-architecture-request",
  "dictation-cleanup",
  "first-principles-analysis",
  "prd",
  "questions-assumptions",
  "read-only-investigation",
].sort();

const EXPECTED_RECIPE_COMMANDS = [
  "prompt:agent",
  "prompt:analyze",
  "prompt:concise",
  "prompt:criteria",
  "prompt:design",
  "prompt:dictation",
  "prompt:investigate",
  "prompt:prd",
  "prompt:questions",
].sort();

function loadCurrentPresetRecipePack() {
  return loadPromptRecipes(resolve(testDir, ".."), {
    searchDirs: [{ dir: recipePackDir, scope: "env", source: "explicit", precedence: 0 }],
  });
}

describe("current preset recipe pack", () => {
  test("loads recipes for every current preset template replacement", async () => {
    const result = await loadCurrentPresetRecipePack();

    expect(result.diagnostics).toEqual([]);
    expect([...result.recipes.keys()].sort()).toEqual(EXPECTED_RECIPE_IDS);

    for (const recipeId of EXPECTED_RECIPE_IDS) {
      const loaded = result.recipes.get(recipeId);
      expect(loaded?.recipe.schemaVersion).toBe("prompt.recipe.v1");
      expect(loaded?.recipe.assetType).toBe("recipe");
      expect(loaded?.recipe.improvementGuidance?.trim()).toBeTruthy();
      expect(loaded?.source.path).toEndWith(`${recipeId}.recipe.yaml`);
      expect(loaded?.source.sha256).toHaveLength(64);
    }
  });

  test("recipe command metadata covers current domain preset commands", async () => {
    const result = await loadCurrentPresetRecipePack();
    const commandMap = buildRecipeCommandMap(result);

    expect(commandMap.diagnostics).toEqual([]);
    expect(commandMap.entries.map(entry => entry.commandName).sort()).toEqual(EXPECTED_RECIPE_COMMANDS);
    expect(commandMap.entries.some(entry => entry.commandName === "prompt:improve")).toBe(false);
  });
});
