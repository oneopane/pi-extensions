import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { MeshStore } from "../store";
import { sha256File } from "../core/storage/storeCore";
import { validateFlowProgramIR, type FlowProgramIR } from "../kernel/flow-ir";
import { toJsonSchema } from "../sdk/schema";
import { validateProgramDefaultExport } from "./define";
import { standardProgramDefinitions } from "./standardPrograms";
import type { LoadedProgramDefinition, PamProgramDefinition, ProgramTrustOrigin } from "./types";

export interface ProgramDiscoveryOptions { cwd?: string; projectRoot?: string; globalRoot?: string }
export interface ProgramFile { path: string; scope: "project" | "global"; kind: "flow-ir" | "trusted-typescript" }

function isUnder(path: string, root: string): boolean { const rel = relative(root, path); return rel === "" || (!!rel && !rel.startsWith("..") && !isAbsolute(rel)); }
function programIdFromPath(path: string): string { return basename(path).replace(/\.flow\.(json|ya?ml)$/i, "").replace(/\.(ts|json|ya?ml)$/i, "").replace(/[^a-zA-Z0-9._:-]+/g, "."); }
function kindForProgramPath(path: string): ProgramFile["kind"] | undefined { return path.endsWith(".ts") ? "trusted-typescript" : /\.flow\.(json|ya?ml)$/i.test(path) ? "flow-ir" : undefined; }

async function discoverProgramFilesIn(root: string, scope: "project" | "global"): Promise<ProgramFile[]> {
  const dir = join(root, "programs");
  if (!existsSync(dir)) return [];
  const out: ProgramFile[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(dir, entry.name);
    const kind = kindForProgramPath(path);
    if (kind && !entry.name.startsWith(".pam-cache-")) out.push({ path, scope, kind });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export async function discoverProgramFiles(store: MeshStore, options: ProgramDiscoveryOptions = {}): Promise<ProgramFile[]> {
  const projectPam = join(options.projectRoot ?? options.cwd ?? store.cwd, ".pi", "pam");
  const globalPam = options.globalRoot ?? store.dir;
  return [...await discoverProgramFilesIn(globalPam, "global"), ...await discoverProgramFilesIn(projectPam, "project")];
}

function parseFlowText(text: string, path: string): FlowProgramIR {
  if (path.endsWith(".json")) return JSON.parse(text) as FlowProgramIR;
  const yaml = (globalThis as any).Bun?.YAML;
  if (yaml && typeof yaml.parse === "function") return yaml.parse(text) as FlowProgramIR;
  try { return JSON.parse(text) as FlowProgramIR; }
  catch (error) { throw new Error(`${path}: Flow IR YAML parsing requires Bun.YAML in this runtime; use .flow.json instead (${error instanceof Error ? error.message : String(error)})`); }
}

export async function loadFlowProgramFile(file: ProgramFile): Promise<LoadedProgramDefinition> {
  const sourceHash = await sha256File(file.path);
  const flow = parseFlowText(await readFile(file.path, "utf8"), file.path);
  const issues = validateFlowProgramIR(flow);
  if (issues.length) throw new Error(`${file.path}: invalid Flow IR: ${issues.join("; ")}`);
  return {
    id: flow.programId || programIdFromPath(file.path),
    description: typeof (flow.metadata as any)?.description === "string" ? (flow.metadata as any).description : undefined,
    kind: "flow-ir",
    sourcePath: file.path,
    sourceHash,
    trustOrigin: file.scope === "project" ? "project-local" : "global-local",
    status: "available",
    inputSchema: flow.inputSchema && typeof flow.inputSchema === "object" ? flow.inputSchema as any : undefined,
    outputSchema: flow.outputSchema && typeof flow.outputSchema === "object" ? flow.outputSchema as any : undefined,
    labels: Array.isArray((flow.metadata as any)?.labels) ? (flow.metadata as any).labels.map(String) : ["flow-ir"],
    flow
  };
}

export async function loadTrustedTypescriptProgramFile(file: ProgramFile, store: MeshStore): Promise<LoadedProgramDefinition> {
  const sourceHash = await sha256File(file.path);
  const cachePath = join(dirname(file.path), `.pam-cache-${sourceHash.slice(0, 16)}-${basename(file.path)}`);
  if (!existsSync(cachePath)) await writeFile(cachePath, `// PAM cache-busted trusted-local program import for ${basename(file.path)} sha256=${sourceHash}\n${await readFile(file.path, "utf8")}`);
  const mod = await import(pathToFileURL(cachePath).href);
  if (!("default" in mod)) throw new Error(`${file.path}: missing default export`);
  const trustedModule = validateProgramDefaultExport(mod.default);
  const projectRoot = join(store.cwd, ".pi", "pam");
  const trustOrigin: ProgramTrustOrigin = file.scope === "project" || isUnder(file.path, projectRoot) ? "project-local" : "global-local";
  return {
    id: trustedModule.id,
    description: trustedModule.description,
    kind: "trusted-typescript",
    sourcePath: file.path,
    sourceHash,
    trustOrigin,
    status: "available",
    inputSchema: trustedModule.input ? toJsonSchema(trustedModule.input) : undefined,
    outputSchema: trustedModule.output ? toJsonSchema(trustedModule.output) : undefined,
    inputFormSchema: trustedModule.input,
    outputFormSchema: trustedModule.output,
    defaultPolicy: trustedModule.defaultPolicy,
    defaultModel: trustedModule.defaultModel,
    labels: trustedModule.labels,
    trustedModule
  };
}

export async function loadProgramFile(file: ProgramFile, store: MeshStore): Promise<LoadedProgramDefinition> {
  return file.kind === "flow-ir" ? loadFlowProgramFile(file) : loadTrustedTypescriptProgramFile(file, store);
}

export async function loadProgramFromPath(store: MeshStore, path: string): Promise<LoadedProgramDefinition> {
  const absolute = isAbsolute(path) ? path : join(store.cwd, path);
  const kind = kindForProgramPath(absolute);
  if (!kind) throw new Error(`Unsupported program path: ${path}`);
  const projectRoot = join(store.cwd, ".pi", "pam");
  const scope = isUnder(absolute, projectRoot) ? "project" : "global";
  return loadProgramFile({ path: absolute, kind, scope }, store);
}

export function builtinProgramDefinitions(): LoadedProgramDefinition[] { return standardProgramDefinitions(); }
export function publicProgramRecord(definition: LoadedProgramDefinition): PamProgramDefinition { const { inputFormSchema: _inputFormSchema, outputFormSchema: _outputFormSchema, flow: _flow, trustedModule: _trustedModule, standardRunner: _runner, ...record } = definition; return record; }
