import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { loadPromptRecipes } from "../recipe-loader";
import { getRecipeSearchDirs, splitRecipePathList } from "../recipe-paths";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-recipes-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function recipe(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: "prompt.recipe.v1",
    assetType: "recipe",
    id,
    label: `${id} label`,
    description: `${id} description`,
    improvementGuidance: `Improve ${id}.`,
    ...extra,
  };
}

async function writeJsonRecipe(dir: string, name: string, value: unknown): Promise<string> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, name);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}

async function writeText(dir: string, name: string, value: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, name);
  await writeFile(path, value);
  return path;
}

describe("prompt workbench recipe paths", () => {
  test("returns default dirs plus env and explicit paths in precedence order", async () => {
    const root = await tempRoot();
    const cwd = join(root, "project");
    const home = join(root, "home");
    const envA = join(root, "env-a");
    const envB = join(root, "env-b");
    const explicit = join(root, "explicit");

    const dirs = getRecipeSearchDirs(cwd, {
      homeDir: home,
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: `${envA}${delimiter}${envB}`,
      },
      recipePaths: [explicit],
    });

    expect(dirs.map(dir => dir.source)).toEqual(["xdg", "pi-global", "project", "env", "env", "explicit"]);
    expect(dirs.map(dir => dir.precedence)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(dirs.at(-1)?.dir).toBe(resolve(explicit));
  });

  test("splits configured recipe paths using the platform delimiter", async () => {
    const root = await tempRoot();
    expect(splitRecipePathList(`${join(root, "a")}${delimiter}${join(root, "b")}`, root)).toEqual([
      resolve(join(root, "a")),
      resolve(join(root, "b")),
    ]);
  });
});

describe("prompt workbench recipe loader", () => {
  test("returns an empty map when no recipe dirs exist", async () => {
    const root = await tempRoot();
    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: { XDG_CONFIG_HOME: join(root, "xdg") },
    });

    expect(result.recipes.size).toBe(0);
    expect(result.loaded).toHaveLength(0);
    expect(result.diagnostics).toEqual([]);
  });

  test("loads valid JSON recipes and records source metadata", async () => {
    const root = await tempRoot();
    const xdgRecipeDir = join(root, "xdg", "pi", "prompt-workbench", "recipes");
    const recipePath = await writeJsonRecipe(xdgRecipeDir, "json.recipe.json", recipe("json-recipe"));
    await writeText(xdgRecipeDir, "ignored.txt", "not a recipe");

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: { XDG_CONFIG_HOME: join(root, "xdg") },
    });

    const loaded = result.recipes.get("json-recipe");
    expect(result.recipes.size).toBe(1);
    expect(loaded?.recipe.label).toBe("json-recipe label");
    expect(loaded?.source.scope).toBe("global");
    expect(loaded?.source.path).toBe(resolve(recipePath));
    expect(loaded?.source.uri).toStartWith("file:");
    expect(loaded?.source.sha256).toHaveLength(64);
  });

  test("loads valid YAML recipes in Prompt Workbench without shared YAML parsing", async () => {
    const root = await tempRoot();
    const projectRecipeDir = join(root, "project", ".pi", "prompt-workbench", "recipes");
    await writeText(projectRecipeDir, "yaml.recipe.yaml", `
schemaVersion: prompt.recipe.v1
assetType: recipe
id: yaml-recipe
label: YAML Recipe
description: Loaded from YAML
command:
  enabled: true
defaults:
  verbosity: detailed
improvementGuidance: Improve from YAML.
`);

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: { XDG_CONFIG_HOME: join(root, "xdg") },
    });

    const loaded = result.recipes.get("yaml-recipe");
    expect(loaded?.recipe.command?.name).toBe("prompt:yaml-recipe");
    expect(loaded?.recipe.defaults).toEqual({ verbosity: "detailed" });
    expect(loaded?.source.scope).toBe("project");
  });

  test("reports parse diagnostics and skips invalid recipe files", async () => {
    const root = await tempRoot();
    const envRecipeDir = join(root, "env-recipes");
    await writeText(envRecipeDir, "bad.recipe.json", "{ bad json");

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: envRecipeDir,
      },
    });

    expect(result.recipes.size).toBe(0);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-recipe-json")).toBe(true);
  });

  test("reports shared validation errors and skips invalid recipes", async () => {
    const root = await tempRoot();
    const envRecipeDir = join(root, "env-recipes");
    await writeJsonRecipe(envRecipeDir, "invalid.recipe.json", {
      schemaVersion: "prompt.recipe.v1",
      id: "missing-required-fields",
    });

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: envRecipeDir,
      },
    });

    expect(result.recipes.size).toBe(0);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-recipe" && diagnostic.fieldPath === "$.label")).toBe(true);
  });

  test("propagates legacy schema warnings while loading normalized recipes", async () => {
    const root = await tempRoot();
    const envRecipeDir = join(root, "env-recipes");
    await writeJsonRecipe(envRecipeDir, "legacy.recipe.json", recipe("legacy", { schemaVersion: "prompt-workbench.recipe.v1" }));

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: envRecipeDir,
      },
    });

    expect(result.recipes.get("legacy")?.recipe.schemaVersion).toBe("prompt.recipe.v1");
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "recipe-validation-warning" && diagnostic.fieldPath === "$.schemaVersion")).toBe(true);
  });

  test("higher-precedence recipe paths override lower-precedence recipe IDs", async () => {
    const root = await tempRoot();
    const cwd = join(root, "project");
    const xdgRecipeDir = join(root, "xdg", "pi", "prompt-workbench", "recipes");
    const projectRecipeDir = join(cwd, ".pi", "prompt-workbench", "recipes");
    const envRecipeDir = join(root, "env-recipes");

    await writeJsonRecipe(xdgRecipeDir, "same.recipe.json", recipe("same", { label: "XDG" }));
    await writeJsonRecipe(projectRecipeDir, "same.recipe.json", recipe("same", { label: "Project" }));
    await writeJsonRecipe(envRecipeDir, "same.recipe.json", recipe("same", { label: "Env" }));

    const result = await loadPromptRecipes(cwd, {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: envRecipeDir,
      },
    });

    expect(result.recipes.get("same")?.recipe.label).toBe("Env");
    expect(result.diagnostics.filter(diagnostic => diagnostic.code === "recipe-overridden")).toHaveLength(2);
  });

  test("warns for recipe defaults Prompt Workbench will ignore", async () => {
    const root = await tempRoot();
    const envRecipeDir = join(root, "env-recipes");
    await writeJsonRecipe(envRecipeDir, "defaults.recipe.json", recipe("defaults", {
      defaults: {
        verbosity: "extreme",
        tone: "direct",
        unknownOption: true,
      },
    }));

    const result = await loadPromptRecipes(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_RECIPE_PATHS: envRecipeDir,
      },
    });

    expect(result.recipes.has("defaults")).toBe(true);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-default-option-value" && diagnostic.fieldPath === "$.defaults.verbosity")).toBe(true);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "unknown-default-option" && diagnostic.fieldPath === "$.defaults.unknownOption")).toBe(true);
  });
});
