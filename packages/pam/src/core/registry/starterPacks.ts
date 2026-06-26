import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export interface StarterPackFileManifest {
  source: string;
  target: string;
  kind?: "agent" | "prompt" | "policy" | "scratchpad";
  description?: string;
}

export interface StarterPackManifest {
  id: string;
  name: string;
  description?: string;
  version?: string;
  files: StarterPackFileManifest[];
}

export interface StarterPackSummary {
  id: string;
  name: string;
  description?: string;
  version?: string;
  fileCount: number;
  files: StarterPackFileManifest[];
}

export interface StarterPackFileResult {
  target: string;
  path: string;
  source: string;
  kind?: StarterPackFileManifest["kind"];
}

export interface StarterPackSkippedFile extends StarterPackFileResult {
  reason: string;
}

export interface InstallStarterPackRequest {
  packId: string;
  projectRoot: string;
  overwrite?: boolean;
  resourcesRoot?: string;
}

export interface InstallStarterPackResult {
  pack: StarterPackSummary;
  projectRoot: string;
  pamRoot: string;
  overwrite: boolean;
  installed: StarterPackFileResult[];
  skipped: StarterPackSkippedFile[];
  overwritten: StarterPackFileResult[];
}

const moduleDir = dirname(fileURLToPath(import.meta.url));
export const PACKAGED_STARTER_PACKS_ROOT = resolve(moduleDir, "..", "..", "..", "resources", "starter-packs");
export const PACKAGED_SDK_IMPORT_URL = pathToFileURL(resolve(moduleDir, "..", "..", "sdk.ts")).href;
const ALLOWED_TARGET_PREFIXES = ["agents/", "prompts/", "policies/", "scratchpads/"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizePack(manifest: unknown, manifestPath: string): StarterPackManifest {
  if (!isRecord(manifest)) throw new Error(`${manifestPath}: starter pack manifest must be an object`);
  const id = typeof manifest.id === "string" ? manifest.id : undefined;
  const name = typeof manifest.name === "string" ? manifest.name : undefined;
  if (!id) throw new Error(`${manifestPath}: starter pack manifest missing id`);
  if (!name) throw new Error(`${manifestPath}: starter pack manifest missing name`);
  if (!Array.isArray(manifest.files)) throw new Error(`${manifestPath}: starter pack manifest files must be an array`);
  const files = manifest.files.map((file, index): StarterPackFileManifest => {
    if (!isRecord(file)) throw new Error(`${manifestPath}: files[${index}] must be an object`);
    if (typeof file.source !== "string" || !file.source) throw new Error(`${manifestPath}: files[${index}].source must be a string`);
    if (typeof file.target !== "string" || !file.target) throw new Error(`${manifestPath}: files[${index}].target must be a string`);
    const kind = file.kind === "agent" || file.kind === "prompt" || file.kind === "policy" || file.kind === "scratchpad" ? file.kind : undefined;
    return { source: file.source, target: file.target, kind, description: typeof file.description === "string" ? file.description : undefined };
  });
  return { id, name, description: typeof manifest.description === "string" ? manifest.description : undefined, version: typeof manifest.version === "string" ? manifest.version : undefined, files };
}

function summarize(manifest: StarterPackManifest): StarterPackSummary {
  return { id: manifest.id, name: manifest.name, description: manifest.description, version: manifest.version, fileCount: manifest.files.length, files: manifest.files };
}

async function readPackManifest(packDir: string): Promise<StarterPackManifest> {
  const manifestPath = join(packDir, "manifest.json");
  return normalizePack(JSON.parse(await readFile(manifestPath, "utf8")), manifestPath);
}

async function packDirs(resourcesRoot = PACKAGED_STARTER_PACKS_ROOT): Promise<string[]> {
  if (!existsSync(resourcesRoot)) return [];
  const entries = await readdir(resourcesRoot, { withFileTypes: true });
  return entries.filter(entry => entry.isDirectory()).map(entry => join(resourcesRoot, entry.name)).sort((a, b) => a.localeCompare(b));
}

function assertSafeTarget(target: string, pamRoot: string): string {
  if (isAbsolute(target) || target.split(/[\\/]/).includes("..")) throw new Error(`Unsafe starter-pack target path: ${target}`);
  const normalized = target.replace(/\\/g, "/");
  if (!ALLOWED_TARGET_PREFIXES.some(prefix => normalized.startsWith(prefix))) throw new Error(`Starter-pack target must be under agents/, prompts/, policies/, or scratchpads/: ${target}`);
  const resolved = resolve(pamRoot, normalized);
  const rel = relative(pamRoot, resolved);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`Starter-pack target escapes PAM project root: ${target}`);
  return resolved;
}

function renderTemplate(source: string): string {
  return source.replaceAll("__PAM_SDK_IMPORT__", PACKAGED_SDK_IMPORT_URL);
}

export async function listStarterPacks(options: { resourcesRoot?: string } = {}): Promise<{ packs: StarterPackSummary[] }> {
  const packs: StarterPackSummary[] = [];
  for (const dir of await packDirs(options.resourcesRoot)) packs.push(summarize(await readPackManifest(dir)));
  return { packs };
}

export async function installStarterPackFiles(request: InstallStarterPackRequest): Promise<InstallStarterPackResult> {
  if (!request.packId) throw new Error("install-starter-pack requires packId");
  const resourcesRoot = request.resourcesRoot ?? PACKAGED_STARTER_PACKS_ROOT;
  const dirs = await packDirs(resourcesRoot);
  let selectedDir: string | undefined;
  let selected: StarterPackManifest | undefined;
  for (const dir of dirs) {
    const manifest = await readPackManifest(dir);
    if (manifest.id === request.packId) { selectedDir = dir; selected = manifest; break; }
  }
  if (!selected || !selectedDir) throw new Error(`Unknown PAM starter pack: ${request.packId}`);

  const projectRoot = resolve(request.projectRoot);
  const pamRoot = join(projectRoot, ".pi", "pam");
  const overwrite = request.overwrite === true;
  const installed: StarterPackFileResult[] = [];
  const skipped: StarterPackSkippedFile[] = [];
  const overwritten: StarterPackFileResult[] = [];

  for (const file of selected.files) {
    const sourcePath = resolve(selectedDir, file.source);
    const targetPath = assertSafeTarget(file.target, pamRoot);
    const record: StarterPackFileResult = { target: file.target, path: targetPath, source: sourcePath, kind: file.kind };
    if (existsSync(targetPath) && !overwrite) {
      skipped.push({ ...record, reason: "target-exists" });
      continue;
    }
    const existed = existsSync(targetPath);
    const rendered = renderTemplate(await readFile(sourcePath, "utf8"));
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, rendered, { mode: 0o600 });
    if (existed) overwritten.push(record);
    else installed.push(record);
  }

  return { pack: summarize(selected), projectRoot, pamRoot, overwrite, installed, skipped, overwritten };
}
