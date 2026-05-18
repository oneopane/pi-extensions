// COMPAT/LEGACY: Markdown Pi-native agent definition import.
// Core runtime paths should use the typed registry/revision source store instead.
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, parse, resolve } from "node:path";
import { createHash } from "node:crypto";
import { now } from "./store";

export interface AgentDefinitionSnapshot { name: string; role: string; sourcePath: string; sourceScope: "global" | "project"; checksum: string; importedAt: string; syncPolicy: "snapshot"; frontmatter: Record<string, unknown>; systemPrompt: string }

function parseFrontmatter(raw: string): { data: Record<string, unknown>; body: string } {
  if (!raw.startsWith("---\n")) return { data: {}, body: raw.trim() };
  const end = raw.indexOf("\n---", 4);
  if (end < 0) return { data: {}, body: raw.trim() };
  const fm = raw.slice(4, end).trim();
  const body = raw.slice(end + 4).trim();
  const data: Record<string, unknown> = {};
  for (const line of fm.split("\n")) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    const v = m[2].trim();
    data[m[1]] = v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) ? Number(v) : v.replace(/^['\"]|['\"]$/g, "");
  }
  return { data, body };
}

async function discoverDir(dir: string, scope: "global" | "project"): Promise<Map<string, AgentDefinitionSnapshot>> {
  const out = new Map<string, AgentDefinitionSnapshot>();
  if (!existsSync(dir)) return out;
  for (const file of await readdir(dir)) {
    if (!file.endsWith(".md")) continue;
    const sourcePath = resolve(dir, file);
    const raw = await readFile(sourcePath, "utf8");
    const { data, body } = parseFrontmatter(raw);
    const name = String(data.name ?? basename(file, ".md"));
    const role = String(data.role ?? name);
    out.set(name, { name, role, sourcePath, sourceScope: scope, checksum: createHash("sha256").update(raw).digest("hex"), importedAt: now(), syncPolicy: "snapshot", frontmatter: data, systemPrompt: body });
  }
  return out;
}

function nearestProjectAgentsDir(cwd: string): string {
  let current = resolve(cwd);
  while (true) {
    const candidate = join(current, ".pi/agents");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current || current === parse(current).root) return join(resolve(cwd), ".pi/agents");
    current = parent;
  }
}

export async function discoverAgentDefinitions(cwd = process.cwd(), home = process.env.HOME ?? ""): Promise<AgentDefinitionSnapshot[]> {
  const global = await discoverDir(join(home, ".pi/agent/agents"), "global");
  const project = await discoverDir(nearestProjectAgentsDir(cwd), "project");
  return [...new Map([...global, ...project]).values()];
}
