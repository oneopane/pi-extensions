import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import promptWorkbenchExtension from "../index";
import { PROMPT_PRESET_COMMANDS } from "../command-map";
import { fakePi, withEnv } from "../../../test/helpers";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-extension-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("prompt workbench extension registration", () => {
  test("registers prompt commands and does not expose removed clarify commands", async () => {
    const { pi, commands } = fakePi();
    await promptWorkbenchExtension(pi as any);

    for (const commandName of PROMPT_PRESET_COMMANDS) {
      expect(commands[commandName]).toBeDefined();
      expect(commands[commandName].description).toContain(commandName === "prompt:improve" ? "Improve rough notes" : "Improve rough notes using");
      expect(typeof commands[commandName].handler).toBe("function");
    }

    expect(commands["prompt:workbench"]?.description).toContain("Open the prompt workbench");
    expect(commands["prompt:refine"]?.description).toContain("correction note");
    expect(Object.keys(commands).filter(name => name.startsWith("clarify:"))).toEqual([]);
  });

  test("uses installed recipe metadata for preset commands while registering non-conflicting recipe commands", async () => {
    const root = await tempRoot();
    const recipeDir = join(root, "recipes");
    await mkdir(recipeDir, { recursive: true });
    await writeFile(join(recipeDir, "phase-eight.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "phase-eight",
      label: "Phase Eight",
      description: "Recipe command registration test",
      command: { enabled: true, name: "prompt:phase-eight", description: "Prepare a phase-eight prompt" },
      improvementGuidance: "Improve phase-eight notes.",
    }, null, 2)}\n`);
    await writeFile(join(recipeDir, "colliding.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "colliding",
      label: "Colliding",
      description: "Should not replace hardcoded PRD command",
      command: { enabled: true, name: "prompt:prd", description: "Prepare PRD via installed recipe" },
      improvementGuidance: "Improve colliding notes.",
    }, null, 2)}\n`);

    const { pi, commands } = fakePi();
    await withEnv({ PROMPT_WORKBENCH_RECIPE_PATHS: recipeDir, XDG_CONFIG_HOME: join(root, "xdg") }, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(commands["prompt:phase-eight"]?.description).toBe("Prepare a phase-eight prompt");
    expect(commands["prompt:prd"]?.description).toBe("Prepare PRD via installed recipe");
    expect(commands["prompt:improve"]?.description).toBe("Improve rough notes into a strong prompt");
  });
});
