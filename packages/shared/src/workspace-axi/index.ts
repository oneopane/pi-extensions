import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { quoteCell, truncateText, resolveScopedRoot } from "../axi/index.js";

export type WorkspaceProviderId = "node" | "python" | "zig";
export type WorkspaceQueryView = "overview" | "scripts" | "dependencies" | "checks" | "toolchain";
export type WorkspaceCheckKind = "build" | "test" | "typecheck" | "lint" | "fmt" | "check";
export type WorkspacePackageAction = "list" | "add" | "remove" | "update";
export type WorkspacePackageGroup = "dependencies" | "dev" | "optional" | "peer";

export interface WorkspaceDependency {
  provider: WorkspaceProviderId;
  manifestPath: string;
  name: string;
  version?: string;
  group: string;
  source?: string;
}

export interface WorkspaceScript {
  provider: WorkspaceProviderId;
  manifestPath: string;
  name: string;
  command: string;
}

export interface WorkspaceCheckRecipe {
  id: string;
  provider: WorkspaceProviderId;
  kind: WorkspaceCheckKind;
  label: string;
  cwd: string;
  cwdAbs: string;
  argv: string[];
  command: string;
  source: string;
}

export interface WorkspaceToolchainEntry {
  provider: WorkspaceProviderId;
  manifestPath: string;
  key: string;
  value: string;
}

export interface WorkspaceManifest {
  id: string;
  provider: WorkspaceProviderId;
  path: string;
  dir: string;
  dirAbs: string;
  name?: string;
  version?: string;
  manager?: string;
  files: string[];
  scripts: WorkspaceScript[];
  dependencies: WorkspaceDependency[];
  checks: WorkspaceCheckRecipe[];
  toolchain: WorkspaceToolchainEntry[];
  diagnostics: string[];
}

export interface WorkspaceQueryParams {
  root: string;
  path?: string;
  provider?: WorkspaceProviderId | "auto";
  view?: WorkspaceQueryView;
  limit?: number;
  full?: boolean;
}

export interface WorkspaceQueryResult {
  kind: "workspace_query";
  root: string;
  scope: string;
  view: WorkspaceQueryView;
  manifests: WorkspaceManifest[];
  totals: { manifests: number; scripts: number; dependencies: number; checks: number; toolchain: number };
  truncated: boolean;
}

export interface WorkspaceCheckParams {
  root: string;
  path?: string;
  provider?: WorkspaceProviderId | "auto";
  kind?: WorkspaceCheckKind | "all";
  recipeId?: string;
  dryRun?: boolean;
  confirm?: boolean;
  limit?: number;
  maxChars?: number;
  full?: boolean;
  timeoutMs?: number;
}

export interface WorkspaceCheckRun {
  recipe: WorkspaceCheckRecipe;
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  error?: string;
}

export interface WorkspaceCheckResult {
  kind: "workspace_check";
  root: string;
  scope: string;
  mode: "plan" | "dry_run" | "run";
  recipes: WorkspaceCheckRecipe[];
  runs: WorkspaceCheckRun[];
  truncated: boolean;
  manifests: WorkspaceManifest[];
}

export interface WorkspacePackageParams {
  root: string;
  path?: string;
  provider?: WorkspaceProviderId | "auto";
  action?: WorkspacePackageAction;
  packages?: string[];
  group?: WorkspacePackageGroup;
  limit?: number;
  dryRun?: boolean;
  confirm?: boolean;
  planId?: string;
}

export interface WorkspacePackagePlanCommand {
  provider: WorkspaceProviderId;
  cwd: string;
  cwdAbs: string;
  argv: string[];
  command: string;
  supported: boolean;
  reason?: string;
}

export interface WorkspacePackageResult {
  kind: "workspace_package";
  root: string;
  scope: string;
  action: WorkspacePackageAction;
  dependencies: WorkspaceDependency[];
  planId?: string;
  commands: WorkspacePackagePlanCommand[];
  applyDeferred: boolean;
  warnings: string[];
  manifests: WorkspaceManifest[];
  truncated: boolean;
}

export interface WorkspaceShellCommandClassification {
  surface: "workspace_check" | "workspace_package";
  reason: string;
}

