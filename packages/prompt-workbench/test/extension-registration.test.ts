import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import promptWorkbenchExtension from "../index";
import { fakePi, withEnv } from "../../../test/helpers";

const CORE_COMMANDS = ["prompt:export", "prompt:feedback", "prompt:improve", "prompt:recipes", "prompt:refine", "prompt:workbench"];

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-extension-"));
  tempRoots.push(root);
  return root;
}

async function withIsolatedRecipeEnv<T>(root: string, recipePaths: string | undefined, fn: () => T | Promise<T>): Promise<T> {
  return withEnv({
    HOME: join(root, "home"),
    XDG_CONFIG_HOME: join(root, "xdg"),
    PROMPT_WORKBENCH_RECIPE_PATHS: recipePaths,
  }, fn);
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("prompt workbench extension registration", () => {
  test("registers only core prompt commands when no external recipes are installed", async () => {
    const root = await tempRoot();
    const { pi, commands } = fakePi();

    await withIsolatedRecipeEnv(root, undefined, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(Object.keys(commands).sort()).toEqual(CORE_COMMANDS.sort());
    expect(commands["prompt:improve"]?.description).toBe("Improve rough notes into a strong prompt");
    expect(commands["prompt:workbench"]?.description).toContain("Open the prompt workbench");
    expect(commands["prompt:refine"]?.description).toContain("correction note");
    expect(Object.keys(commands).filter(name => name.startsWith("clarify:"))).toEqual([]);
  });

  test("registers external recipe commands beside core commands", async () => {
    const root = await tempRoot();
    const recipeDir = join(root, "recipes");
    await mkdir(recipeDir, { recursive: true });
    await writeFile(join(recipeDir, "phase-ten.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "phase-ten",
      label: "Phase Ten",
      description: "Recipe command registration test",
      command: { enabled: true, name: "prompt:phase-ten", description: "Prepare a phase-ten prompt" },
      improvementGuidance: "Improve phase-ten notes.",
    }, null, 2)}\n`);
    await writeFile(join(recipeDir, "prd.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "prd",
      label: "PRD",
      description: "External PRD recipe",
      command: { enabled: true, name: "prompt:prd", description: "Prepare PRD via installed recipe" },
      improvementGuidance: "Improve PRD notes.",
    }, null, 2)}\n`);

    const { pi, commands } = fakePi();
    await withIsolatedRecipeEnv(root, recipeDir, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(commands["prompt:phase-ten"]?.description).toBe("Prepare a phase-ten prompt");
    expect(commands["prompt:prd"]?.description).toBe("Prepare PRD via installed recipe");
    expect(commands["prompt:improve"]?.description).toBe("Improve rough notes into a strong prompt");
  });
});
