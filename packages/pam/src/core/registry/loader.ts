import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { MeshStore } from "../../store";
import { sha256File } from "../storage/storeCore";
import { validateDefaultExport } from "../../sdk/define";
import type { PamDefinition, TrustOrigin } from "../../sdk/types";

export type RegistryScope = "project" | "global" | "builtin";
export type RegistryDefinitionKind = "agent" | "prompt" | "policy";
export interface RegistryDiscoveryOptions { cwd?: string; globalRoot?: string; projectRoot?: string }
export interface RegistryFile { path: string; scope: RegistryScope; kind: RegistryDefinitionKind }
export interface LoadedRegistryDefinition<T extends PamDefinition = PamDefinition> { definition: T; sourcePath: string; sourceHash: string; scope: RegistryScope; kind: RegistryDefinitionKind; trustOrigin: TrustOrigin }

const AGENT_DIRS = ["agents", "prompts", "policies"] as const;
const DIR_KIND: Record<typeof AGENT_DIRS[number], RegistryDefinitionKind> = { agents: "agent", prompts: "prompt", policies: "policy" };

function isUnder(path: string, root: string): boolean { const rel = relative(root, path); return rel === "" || (!!rel && !rel.startsWith("..") && !isAbsolute(rel)); }
function assertKind(sourcePath: string, expected: RegistryDefinitionKind, definition: PamDefinition): void {
  if (expected === "agent" && (definition.__pamDefinition === "agent" || definition.__pamDefinition === "compositeAgent")) return;
  if (expected === definition.__pamDefinition) return;
  throw new Error(`${sourcePath}: expected ${expected} definition for directory, got ${definition.__pamDefinition}`);
}

async function discoverTsFiles(root: string, scope: RegistryScope): Promise<RegistryFile[]> {
  const files: RegistryFile[] = [];
  for (const dir of AGENT_DIRS) {
    const fullDir = join(root, dir);
    if (!existsSync(fullDir)) continue;
    for (const entry of await readdir(fullDir, { withFileTypes: true })) if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.startsWith(".pam-cache-")) files.push({ path: join(fullDir, entry.name), scope, kind: DIR_KIND[dir] });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function discoverRegistryFiles(store: MeshStore, options: RegistryDiscoveryOptions = {}): Promise<RegistryFile[]> {
  const projectPam = join(options.projectRoot ?? options.cwd ?? store.cwd, ".pi", "pam");
  const globalPam = options.globalRoot ?? store.dir;
  return [...await discoverTsFiles(globalPam, "global"), ...await discoverTsFiles(projectPam, "project")];
}

export async function loadRegistryModule(file: RegistryFile, store: MeshStore): Promise<LoadedRegistryDefinition> {
  const sourceHash = await sha256File(file.path);
  const cachePath = join(dirname(file.path), `.pam-cache-${sourceHash.slice(0, 16)}-${basename(file.path)}`);
  if (!existsSync(cachePath)) await writeFile(cachePath, `// PAM cache-busted trusted-local import for ${basename(file.path)} sha256=${sourceHash}\n${await readFile(file.path, "utf8")}`);
  const mod = await import(pathToFileURL(cachePath).href);
  if (!("default" in mod)) throw new Error(`${file.path}: missing default export`);
  const definition = validateDefaultExport(mod.default);
  assertKind(file.path, file.kind, definition);
  const projectRoot = join(store.cwd, ".pi", "pam");
  const trustOrigin: TrustOrigin = file.scope === "project" || isUnder(file.path, projectRoot) ? "project-local" : "human-authored";
  return { definition, sourcePath: file.path, sourceHash, scope: file.scope, kind: file.kind, trustOrigin };
}

export function isProjectRegistryPath(path: string, store: MeshStore): boolean { return isUnder(path, join(store.cwd, ".pi", "pam")); }
