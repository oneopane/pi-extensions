import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

type YamlModule = { parse: (source: string) => unknown };

export type RecipeFileKind = "json" | "yaml";

export interface RecipeFileParseDiagnostic {
  severity: "error";
  code: "unsupported-recipe-extension" | "invalid-recipe-json" | "invalid-recipe-yaml";
  message: string;
  path?: string;
}

export interface RecipeFileParseResult {
  value?: unknown;
  diagnostics: RecipeFileParseDiagnostic[];
}

let yamlModule: YamlModule | undefined;
let yamlLoadAttempted = false;

export function isRecipeFileName(name: string): boolean {
  return /\.recipe\.(?:json|ya?ml)$/i.test(name);
}

export function getRecipeFileKind(path: string): RecipeFileKind | undefined {
  const lower = path.toLowerCase();
  if (lower.endsWith(".recipe.json")) return "json";
  if (lower.endsWith(".recipe.yaml") || lower.endsWith(".recipe.yml")) return "yaml";
  return undefined;
}

export function parseRecipeFileContent(content: string, sourcePath: string): RecipeFileParseResult {
  const kind = getRecipeFileKind(sourcePath);
  if (kind === "json") return parseJsonRecipe(content, sourcePath);
  if (kind === "yaml") return parseYamlRecipe(content, sourcePath);
  return {
    diagnostics: [{
      severity: "error",
      code: "unsupported-recipe-extension",
      message: `Recipe file ${sourcePath} must end with .recipe.json, .recipe.yaml, or .recipe.yml`,
      path: sourcePath,
    }],
  };
}

function parseJsonRecipe(content: string, sourcePath: string): RecipeFileParseResult {
  try {
    return { value: JSON.parse(content), diagnostics: [] };
  } catch (error) {
    return {
      diagnostics: [{
        severity: "error",
        code: "invalid-recipe-json",
        message: `Recipe JSON could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
        path: sourcePath,
      }],
    };
  }
}

function parseYamlRecipe(content: string, sourcePath: string): RecipeFileParseResult {
  const yaml = loadYamlModule();
  try {
    return { value: yaml ? yaml.parse(content) : parseSimpleYaml(content), diagnostics: [] };
  } catch (error) {
    return {
      diagnostics: [{
        severity: "error",
        code: "invalid-recipe-yaml",
        message: `Recipe YAML could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
        path: sourcePath,
      }],
    };
  }
}

function loadYamlModule(): YamlModule | undefined {
  if (yamlLoadAttempted) return yamlModule;
  yamlLoadAttempted = true;
  const requireFromHere = createRequire(__filename);
  const loaders = [
    () => requireFromHere("yaml") as YamlModule,
    () => {
      const cli = process.argv[1];
      if (!cli) throw new Error("No CLI path");
      return createRequire(cli)("yaml") as YamlModule;
    },
    () => {
      const candidates = [
        "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/yaml",
        "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/yaml",
      ];
      const found = candidates.find(candidate => existsSync(candidate) || existsSync(join(dirname(candidate), "yaml")));
      if (!found) throw new Error("No bundled yaml package found");
      return requireFromHere(found) as YamlModule;
    },
  ];

  for (const load of loaders) {
    try {
      const loaded = load();
      if (typeof loaded.parse === "function") {
        yamlModule = loaded;
        return yamlModule;
      }
    } catch {
      // Try the next resolver. If all fail, fall back to the small parser below.
    }
  }
  return undefined;
}

function coerceScalar(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed.replace(/^["']|["']$/g, "");
}

/**
 * Minimal fallback for simple recipe YAML when the optional transitive yaml package is unavailable.
 * It intentionally supports only top-level scalars, one-level maps, and string/scalar arrays.
 */
function parseSimpleYaml(source: string): Record<string, unknown> {
  const root: Record<string, any> = {};
  const lines = source.replace(/\t/g, "  ").split(/\r?\n/);
  let currentObjectKey: string | undefined;
  let currentArrayKey: string | undefined;

  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const indent = raw.match(/^ */)?.[0].length ?? 0;
    const line = raw.trim();

    if (indent === 0) {
      currentObjectKey = undefined;
      currentArrayKey = undefined;
      const match = line.match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
      if (!match) continue;
      const key = match[1]!;
      const value = match[2] ?? "";
      if (value === "") {
        root[key] = [];
        currentArrayKey = key;
        currentObjectKey = key;
      } else {
        root[key] = coerceScalar(value);
      }
      continue;
    }

    if (currentArrayKey && line.startsWith("- ")) {
      if (!Array.isArray(root[currentArrayKey])) root[currentArrayKey] = [];
      root[currentArrayKey].push(coerceScalar(line.slice(2)));
      continue;
    }

    if (currentObjectKey) {
      if (Array.isArray(root[currentObjectKey]) && root[currentObjectKey].length === 0) root[currentObjectKey] = {};
      const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (match) root[currentObjectKey][match[1]!] = coerceScalar(match[2] ?? "");
    }
  }

  // Make empty top-level containers objects unless their key commonly denotes an array.
  for (const [key, value] of Object.entries(root)) {
    if (Array.isArray(value) && value.length === 0 && !key.endsWith("s") && key !== "tags" && key !== "selectionHints") root[key] = {};
  }
  return root;
}
