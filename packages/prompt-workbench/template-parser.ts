import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ImproveOptions, PromptTemplate } from "./types";

type YamlModule = { parse: (source: string) => unknown };

let yamlModule: YamlModule | undefined;

function loadYamlModule(): YamlModule | undefined {
  if (yamlModule) return yamlModule;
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
      const found = candidates.find((candidate) => existsSync(candidate) || existsSync(join(dirname(candidate), "yaml")));
      if (!found) throw new Error("No bundled yaml package found");
      return requireFromHere(found) as YamlModule;
    },
  ];
  for (const load of loaders) {
    try {
      yamlModule = load();
      if (typeof yamlModule.parse === "function") return yamlModule;
    } catch {
      // Try next resolver.
    }
  }
  return undefined;
}

function coerceScalar(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed.replace(/^['"]|['"]$/g, "");
}

const OPTION_VALUES: Record<keyof ImproveOptions, readonly unknown[]> = {
  outputStructure: ["structured-sections", "concise-paragraph", "checklist", "questions-only"],
  verbosity: ["concise", "balanced", "detailed"],
  tone: ["direct", "collaborative", "strict", "neutral"],
  assumptionsPolicy: ["include", "omit", "only-if-needed"],
  questionsPolicy: ["include-in-output", "omit", "max-3", "max-5"],
  acceptanceCriteria: ["none", "add-if-useful", "required"],
  contextPolicy: ["raw-only", "raw-plus-session-tail", "custom"],
  finalPromptBehavior: ["replace-editor", "copy-only"],
  preserveUserVoice: [true, false],
  resolveContradictions: [true, false],
  latestNoteWins: [true, false],
};

function parseSimpleFrontmatter(yaml: string): Record<string, any> {
  const root: Record<string, any> = {};
  const lines = yaml.replace(/\t/g, "  ").split(/\r?\n/);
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
        // The templates only need nested maps and string arrays.
        root[key] = key === "selectionHints" ? [] : {};
        currentArrayKey = Array.isArray(root[key]) ? key : undefined;
        currentObjectKey = !Array.isArray(root[key]) ? key : undefined;
      } else {
        root[key] = coerceScalar(value);
      }
      continue;
    }

    if (currentArrayKey && line.startsWith("- ")) {
      root[currentArrayKey].push(coerceScalar(line.slice(2)));
      continue;
    }

    if (currentObjectKey) {
      const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (match) root[currentObjectKey][match[1]!] = coerceScalar(match[2] ?? "");
    }
  }

  return root;
}

function validateDefaultOptions(value: unknown, sourcePath: string): Partial<ImproveOptions> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Template ${sourcePath} defaultOptions must be a map`);
  }
  const options = value as Record<string, unknown>;
  for (const [key, optionValue] of Object.entries(options)) {
    if (!(key in OPTION_VALUES)) throw new Error(`Template ${sourcePath} defaultOptions contains unknown option '${key}'`);
    const allowed = OPTION_VALUES[key as keyof ImproveOptions];
    if (!allowed.includes(optionValue)) {
      throw new Error(`Template ${sourcePath} defaultOptions.${key} has invalid value '${String(optionValue)}'`);
    }
  }
  return options as Partial<ImproveOptions>;
}

function parseFrontmatter(yaml: string, sourcePath: string): Record<string, unknown> {
  const yamlParser = loadYamlModule();
  if (yamlParser) {
    const parsed = yamlParser.parse(yaml);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Template ${sourcePath} frontmatter must be a YAML mapping`);
    }
    return parsed as Record<string, unknown>;
  }
  return parseSimpleFrontmatter(yaml);
}

export function parsePromptTemplate(markdown: string, sourcePath: string): PromptTemplate {
  const match = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
  if (!match) throw new Error(`Template ${sourcePath} is missing YAML frontmatter`);

  const meta = parseFrontmatter(match[1]!, sourcePath);
  const body = (match[2] ?? "").trim();
  const missing = ["id", "label", "description"].filter((key) => typeof meta[key] !== "string" || !meta[key].trim());
  if (missing.length > 0) throw new Error(`Template ${sourcePath} missing required field(s): ${missing.join(", ")}`);
  if (!body) throw new Error(`Template ${sourcePath} has an empty body`);

  const id = String(meta.id).trim();
  const label = String(meta.label).trim();
  const description = String(meta.description).trim();

  return {
    id,
    label,
    description,
    defaultOptions: validateDefaultOptions(meta.defaultOptions, sourcePath),
    selectionHints: Array.isArray(meta.selectionHints) ? meta.selectionHints.map(String) : [],
    body,
    sourcePath,
  };
}
