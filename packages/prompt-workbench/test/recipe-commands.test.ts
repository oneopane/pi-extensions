import { describe, expect, test } from "bun:test";
import type { PromptRecipe } from "@oneopane/shared/prompt";
import { buildRecipeCommandMap, CORE_PROMPT_COMMANDS, registerRecipeCommands } from "../recipe-commands";
import type { LoadedPromptRecipe, RecipeLoadResult } from "../recipe-loader";
import { fakePi } from "../../../test/helpers";

function recipe(id: string, command: PromptRecipe["command"]): PromptRecipe {
  return {
    schemaVersion: "prompt.recipe.v1",
    assetType: "recipe",
    id,
    label: `${id} label`,
    description: `${id} description`,
    command,
    improvementGuidance: `Improve ${id}.`,
  };
}

function loaded(recipe: PromptRecipe, index: number): LoadedPromptRecipe {
  return {
    recipe,
    source: {
      scope: "env",
      path: `/tmp/recipes/${index}-${recipe.id}.recipe.json`,
      uri: `file:///tmp/recipes/${index}-${recipe.id}.recipe.json`,
      sha256: String(index).padStart(64, "0"),
    },
    issues: [],
  };
}

function loadResult(items: LoadedPromptRecipe[]): RecipeLoadResult {
  const recipes = new Map<string, LoadedPromptRecipe>();
  for (const item of items) recipes.set(item.recipe.id, item);
  return { recipes, loaded: items, diagnostics: [], searchDirs: [] };
}

describe("prompt workbench recipe command registration", () => {
  test("builds generated command entries for enabled prompt namespace recipes", () => {
    const item = loaded(recipe("custom", { enabled: true, name: "prompt:custom", description: "Custom prompt recipe" }), 1);
    const result = buildRecipeCommandMap(loadResult([item]));

    expect(result.entries.map(entry => entry.commandName)).toEqual(["prompt:custom"]);
    expect(result.entries[0]?.description).toBe("Custom prompt recipe");
    expect(result.diagnostics).toEqual([]);
  });

  test("skips reserved and occupied commands during parallel migration", () => {
    const reserved = loaded(recipe("reserved", { enabled: true, name: CORE_PROMPT_COMMANDS[0] }), 1);
    const occupied = loaded(recipe("occupied", { enabled: true, name: "prompt:prd" }), 2);
    const result = buildRecipeCommandMap(loadResult([reserved, occupied]), { occupiedCommands: ["prompt:prd"] });

    expect(result.entries).toEqual([]);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([
      "recipe-command-reserved",
      "recipe-command-occupied",
    ]);
  });

  test("uses higher-precedence loaded recipe when two recipes define the same generated command", () => {
    const lower = loaded(recipe("lower", { enabled: true, name: "prompt:same" }), 1);
    const higher = loaded(recipe("higher", { enabled: true, name: "prompt:same" }), 2);
    const result = buildRecipeCommandMap(loadResult([lower, higher]));

    expect(result.entries.map(entry => `${entry.commandName}:${entry.loaded.recipe.id}`)).toEqual(["prompt:same:higher"]);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual(["recipe-command-duplicate"]);
  });

  test("skips commands outside the prompt namespace by default", () => {
    const item = loaded(recipe("outside", { enabled: true, name: "not-prompt:outside" }), 1);
    const result = buildRecipeCommandMap(loadResult([item]));

    expect(result.entries).toEqual([]);
    expect(result.diagnostics[0]?.code).toBe("recipe-command-invalid-namespace");
  });

  test("registers generated command handlers without overwriting occupied commands", async () => {
    const generated = loaded(recipe("generated", { enabled: true, name: "prompt:generated" }), 1);
    const occupied = loaded(recipe("occupied", { enabled: true, name: "prompt:prd" }), 2);
    const { pi, commands } = fakePi();
    const calls: string[] = [];

    const result = registerRecipeCommands(
      pi as any,
      loadResult([generated, occupied]),
      (entry) => async (args) => { calls.push(`${entry.commandName}:${args}`); },
      { occupiedCommands: ["prompt:prd"] },
    );

    expect(commands["prompt:generated"]?.description).toBe("generated description");
    expect(commands["prompt:prd"]).toBeUndefined();
    expect(result.entries).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("recipe-command-occupied");

    await commands["prompt:generated"].handler("rough notes", {});
    expect(calls).toEqual(["prompt:generated:rough notes"]);
  });
});