const DEFAULT_LIMIT = 50;
const DEFAULT_OUTPUT_CHARS = 4000;
const SKIP_DIRS = new Set([".git", ".jj", ".pi", "node_modules", "dist", "build", "coverage", ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", "zig-cache", ".zig-cache", "target"]);

function normalizeRel(path: string): string {
  const rel = path.split("\\").join("/");
  return rel === "" ? "." : rel;
}

function readUtf8(path: string): string {
  return readFileSync(path, "utf-8");
}

function safeJson(path: string): any | undefined {
  try { return JSON.parse(readUtf8(path)); } catch { return undefined; }
}

function commandToString(argv: string[]): string {
  return argv.map(shellQuote).join(" ");
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function workspaceId(provider: WorkspaceProviderId, manifestPath: string): string {
  return `${provider}:${manifestPath}`;
}

function recipeId(provider: WorkspaceProviderId, dir: string, kind: WorkspaceCheckKind, name: string): string {
  return `${provider}:${dir === "." ? "root" : dir}:${kind}:${name}`.replace(/[^A-Za-z0-9:_./-]/g, "-");
}

function hashPlan(input: unknown): string {
  return `wsp_${createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 12)}`;
}

function selectedProvider(provider: WorkspaceProviderId | "auto" | undefined, actual: WorkspaceProviderId): boolean {
  return !provider || provider === "auto" || provider === actual;
}

function scopedSearchRoot(root: string, path?: string): { rootAbs: string; scopeAbs: string; scopeRel: string } {
  const scoped = resolveScopedRoot(root, path);
  let scopeAbs = scoped.scopeAbs;
  let scopeRel = scoped.scopeRel;
  try {
    const st = statSync(scopeAbs);
    if (st.isFile()) {
      scopeAbs = dirname(scopeAbs);
      scopeRel = normalizeRel(relative(scoped.root, scopeAbs));
    }
  } catch {}
  return { rootAbs: scoped.root, scopeAbs, scopeRel };
}

function manifestDirs(rootAbs: string, scopeAbs: string, limit: number): { dirAbs: string; files: Set<string> }[] {
  const out: { dirAbs: string; files: Set<string> }[] = [];
  const seen = new Set<string>();
  function walk(dirAbs: string, depth: number): void {
    if (out.length >= limit) return;
    let entries: string[];
    try { entries = readdirSync(dirAbs); } catch { return; }
    const files = new Set(entries);
    const hasManifest = files.has("package.json") || files.has("pyproject.toml") || files.has("build.zig") || files.has("build.zig.zon");
    if (hasManifest && !seen.has(dirAbs)) {
      seen.add(dirAbs);
      out.push({ dirAbs, files });
      if (out.length >= limit) return;
    }
    if (depth >= 4) return;
    for (const entry of entries.sort()) {
      if (SKIP_DIRS.has(entry)) continue;
      const child = join(dirAbs, entry);
      try {
        if (statSync(child).isDirectory()) walk(child, depth + 1);
      } catch {}
      if (out.length >= limit) return;
    }
  }
  walk(scopeAbs, 0);
  return out;
}

function detectNodeManager(dirAbs: string, rootAbs: string, pkg: any): string {
  const pm = typeof pkg?.packageManager === "string" ? pkg.packageManager : "";
  if (pm.startsWith("bun@")) return "bun";
  if (pm.startsWith("pnpm@")) return "pnpm";
  if (pm.startsWith("yarn@")) return "yarn";
  if (pm.startsWith("npm@")) return "npm";
  let current = dirAbs;
  while (true) {
    if (existsSync(join(current, "bun.lock")) || existsSync(join(current, "bun.lockb"))) return "bun";
    if (existsSync(join(current, "pnpm-lock.yaml"))) return "pnpm";
    if (existsSync(join(current, "yarn.lock"))) return "yarn";
    if (existsSync(join(current, "package-lock.json"))) return "npm";
    if (current === rootAbs || dirname(current) === current) break;
    current = dirname(current);
  }
  return "npm";
}

function scriptArgv(manager: string, script: string): string[] {
  if (manager === "bun") return ["bun", "run", script];
  if (manager === "pnpm") return ["pnpm", "run", script];
  if (manager === "yarn") return ["yarn", "run", script];
  return ["npm", "run", script];
}

function scriptKind(name: string): WorkspaceCheckKind | undefined {
  const lower = name.toLowerCase();
  if (lower === "test" || lower.startsWith("test:")) return "test";
  if (lower.includes("typecheck") || lower === "tsc" || lower.includes("types")) return "typecheck";
  if (lower === "lint" || lower.startsWith("lint:")) return "lint";
  if (lower === "fmt" || lower === "format" || lower.startsWith("format:")) return "fmt";
  if (lower === "build" || lower.startsWith("build:")) return "build";
  if (lower === "check" || lower.startsWith("check:")) return "check";
  return undefined;
}

function parseNodeManifest(rootAbs: string, dirAbs: string): WorkspaceManifest | undefined {
  const path = join(dirAbs, "package.json");
  const pkg = safeJson(path);
  const dir = normalizeRel(relative(rootAbs, dirAbs));
  const rel = normalizeRel(relative(rootAbs, path));
  if (!pkg || typeof pkg !== "object") {
    return { id: workspaceId("node", rel), provider: "node", path: rel, dir, dirAbs, files: [rel], scripts: [], dependencies: [], checks: [], toolchain: [], diagnostics: [`Could not parse ${rel}`] };
  }
  const manager = detectNodeManager(dirAbs, rootAbs, pkg);
  const scripts: WorkspaceScript[] = Object.entries(pkg.scripts ?? {}).filter(([, v]) => typeof v === "string").map(([name, command]) => ({ provider: "node", manifestPath: rel, name, command: String(command) }));
  const dependencies: WorkspaceDependency[] = [];
  for (const [field, group] of [["dependencies", "dependencies"], ["devDependencies", "dev"], ["optionalDependencies", "optional"], ["peerDependencies", "peer"]] as const) {
    for (const [name, version] of Object.entries(pkg[field] ?? {})) dependencies.push({ provider: "node", manifestPath: rel, name, version: String(version), group, source: field });
  }
  const checks = scripts.flatMap((script) => {
    const kind = scriptKind(script.name);
    if (!kind) return [];
    const argv = scriptArgv(manager, script.name);
    return [{ id: recipeId("node", dir, kind, script.name), provider: "node" as const, kind, label: `node ${script.name}`, cwd: dir, cwdAbs: dirAbs, argv, command: commandToString(argv), source: script.command }];
  });
  const toolchain: WorkspaceToolchainEntry[] = [];
  if (typeof pkg.packageManager === "string") toolchain.push({ provider: "node", manifestPath: rel, key: "packageManager", value: pkg.packageManager });
  if (pkg.engines && typeof pkg.engines === "object") for (const [key, value] of Object.entries(pkg.engines)) toolchain.push({ provider: "node", manifestPath: rel, key: `engines.${key}`, value: String(value) });
  toolchain.push({ provider: "node", manifestPath: rel, key: "manager", value: manager });
  return { id: workspaceId("node", rel), provider: "node", path: rel, dir, dirAbs, name: stringValue(pkg.name), version: stringValue(pkg.version), manager, files: [rel], scripts, dependencies, checks, toolchain, diagnostics: [] };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function sectionBody(toml: string, section: string): string {
  const header = new RegExp(`^\\[${section.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}\\]\\s*$`, "m");
  const match = header.exec(toml);
  if (!match) return "";
  const start = (match.index ?? 0) + match[0].length;
  const rest = toml.slice(start);
  const next = /^\s*\[[^\]]+\]\s*$/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function stripTomlComments(line: string): string {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if ((ch === '"' || ch === "'") && line[i - 1] !== "\\") quote = quote === ch ? undefined : (quote ?? ch);
    if (ch === "#" && !quote) return line.slice(0, i);
  }
  return line;
}

function tomlKeyValue(body: string, key: string): string | undefined {
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = stripTomlComments(lines[i]).trim();
    if (!raw.startsWith(`${key} `) && !raw.startsWith(`${key}=`)) continue;
    const eq = raw.indexOf("=");
    if (eq < 0) continue;
    let value = raw.slice(eq + 1).trim();
    if (value.startsWith("[") && !value.includes("]")) {
      for (let j = i + 1; j < lines.length; j++) {
        value += `\n${stripTomlComments(lines[j])}`;
        if (lines[j].includes("]")) break;
      }
    }
    return value.trim();
  }
  return undefined;
}

function parseTomlString(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const m = /^\s*["']([^"']+)["']/.exec(value);
  return m?.[1];
}

function parseTomlArray(value: string | undefined): string[] {
  if (!value) return [];
  const out: string[] = [];
  const re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) out.push((m[1] ?? m[2] ?? "").replace(/\\"/g, '"'));
  return out;
}

function tomlSectionKeys(body: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = stripTomlComments(lines[i]).trim();
    const match = /^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(raw);
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith("[") && !value.includes("]")) {
      for (let j = i + 1; j < lines.length; j++) {
        value += `\n${stripTomlComments(lines[j])}`;
        if (lines[j].includes("]")) break;
      }
    }
    result[match[1]] = value;
  }
  return result;
}

function dependencyName(spec: string): string {
  const cleaned = spec.trim().replace(/^['"]|['"]$/g, "");
  const m = /^([A-Za-z0-9_.-]+)/.exec(cleaned);
  return m?.[1] ?? cleaned;
}

function hasDependency(deps: WorkspaceDependency[], name: string): boolean {
  return deps.some((dep) => dep.name.toLowerCase() === name);
}

function hasTomlSection(toml: string, section: string): boolean {
  return sectionBody(toml, section).trim().length > 0;
}

function pythonRunner(dirAbs: string, toml: string): "uv" | "python" {
  if (existsSync(join(dirAbs, "uv.lock")) || hasTomlSection(toml, "tool.uv")) return "uv";
  return "python";
}

function pythonArgv(runner: "uv" | "python", tool: string, args: string[] = []): string[] {
  if (runner === "uv") return ["uv", "run", tool, ...args];
  return ["python", "-m", tool, ...args];
}

function parsePythonManifest(rootAbs: string, dirAbs: string): WorkspaceManifest {
  const path = join(dirAbs, "pyproject.toml");
  const rel = normalizeRel(relative(rootAbs, path));
  const dir = normalizeRel(relative(rootAbs, dirAbs));
  let toml = "";
  try { toml = readUtf8(path); } catch {}
  const project = sectionBody(toml, "project");
  const dependencies: WorkspaceDependency[] = [];
  for (const spec of parseTomlArray(tomlKeyValue(project, "dependencies"))) dependencies.push({ provider: "python", manifestPath: rel, name: dependencyName(spec), version: spec, group: "dependencies", source: "project.dependencies" });
  for (const [extra, value] of Object.entries(tomlSectionKeys(sectionBody(toml, "project.optional-dependencies")))) {
    for (const spec of parseTomlArray(value)) dependencies.push({ provider: "python", manifestPath: rel, name: dependencyName(spec), version: spec, group: `optional:${extra}`, source: "project.optional-dependencies" });
  }
  for (const [group, value] of Object.entries(tomlSectionKeys(sectionBody(toml, "dependency-groups")))) {
    for (const spec of parseTomlArray(value)) dependencies.push({ provider: "python", manifestPath: rel, name: dependencyName(spec), version: spec, group: group === "dev" ? "dev" : `group:${group}`, source: "dependency-groups" });
  }
  for (const spec of parseTomlArray(tomlKeyValue(sectionBody(toml, "tool.uv"), "dev-dependencies"))) dependencies.push({ provider: "python", manifestPath: rel, name: dependencyName(spec), version: spec, group: "dev", source: "tool.uv.dev-dependencies" });
  for (const [name, value] of Object.entries(tomlSectionKeys(sectionBody(toml, "tool.poetry.dependencies")))) {
    if (name === "python") continue;
    dependencies.push({ provider: "python", manifestPath: rel, name, version: parseTomlString(value) ?? value, group: "dependencies", source: "tool.poetry.dependencies" });
  }
  for (const [section, group] of [["tool.poetry.group.dev.dependencies", "dev"], ["tool.poetry.dev-dependencies", "dev"]] as const) {
    for (const [name, value] of Object.entries(tomlSectionKeys(sectionBody(toml, section)))) dependencies.push({ provider: "python", manifestPath: rel, name, version: parseTomlString(value) ?? value, group, source: section });
  }
  const runner = pythonRunner(dirAbs, toml);
  const checks: WorkspaceCheckRecipe[] = [];
  const addRecipe = (kind: WorkspaceCheckKind, name: string, argv: string[], source: string) => checks.push({ id: recipeId("python", dir, kind, name), provider: "python", kind, label: `python ${name}`, cwd: dir, cwdAbs: dirAbs, argv, command: commandToString(argv), source });
  if (hasDependency(dependencies, "pytest") || hasTomlSection(toml, "tool.pytest.ini_options")) addRecipe("test", "pytest", pythonArgv(runner, "pytest"), "pytest detected");
  if (hasDependency(dependencies, "ruff") || hasTomlSection(toml, "tool.ruff")) {
    addRecipe("lint", "ruff-check", pythonArgv(runner, "ruff", ["check", "."]), "ruff detected");
    addRecipe("fmt", "ruff-format-check", pythonArgv(runner, "ruff", ["format", "--check", "."]), "ruff detected");
  }
  if (hasDependency(dependencies, "mypy") || hasTomlSection(toml, "tool.mypy")) addRecipe("typecheck", "mypy", pythonArgv(runner, "mypy", ["."]), "mypy detected");
  if (hasDependency(dependencies, "pyright") || hasTomlSection(toml, "tool.pyright")) addRecipe("typecheck", "pyright", runner === "uv" ? ["uv", "run", "pyright"] : ["pyright"], "pyright detected");
  const files = [rel, ...(existsSync(join(dirAbs, "uv.lock")) ? [normalizeRel(relative(rootAbs, join(dirAbs, "uv.lock")))] : [])];
  const toolchain: WorkspaceToolchainEntry[] = [];
  const requiresPython = parseTomlString(tomlKeyValue(project, "requires-python"));
  if (requiresPython) toolchain.push({ provider: "python", manifestPath: rel, key: "requires-python", value: requiresPython });
  toolchain.push({ provider: "python", manifestPath: rel, key: "runner", value: runner });
  if (existsSync(join(dirAbs, "uv.lock"))) toolchain.push({ provider: "python", manifestPath: rel, key: "lockfile", value: "uv.lock" });
  return { id: workspaceId("python", rel), provider: "python", path: rel, dir, dirAbs, name: parseTomlString(tomlKeyValue(project, "name")), version: parseTomlString(tomlKeyValue(project, "version")), manager: runner, files, scripts: [], dependencies, checks, toolchain, diagnostics: toml ? [] : [`Could not read ${rel}`] };
}

function parseZonString(zon: string, key: string): string | undefined {
  const m = new RegExp(`\\.${key}\\s*=\\s*"([^"]+)"`).exec(zon);
  return m?.[1];
}

function parseZigDeps(zon: string): WorkspaceDependency[] {
  const depsStart = zon.indexOf(".dependencies");
  if (depsStart < 0) return [];
  const body = zon.slice(depsStart);
  const deps: WorkspaceDependency[] = [];
  const re = /\.([A-Za-z0-9_.-]+)\s*=\s*\.\{/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body))) {
    const name = match[1];
    if (["dependencies", "paths"].includes(name)) continue;
    deps.push({ provider: "zig", manifestPath: "", name, group: "dependencies", source: "build.zig.zon" });
  }
  return deps;
}

function parseZigManifest(rootAbs: string, dirAbs: string, files: Set<string>): WorkspaceManifest {
  const dir = normalizeRel(relative(rootAbs, dirAbs));
  const buildRel = files.has("build.zig") ? normalizeRel(relative(rootAbs, join(dirAbs, "build.zig"))) : undefined;
  const zonRel = files.has("build.zig.zon") ? normalizeRel(relative(rootAbs, join(dirAbs, "build.zig.zon"))) : undefined;
  const primary = buildRel ?? zonRel ?? normalizeRel(relative(rootAbs, dirAbs));
  let zon = "";
  if (zonRel) try { zon = readUtf8(join(dirAbs, "build.zig.zon")); } catch {}
  const dependencies = parseZigDeps(zon).map((dep) => ({ ...dep, manifestPath: zonRel ?? primary }));
  const checks: WorkspaceCheckRecipe[] = [];
  const addRecipe = (kind: WorkspaceCheckKind, name: string, argv: string[], source: string) => checks.push({ id: recipeId("zig", dir, kind, name), provider: "zig", kind, label: `zig ${name}`, cwd: dir, cwdAbs: dirAbs, argv, command: commandToString(argv), source });
  if (buildRel) {
    addRecipe("build", "build", ["zig", "build"], "build.zig");
    addRecipe("test", "build-test", ["zig", "build", "test"], "build.zig convention");
  }
  addRecipe("fmt", "fmt-check", ["zig", "fmt", "--check", "."], "zig fmt");
  const toolchain: WorkspaceToolchainEntry[] = [];
  const min = parseZonString(zon, "minimum_zig_version");
  if (min) toolchain.push({ provider: "zig", manifestPath: zonRel ?? primary, key: "minimum_zig_version", value: min });
  return { id: workspaceId("zig", primary), provider: "zig", path: primary, dir, dirAbs, name: parseZonString(zon, "name"), version: parseZonString(zon, "version"), manager: "zig", files: [buildRel, zonRel].filter(Boolean) as string[], scripts: [], dependencies, checks, toolchain, diagnostics: [] };
}

export function detectWorkspaceManifests(params: WorkspaceQueryParams): { root: string; scope: string; manifests: WorkspaceManifest[]; truncated: boolean } {
  const limit = params.limit ?? DEFAULT_LIMIT;
  const scoped = scopedSearchRoot(params.root, params.path);
  const dirs = manifestDirs(scoped.rootAbs, scoped.scopeAbs, limit + 1);
  const manifests: WorkspaceManifest[] = [];
  for (const dir of dirs.slice(0, limit)) {
    if (dir.files.has("package.json") && selectedProvider(params.provider, "node")) {
      const manifest = parseNodeManifest(scoped.rootAbs, dir.dirAbs);
      if (manifest) manifests.push(manifest);
    }
    if (dir.files.has("pyproject.toml") && selectedProvider(params.provider, "python")) manifests.push(parsePythonManifest(scoped.rootAbs, dir.dirAbs));
    if ((dir.files.has("build.zig") || dir.files.has("build.zig.zon")) && selectedProvider(params.provider, "zig")) manifests.push(parseZigManifest(scoped.rootAbs, dir.dirAbs, dir.files));
  }
  manifests.sort((a, b) => a.path.localeCompare(b.path) || a.provider.localeCompare(b.provider));
  return { root: scoped.rootAbs, scope: scoped.scopeRel, manifests, truncated: dirs.length > limit };
}

export function queryWorkspace(params: WorkspaceQueryParams): WorkspaceQueryResult {
  const view = params.view ?? "overview";
  const detected = detectWorkspaceManifests(params);
  const totals = detected.manifests.reduce((acc, manifest) => {
    acc.scripts += manifest.scripts.length;
    acc.dependencies += manifest.dependencies.length;
    acc.checks += manifest.checks.length;
    acc.toolchain += manifest.toolchain.length;
    return acc;
  }, { manifests: detected.manifests.length, scripts: 0, dependencies: 0, checks: 0, toolchain: 0 });
  return { kind: "workspace_query", root: detected.root, scope: detected.scope, view, manifests: detected.manifests, totals, truncated: detected.truncated };
}

function allRecipes(manifests: WorkspaceManifest[]): WorkspaceCheckRecipe[] {
  return manifests.flatMap((manifest) => manifest.checks);
}

function selectRecipes(recipes: WorkspaceCheckRecipe[], params: WorkspaceCheckParams): { recipes: WorkspaceCheckRecipe[]; truncated: boolean } {
  let selected = recipes;
  if (params.recipeId) selected = selected.filter((recipe) => recipe.id === params.recipeId);
  if (params.kind && params.kind !== "all") selected = selected.filter((recipe) => recipe.kind === params.kind);
  const limited = selected.slice(0, params.limit ?? DEFAULT_LIMIT);
  return { recipes: limited, truncated: selected.length > limited.length };
}

export function workspaceCheck(params: WorkspaceCheckParams): WorkspaceCheckResult {
  const detected = detectWorkspaceManifests(params);
  const selected = selectRecipes(allRecipes(detected.manifests), params);
  const recipes = selected.recipes;
  const mode: WorkspaceCheckResult["mode"] = params.confirm && !params.dryRun ? "run" : (params.dryRun ? "dry_run" : "plan");
  const runs: WorkspaceCheckRun[] = [];
  if (mode === "run") {
    for (const recipe of recipes) {
      const run = spawnSync(recipe.argv[0], recipe.argv.slice(1), { cwd: recipe.cwdAbs, encoding: "utf-8", timeout: params.timeoutMs ?? 120_000, maxBuffer: 1024 * 1024 * 8 });
      const stdout = truncateText(String(run.stdout ?? ""), params.maxChars ?? DEFAULT_OUTPUT_CHARS, params.full);
      const stderr = truncateText(String(run.stderr ?? ""), params.maxChars ?? DEFAULT_OUTPUT_CHARS, params.full);
      runs.push({ recipe, status: typeof run.status === "number" ? run.status : null, signal: run.signal, stdout: stdout.text, stderr: stderr.text, stdoutTruncated: stdout.truncated, stderrTruncated: stderr.truncated, error: run.error ? String(run.error.message) : undefined });
    }
  }
  return { kind: "workspace_check", root: detected.root, scope: detected.scope, mode, recipes, runs, truncated: selected.truncated, manifests: detected.manifests };
}

function validatePackageSpecs(pkgs: string[] | undefined): string[] {
  const specs = pkgs ?? [];
  for (const spec of specs) {
    if (!spec.trim()) throw new Error("packages must not contain empty specs.");
    if (spec.startsWith("-") || /[\s\0;&|`$]/.test(spec)) throw new Error(`Unsafe package spec: ${spec}`);
  }
  return specs;
}

function nodePackageCommand(manifest: WorkspaceManifest, action: WorkspacePackageAction, packages: string[], group: WorkspacePackageGroup): WorkspacePackagePlanCommand {
  const manager = manifest.manager ?? "npm";
  let argv: string[] = [];
  if (action === "add") {
    if (manager === "bun") argv = ["bun", "add", ...(group === "dev" ? ["--dev"] : group === "optional" ? ["--optional"] : group === "peer" ? ["--peer"] : []), ...packages];
    else if (manager === "pnpm") argv = ["pnpm", "add", ...(group === "dev" ? ["--save-dev"] : group === "optional" ? ["--save-optional"] : group === "peer" ? ["--save-peer"] : []), ...packages];
    else if (manager === "yarn") argv = ["yarn", "add", ...(group === "dev" ? ["--dev"] : group === "peer" ? ["--peer"] : []), ...packages];
    else argv = ["npm", "install", ...(group === "dev" ? ["--save-dev"] : group === "optional" ? ["--save-optional"] : group === "peer" ? ["--save-peer"] : []), ...packages];
  } else if (action === "remove") {
    argv = manager === "bun" ? ["bun", "remove", ...packages] : manager === "pnpm" ? ["pnpm", "remove", ...packages] : manager === "yarn" ? ["yarn", "remove", ...packages] : ["npm", "uninstall", ...packages];
  } else {
    argv = manager === "bun" ? ["bun", "update", ...packages] : manager === "pnpm" ? ["pnpm", "update", ...packages] : manager === "yarn" ? ["yarn", "upgrade", ...packages] : ["npm", "update", ...packages];
  }
  return { provider: "node", cwd: manifest.dir, cwdAbs: manifest.dirAbs, argv, command: commandToString(argv), supported: true };
}

function pythonPackageCommand(manifest: WorkspaceManifest, action: WorkspacePackageAction, packages: string[], group: WorkspacePackageGroup): WorkspacePackagePlanCommand {
  if (manifest.manager !== "uv") return { provider: "python", cwd: manifest.dir, cwdAbs: manifest.dirAbs, argv: [], command: "edit pyproject.toml", supported: false, reason: "Python package mutations require uv in this MVP; edit pyproject.toml manually or add uv.lock/tool.uv." };
  let argv: string[];
  if (action === "add") argv = ["uv", "add", ...(group === "dev" ? ["--dev"] : group === "optional" ? ["--optional"] : []), ...packages];
  else if (action === "remove") argv = ["uv", "remove", ...(group === "dev" ? ["--dev"] : []), ...packages];
  else argv = ["uv", "lock", "--upgrade-package", ...packages];
  return { provider: "python", cwd: manifest.dir, cwdAbs: manifest.dirAbs, argv, command: commandToString(argv), supported: true };
}

function packagePlanCommand(manifest: WorkspaceManifest, action: WorkspacePackageAction, packages: string[], group: WorkspacePackageGroup): WorkspacePackagePlanCommand {
  if (manifest.provider === "node") return nodePackageCommand(manifest, action, packages, group);
  if (manifest.provider === "python") return pythonPackageCommand(manifest, action, packages, group);
  return { provider: "zig", cwd: manifest.dir, cwdAbs: manifest.dirAbs, argv: [], command: "edit build.zig.zon", supported: false, reason: "Zig package mutation planning is deferred; query dependencies from build.zig.zon and edit intentionally." };
}

export function workspacePackage(params: WorkspacePackageParams): WorkspacePackageResult {
  const action = params.action ?? "list";
  const detected = detectWorkspaceManifests(params);
  const allDeps = detected.manifests.flatMap((manifest) => manifest.dependencies);
  const dependencies = allDeps.slice(0, params.limit ?? DEFAULT_LIMIT);
  const warnings: string[] = [];
  const commands: WorkspacePackagePlanCommand[] = [];
  let planId: string | undefined;
  const packages = validatePackageSpecs(params.packages);
  if (action !== "list") {
    if (packages.length === 0) throw new Error(`workspace_package action=${action} requires packages.`);
    for (const manifest of detected.manifests) commands.push(packagePlanCommand(manifest, action, packages, params.group ?? "dependencies"));
    if (commands.length === 0) warnings.push("No matching workspace manifests found for package operation.");
    for (const command of commands) if (!command.supported && command.reason) warnings.push(command.reason);
    planId = hashPlan({ action, packages, group: params.group ?? "dependencies", commands: commands.map((c) => ({ provider: c.provider, cwd: c.cwd, argv: c.argv, supported: c.supported })) });
  }
  if (params.confirm && action !== "list") warnings.push("Apply is deferred for workspace_package MVP; review the argv plan and run only after explicit human approval outside this tool.");
  return { kind: "workspace_package", root: detected.root, scope: detected.scope, action, dependencies, planId, commands, applyDeferred: action !== "list", warnings, manifests: detected.manifests, truncated: allDeps.length > dependencies.length };
}

export function classifyWorkspaceShellCommand(command: string): WorkspaceShellCommandClassification | undefined {
  const trimmed = command.trim();
  if (!trimmed) return undefined;
  const cdPrefix = String.raw`(?:cd\s+(?:"[^"]+"|'[^']+'|[^\s;&|]+)\s*&&\s*)?`;
  const envPrefix = String.raw`(?:env\s+(?:[A-Za-z_][A-Za-z0-9_]*=[^\s;&|]+\s+)*)?`;
  const prefix = `^${cdPrefix}${envPrefix}`;
  const packagePattern = String.raw`${prefix}(?:bun\s+(?:add|remove|update)|npm\s+(?:install|uninstall|update)|pnpm\s+(?:add|remove|update)|yarn\s+(?:add|remove|upgrade)|uv\s+(?:add|remove|lock))\b`;
  if (new RegExp(packagePattern, "i").test(trimmed)) {
    return { surface: "workspace_package", reason: "Package manager mutations are covered by workspace_package dry-run plans; arbitrary package shell commands are blocked." };
  }
  const checkPattern = String.raw`${prefix}(?:(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:test|typecheck|lint|fmt|format|build|check)|(?:python|python3)\s+-m\s+(?:pytest|ruff|mypy|pyright)|(?:pytest|ruff|mypy|pyright)|uv\s+run\s+(?:pytest|ruff|mypy|pyright)|zig\s+(?:build|test|fmt))\b`;
  if (new RegExp(checkPattern, "i").test(trimmed)) {
    return { surface: "workspace_check", reason: "Workspace check commands are covered by workspace_check; use dryRun:true to inspect argv, then confirm:true to run bounded recipes." };
  }
  return undefined;
}

export function formatWorkspaceRows(name: string, headers: string[], rows: string[]): string {
  return `${name}[${rows.length}]{${headers.join(",")}}:\n${rows.length ? rows.map((row) => `  ${row}`).join("\n") : "  0 results"}`;
}

export { commandToString, quoteCell };
