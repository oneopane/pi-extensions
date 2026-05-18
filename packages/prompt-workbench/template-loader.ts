import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { PromptTemplate } from "./types";
import { parsePromptTemplate } from "./template-parser";

const thisDir = __dirname;

async function loadDirectory(dir: string): Promise<PromptTemplate[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const templates: PromptTemplate[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const file = join(dir, entry.name);
    const content = await readFile(file, "utf8");
    templates.push(parsePromptTemplate(content, file));
  }
  return templates;
}

export function getTemplateSearchDirs(cwd: string): string[] {
  return [
    join(thisDir, "templates", "builtin"),
    join(homedir(), ".pi", "agent", "prompt-workbench", "templates"),
    resolve(cwd, ".pi", "prompt-workbench", "templates"),
  ];
}

export async function loadPromptTemplates(cwd: string): Promise<Map<string, PromptTemplate>> {
  const merged = new Map<string, PromptTemplate>();
  for (const dir of getTemplateSearchDirs(cwd)) {
    for (const template of await loadDirectory(dir)) {
      merged.set(template.id, template);
    }
  }
  return merged;
}

export function requireTemplate(templates: Map<string, PromptTemplate>, id: string): PromptTemplate {
  const template = templates.get(id);
  if (!template) {
    const available = [...templates.keys()].sort().join(", ");
    throw new Error(`Prompt template '${id}' was not found. Available templates: ${available || "none"}`);
  }
  return template;
}
