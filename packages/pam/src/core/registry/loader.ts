import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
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

async function resolveRelativeImportPath(base: string, specifier: string): Promise<string> {
  const resolved = resolve(base, specifier);
  for (const candidate of [resolved, `${resolved}.ts`, `${resolved}.tsx`, `${resolved}.js`, `${resolved}.mjs`, join(resolved, "index.ts"), join(resolved, "index.tsx"), join(resolved, "index.js")]) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // Try the next extension/index candidate.
    }
  }
  return resolved;
}

async function replaceImportSpecifiers(source: string, pattern: RegExp, rewriteSpecifier: (specifier: string) => Promise<string>): Promise<string> {
  let out = "";
  let lastIndex = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    out += source.slice(lastIndex, index);
    out += `${match[1]}${await rewriteSpecifier(match[2])}${match[3]}`;
    lastIndex = index + match[0].length;
  }
  return out + source.slice(lastIndex);
}

async function materializeCacheBustedModule(sourcePath: string, cacheToken: string, seen = new Map<string, string>()): Promise<string> {
  const normalized = resolve(sourcePath);
  const existing = seen.get(normalized);
  if (existing) return existing;
  const sourceHash = await sha256File(normalized);
  const cachePath = join(dirname(normalized), `.pam-cache-dep-${sourceHash.slice(0, 16)}-${basename(normalized)}`);
  seen.set(normalized, cachePath);
  const source = await readFile(normalized, "utf8");
  const rewritten = await cacheBustedRelativeImports(source, normalized, cacheToken, seen);
  await writeFile(cachePath, `// PAM cache-busted dependency import for ${basename(normalized)} sha256=${sourceHash}\n${rewritten}`);
  return cachePath;
}

async function cacheBustedRelativeImports(source: string, sourcePath: string, cacheToken: string, seen = new Map<string, string>()): Promise<string> {
  const base = dirname(sourcePath);
  const rewriteSpecifier = async (specifier: string): Promise<string> => {
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) return specifier;
    const cachePath = await materializeCacheBustedModule(await resolveRelativeImportPath(base, specifier), cacheToken, seen);
    return `${pathToFileURL(cachePath).href}?pamRegistryReload=${encodeURIComponent(cacheToken)}`;
  };
  const staticRewritten = await replaceImportSpecifiers(source, /(\bfrom\s*["'])(\.{1,2}\/[^"']*)(["'])/g, rewriteSpecifier);
  const sideEffectRewritten = await replaceImportSpecifiers(staticRewritten, /(\bimport\s*["'])(\.{1,2}\/[^"']*)(["'])/g, rewriteSpecifier);
  return replaceImportSpecifiers(sideEffectRewritten, /(\bimport\s*\(\s*["'])(\.{1,2}\/[^"']*)(["']\s*\))/g, rewriteSpecifier);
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
  const cacheToken = `${sourceHash}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const cachePath = join(dirname(file.path), `.pam-cache-${sourceHash.slice(0, 16)}-${Date.now()}-${Math.random().toString(36).slice(2)}-${basename(file.path)}`);
  const source = await readFile(file.path, "utf8");
  await writeFile(cachePath, `// PAM cache-busted trusted-local import for ${basename(file.path)} sha256=${sourceHash}\n${await cacheBustedRelativeImports(source, file.path, cacheToken)}`);
  const mod = await import(`${pathToFileURL(cachePath).href}?pamRegistryReload=${encodeURIComponent(cacheToken)}`);
  if (!("default" in mod)) throw new Error(`${file.path}: missing default export`);
  const definition = validateDefaultExport(mod.default);
  assertKind(file.path, file.kind, definition);
  const projectRoot = join(store.cwd, ".pi", "pam");
  const trustOrigin: TrustOrigin = file.scope === "project" || isUnder(file.path, projectRoot) ? "project-local" : "human-authored";
  return { definition, sourcePath: file.path, sourceHash, scope: file.scope, kind: file.kind, trustOrigin };
}

export function isProjectRegistryPath(path: string, store: MeshStore): boolean { return isUnder(path, join(store.cwd, ".pi", "pam")); }
