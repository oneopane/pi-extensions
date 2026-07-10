import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import {
  assertSafeRelativePath,
  clipOneLinePreview,
  formatNextSteps,
  isSafeRelativePath,
  quoteCell,
  resolveScopedRoot,
  truncateText,
} from "../axi/index.js";

export type FsSearchMode = "content" | "path";
export type FsInventoryMode = "list" | "tree" | "counts";
export type FsInspectMode = "metadata" | "head" | "tail" | "range";
export type FsEntryType = "file" | "dir" | "symlink" | "other";
export type FsSearchEngine = "fff" | "rg" | "fallback";
export type FsSearchTotalRelation = "exact" | "lower-bound";
export type FsMutateAction = "mkdir" | "remove" | "move" | "copy" | "touch";

export interface FsContentMatch {
  path: string;
  line: number;
  preview: string;
  startLine?: number;
  endLine?: number;
  context?: string;
}

export interface FsPathMatch {
  path: string;
  type: FsEntryType;
  size: number;
  preview: string;
}

export interface FsSearchParams {
  root: string;
  query?: string;
  mode?: FsSearchMode;
  path?: string;
  regex?: boolean;
  caseSensitive?: boolean;
  fileGlob?: string;
  before?: number;
  after?: number;
  limit?: number;
  maxChars?: number;
  full?: boolean;
  depth?: number;
  includeHidden?: boolean;
  includeGenerated?: boolean;
  markdownOnly?: boolean;
  /** Opaque continuation token understood only by the Pi-facing indexed backend. */
  cursor?: string;
}

export interface FsSearchResult {
  kind: "fs_search";
  mode: FsSearchMode;
  query?: string;
  root: string;
  scope: string;
  total: number;
  files: number;
  dirs: number;
  items: Array<FsContentMatch | FsPathMatch>;
  truncated: boolean;
  engine: FsSearchEngine;
  /** Number of rows returned in this page. Legacy direct callers may omit it. */
  returned?: number;
  /** Exact for rg/fallback corpus scans; lower-bound for bounded FFF pages. */
  totalRelation?: FsSearchTotalRelation;
  /** Whether a process-local continuation cursor is available. */
  hasMore?: boolean;
  /** Opaque process-local continuation token supplied by the lifecycle adapter. */
  nextCursor?: string;
  /** Why the Pi-facing adapter selected the deterministic fallback backend. */
  fallbackReason?: string;
}

export interface FsInventoryParams {
  root: string;
  path?: string;
  mode?: FsInventoryMode;
  depth?: number;
  limit?: number;
  fileGlob?: string;
  includeHidden?: boolean;
  includeGenerated?: boolean;
  full?: boolean;
}

export interface FsEntry {
  path: string;
  type: FsEntryType;
  size: number;
  depth: number;
  extension?: string;
}

export interface FsInventoryResult {
  kind: "fs_inventory";
  mode: FsInventoryMode;
  root: string;
  scope: string;
  depth: number;
  total: number;
  files: number;
  dirs: number;
  symlinks: number;
  other: number;
  bytes: number;
  extensions: Array<{ extension: string; count: number }>;
  items: FsEntry[];
  tree: string[];
  truncated: boolean;
  scanTruncated: boolean;
  ignoredGenerated: boolean;
}

export interface FsInspectParams {
  root: string;
  path: string;
  mode?: FsInspectMode;
  startLine?: number;
  endLine?: number;
  lines?: number;
  maxChars?: number;
  full?: boolean;
}

export interface FsInspectResult {
  kind: "fs_inspect";
  mode: FsInspectMode;
  root: string;
  path: string;
  type: FsEntryType;
  exists: boolean;
  size?: number;
  modifiedMs?: number;
  linkTarget?: string;
  childCount?: number;
  totalLines?: number;
  startLine?: number;
  endLine?: number;
  text?: string;
  truncated?: boolean;
}

export interface FsMutateParams {
  root: string;
  action: FsMutateAction;
  path: string;
  to?: string;
  recursive?: boolean;
  dryRun?: boolean;
  confirm?: boolean;
}

export interface FsMutateResult {
  kind: "fs_mutate";
  action: FsMutateAction;
  root: string;
  path: string;
  to?: string;
  dryRun: true;
  wouldChange: boolean;
  supportedApply: false;
  notes: string[];
}

export interface FsBashCommandClassification {
  family: "search" | "inventory" | "inspect";
  command: string;
  tool: "fs_search" | "fs_inventory" | "fs_inspect";
  reason: string;
}

const DEFAULT_SEARCH_LIMIT = 50;
const DEFAULT_INVENTORY_LIMIT = 100;
const DEFAULT_PREVIEW_CHARS = 180;
const DEFAULT_SNIPPET_CHARS = 12_000;
const DEFAULT_INVENTORY_DEPTH = 2;
const DEFAULT_PATH_SEARCH_DEPTH = 8;
const DEFAULT_SCAN_LIMIT = 20_000;
const MAX_LIMIT = 500;
const MAX_DEPTH = 25;
const MAX_TEXT_FILE_BYTES = 20 * 1024 * 1024;
const GENERATED_DIRS = new Set([
  ".git",
  ".jj",
  ".hg",
  ".svn",
  ".pi",
  "node_modules",
  "vendor",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  "out",
  "target",
  ".turbo",
  ".cache",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "__pycache__",
  ".venv",
  "venv",
]);

export { isSafeRelativePath, resolveScopedRoot } from "../axi/index.js";

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) throw new Error("limit must be a non-negative finite number.");
  return Math.min(Math.floor(value), MAX_LIMIT);
}

function normalizePositive(value: number | undefined, fallback: number, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number.`);
  return Math.min(Math.floor(value), max);
}

function normalizeDepth(value: number | undefined, fallback: number): number {
  return normalizePositive(value, fallback, "depth", MAX_DEPTH);
}

function normalizeMaxChars(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) throw new Error("maxChars must be a positive finite number.");
  return Math.min(Math.floor(value), 100_000);
}

function assertSafeGlob(glob: string | undefined): void {
  if (glob === undefined) return;
  assertSafeRelativePath(glob, "fileGlob");
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function existingRealpath(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

function assertContainedByRealpath(rootAbs: string, targetAbs: string, label = "path"): void {
  const rootReal = existingRealpath(rootAbs) ?? rootAbs;
  const targetReal = existingRealpath(targetAbs);
  if (!targetReal) return;
  if (!isInside(rootReal, targetReal)) throw new Error(`${label} resolves outside the root.`);
}

function resolveExistingScope(root: string, path?: string): ReturnType<typeof resolveScopedRoot> {
  const scoped = resolveScopedRoot(root, path);
  if (existsSync(scoped.scopeAbs)) assertContainedByRealpath(scoped.root, scoped.scopeAbs, "path");
  return scoped;
}

function relPath(rootAbs: string, abs: string): string {
  const rel = relative(rootAbs, abs).split("\\").join("/");
  return rel || ".";
}

function kindOf(abs: string): FsEntryType {
  const st = lstatSync(abs);
  if (st.isFile()) return "file";
  if (st.isDirectory()) return "dir";
  if (st.isSymbolicLink()) return "symlink";
  return "other";
}

function globToRegExp(glob: string, caseSensitive = true): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, caseSensitive ? "" : "i");
}

function hasGlobMagic(value: string): boolean {
  return /[*?]/.test(value);
}

function globMatches(rel: string, glob: string, caseSensitive = true): boolean {
  const re = globToRegExp(glob, caseSensitive);
  return re.test(rel) || re.test(basename(rel));
}

function fileAllowed(rel: string, params: { fileGlob?: string; markdownOnly?: boolean; caseSensitive?: boolean }): boolean {
  if (params.markdownOnly && !/\.md$/i.test(rel)) return false;
  if (!params.fileGlob) return true;
  return globMatches(rel, params.fileGlob, params.caseSensitive !== false);
}

function shouldSkipDir(name: string, options: { includeHidden?: boolean; includeGenerated?: boolean }): boolean {
  if (!options.includeGenerated && GENERATED_DIRS.has(name)) return true;
  if (options.includeHidden === false && name.startsWith(".")) return true;
  return false;
}

function walkEntries(
  scopeAbs: string,
  rootAbs: string,
  options: { maxDepth: number; includeHidden?: boolean; includeGenerated?: boolean; fileGlob?: string; markdownOnly?: boolean; caseSensitive?: boolean; scanLimit?: number },
): { entries: FsEntry[]; scanTruncated: boolean } {
  if (!existsSync(scopeAbs)) return { entries: [], scanTruncated: false };
  assertContainedByRealpath(rootAbs, scopeAbs, "path");
  const entries: FsEntry[] = [];
  const scanLimit = options.scanLimit ?? DEFAULT_SCAN_LIMIT;
  let scanTruncated = false;

  const addEntry = (abs: string, depth: number): FsEntry | undefined => {
    let st;
    try {
      st = lstatSync(abs);
    } catch {
      return undefined;
    }
    const type: FsEntryType = st.isFile() ? "file" : st.isDirectory() ? "dir" : st.isSymbolicLink() ? "symlink" : "other";
    const rel = relPath(rootAbs, abs);
    if (type === "file" && !fileAllowed(rel, options)) return undefined;
    const extension = type === "file" ? (extname(rel).toLowerCase() || "[none]") : undefined;
    return { path: rel, type, size: st.size, depth, extension };
  };

  const visit = (abs: string, depth: number): void => {
    if (entries.length >= scanLimit) {
      scanTruncated = true;
      return;
    }
    const type = kindOf(abs);
    if (depth > 0) {
      const entry = addEntry(abs, depth);
      if (entry) entries.push(entry);
    } else if (type !== "dir") {
      const entry = addEntry(abs, 0);
      if (entry) entries.push(entry);
      return;
    }
    if (type !== "dir" || depth >= options.maxDepth) return;
    let children;
    try {
      children = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    children.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const child of children) {
      if (entries.length >= scanLimit) {
        scanTruncated = true;
        break;
      }
      if (child.isDirectory() && shouldSkipDir(child.name, options)) continue;
      if (options.includeHidden === false && child.name.startsWith(".")) continue;
      visit(resolve(abs, child.name), depth + 1);
    }
  };

  visit(scopeAbs, 0);
  return { entries, scanTruncated };
}

function contextForMatch(rootAbs: string, item: FsContentMatch, before: number, after: number, maxChars: number, full?: boolean): FsContentMatch {
  if (before <= 0 && after <= 0) return item;
  try {
    const abs = resolve(rootAbs, item.path);
    assertContainedByRealpath(rootAbs, abs, "path");
    const lines = readFileSync(abs, "utf-8").split(/\r?\n/);
    const start = Math.max(1, item.line - before);
    const end = Math.min(lines.length, item.line + after);
    const numbered = lines.slice(start - 1, end).map((line, index) => `${start + index}: ${line}`).join("\n");
    const truncated = truncateText(numbered, maxChars, full);
    return { ...item, startLine: start, endLine: end, context: truncated.text };
  } catch {
    return item;
  }
}

function augmentContext(items: FsContentMatch[], params: FsSearchParams, rootAbs: string, maxChars: number): FsContentMatch[] {
  const before = normalizePositive(params.before, 0, "before", 100);
  const after = normalizePositive(params.after, 0, "after", 100);
  if (before <= 0 && after <= 0) return items;
  return items.map((item) => contextForMatch(rootAbs, item, before, after, maxChars, params.full));
}

function parseRgJson(stdout: string, params: FsSearchParams, rootAbs: string, limit: number, maxChars: number): FsSearchResult {
  const items: FsContentMatch[] = [];
  const files = new Set<string>();
  let total = 0;
  for (const raw of stdout.split(/\r?\n/).filter(Boolean)) {
    let event: any;
    try {
      event = JSON.parse(raw);
    } catch {
      continue;
    }
    if (event.type !== "match") continue;
    const pathText = String(event.data?.path?.text ?? "");
    const abs = resolve(rootAbs, pathText);
    const rel = relPath(rootAbs, abs);
    if (rel.startsWith("..")) continue;
    const line = Number(event.data?.line_number ?? 0);
    const text = String(event.data?.lines?.text ?? "").replace(/\r?\n$/, "");
    total++;
    files.add(rel);
    if (items.length < limit) items.push({ path: rel, line, preview: clipOneLinePreview(text, maxChars, params.full) });
  }
  const withContext = augmentContext(items, params, rootAbs, maxChars);
  return { kind: "fs_search", mode: "content", query: params.query, root: rootAbs, scope: params.path ?? ".", total, files: files.size, dirs: 0, items: withContext, truncated: total > items.length, engine: "rg" };
}

function runFallbackContentSearch(params: FsSearchParams, scopeAbs: string, rootAbs: string, limit: number, maxChars: number): FsSearchResult {
  const query = params.query?.trim();
  if (!query) throw new Error("fs_search mode=content requires query.");
  let re: RegExp | undefined;
  if (params.regex) re = new RegExp(query, params.caseSensitive ? "" : "i");
  const needle = params.caseSensitive ? query : query.toLowerCase();
  const { entries } = walkEntries(scopeAbs, rootAbs, {
    maxDepth: MAX_DEPTH,
    includeGenerated: params.includeGenerated,
    includeHidden: params.includeHidden ?? true,
    fileGlob: params.fileGlob,
    markdownOnly: params.markdownOnly,
    caseSensitive: params.caseSensitive,
    scanLimit: DEFAULT_SCAN_LIMIT,
  });
  const items: FsContentMatch[] = [];
  const files = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    if (entry.type !== "file") continue;
    const abs = resolve(rootAbs, entry.path);
    if (entry.size > MAX_TEXT_FILE_BYTES) continue;
    let text = "";
    try {
      text = readFileSync(abs, "utf-8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      const matched = re ? re.test(line) : (params.caseSensitive ? line : line.toLowerCase()).includes(needle);
      if (!matched) return;
      total++;
      files.add(entry.path);
      if (items.length < limit) items.push({ path: entry.path, line: index + 1, preview: clipOneLinePreview(line, maxChars, params.full) });
    });
  }
  const withContext = augmentContext(items, params, rootAbs, maxChars);
  return { kind: "fs_search", mode: "content", query, root: rootAbs, scope: params.path ?? ".", total, files: files.size, dirs: 0, items: withContext, truncated: total > items.length, engine: "fallback" };
}

function rgIgnoreGlobs(): string[] {
  return [...GENERATED_DIRS].flatMap((dir) => ["--glob", `!**/${dir}/**`]);
}

function runContentSearch(params: FsSearchParams): FsSearchResult {
  const query = params.query?.trim();
  if (!query) throw new Error("fs_search mode=content requires query.");
  assertSafeGlob(params.fileGlob);
  const limit = normalizeLimit(params.limit, DEFAULT_SEARCH_LIMIT);
  const maxChars = normalizeMaxChars(params.maxChars, DEFAULT_PREVIEW_CHARS);
  const scoped = resolveExistingScope(params.root, params.path);
  if (!existsSync(scoped.scopeAbs)) return { kind: "fs_search", mode: "content", query, root: scoped.root, scope: scoped.scopeRel, total: 0, files: 0, dirs: 0, items: [], truncated: false, engine: "fallback" };
  const args = ["--json", "--line-number", "--color", "never", "--no-heading"];
  if (!params.regex) args.push("--fixed-strings");
  if (!params.caseSensitive) args.push("--ignore-case");
  if (params.includeHidden ?? true) args.push("--hidden");
  if (!params.includeGenerated) args.push(...rgIgnoreGlobs());
  if (params.markdownOnly) args.push("--glob", "*.md");
  if (params.fileGlob) args.push("--glob", params.fileGlob);
  args.push(query, scoped.scopeAbs);
  const rg = spawnSync("rg", args, { cwd: scoped.root, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 });
  if (rg.error && (rg.error as NodeJS.ErrnoException).code === "ENOENT") return { ...runFallbackContentSearch({ ...params, query }, scoped.scopeAbs, scoped.root, limit, maxChars), scope: scoped.scopeRel };
  if (rg.status === 1) return { kind: "fs_search", mode: "content", query, root: scoped.root, scope: scoped.scopeRel, total: 0, files: 0, dirs: 0, items: [], truncated: false, engine: "rg" };
  if (rg.status !== 0) return { ...runFallbackContentSearch({ ...params, query }, scoped.scopeAbs, scoped.root, limit, maxChars), scope: scoped.scopeRel };
  const parsed = parseRgJson(rg.stdout, { ...params, query }, scoped.root, limit, maxChars);
  return { ...parsed, scope: scoped.scopeRel };
}

function pathEntryMatches(entry: FsEntry, query: string | undefined, params: FsSearchParams): boolean {
  if (entry.type === "file" && !fileAllowed(entry.path, params)) return false;
  if (!query) return entry.type === "file" && Boolean(params.fileGlob);
  const haystackPath = params.caseSensitive ? entry.path : entry.path.toLowerCase();
  const haystackName = params.caseSensitive ? basename(entry.path) : basename(entry.path).toLowerCase();
  const needle = params.caseSensitive ? query : query.toLowerCase();
  if (params.regex) {
    const re = new RegExp(query, params.caseSensitive ? "" : "i");
    return re.test(entry.path) || re.test(basename(entry.path));
  }
  if (hasGlobMagic(query)) return globMatches(entry.path, query, params.caseSensitive !== false);
  return haystackPath.includes(needle) || haystackName.includes(needle);
}

function runPathSearch(params: FsSearchParams): FsSearchResult {
  const query = params.query?.trim();
  if (!query && !params.fileGlob) throw new Error("fs_search mode=path requires query or fileGlob.");
  assertSafeGlob(params.fileGlob);
  const limit = normalizeLimit(params.limit, DEFAULT_SEARCH_LIMIT);
  const maxChars = normalizeMaxChars(params.maxChars, DEFAULT_PREVIEW_CHARS);
  const depth = normalizeDepth(params.depth, DEFAULT_PATH_SEARCH_DEPTH);
  const scoped = resolveExistingScope(params.root, params.path);
  if (!existsSync(scoped.scopeAbs)) return { kind: "fs_search", mode: "path", query, root: scoped.root, scope: scoped.scopeRel, total: 0, files: 0, dirs: 0, items: [], truncated: false, engine: "fallback" };
  const { entries } = walkEntries(scoped.scopeAbs, scoped.root, {
    maxDepth: depth,
    includeGenerated: params.includeGenerated,
    includeHidden: params.includeHidden ?? true,
    fileGlob: params.fileGlob,
    markdownOnly: params.markdownOnly,
    caseSensitive: params.caseSensitive,
    scanLimit: DEFAULT_SCAN_LIMIT,
  });
  const matches = entries.filter((entry) => pathEntryMatches(entry, query, params));
  const items: FsPathMatch[] = matches.slice(0, limit).map((entry) => ({ path: entry.path, type: entry.type, size: entry.size, preview: clipOneLinePreview(entry.path, maxChars, params.full) }));
  return {
    kind: "fs_search",
    mode: "path",
    query,
    root: scoped.root,
    scope: scoped.scopeRel,
    total: matches.length,
    files: matches.filter((entry) => entry.type === "file").length,
    dirs: matches.filter((entry) => entry.type === "dir").length,
    items,
    truncated: matches.length > items.length,
    engine: "fallback",
  };
}

/** Resolves and realpath-checks a content-search scope before a native backend sees it. */
export function resolveFsSearchScope(root: string, path?: string): ReturnType<typeof resolveScopedRoot> {
  return resolveExistingScope(root, path);
}

export function runFsSearch(params: FsSearchParams): FsSearchResult {
  const mode = params.mode ?? "content";
  if (mode === "path") return runPathSearch(params);
  return runContentSearch({ ...params, mode: "content" });
}

export function runFsInventory(params: FsInventoryParams): FsInventoryResult {
  assertSafeGlob(params.fileGlob);
  const mode = params.mode ?? "list";
  const depth = normalizeDepth(params.depth, DEFAULT_INVENTORY_DEPTH);
  const limit = normalizeLimit(params.limit, DEFAULT_INVENTORY_LIMIT);
  const scoped = resolveExistingScope(params.root, params.path);
  if (!existsSync(scoped.scopeAbs)) throw new Error(`Path not found: ${scoped.scopeRel}`);
  const { entries, scanTruncated } = walkEntries(scoped.scopeAbs, scoped.root, {
    maxDepth: depth,
    includeGenerated: params.includeGenerated,
    includeHidden: params.includeHidden ?? true,
    fileGlob: params.fileGlob,
    caseSensitive: true,
    scanLimit: params.full ? DEFAULT_SCAN_LIMIT * 5 : DEFAULT_SCAN_LIMIT,
  });
  const files = entries.filter((entry) => entry.type === "file");
  const dirs = entries.filter((entry) => entry.type === "dir");
  const symlinks = entries.filter((entry) => entry.type === "symlink");
  const other = entries.filter((entry) => entry.type === "other");
  const extCounts = new Map<string, number>();
  for (const file of files) extCounts.set(file.extension ?? "[none]", (extCounts.get(file.extension ?? "[none]") ?? 0) + 1);
  const extensions = [...extCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([extension, count]) => ({ extension, count }));
  const items = entries.slice(0, limit);
  const tree = items.map((entry) => `${"  ".repeat(Math.max(0, entry.depth - 1))}${basename(entry.path)}${entry.type === "dir" ? "/" : ""}`);
  return {
    kind: "fs_inventory",
    mode,
    root: scoped.root,
    scope: scoped.scopeRel,
    depth,
    total: entries.length,
    files: files.length,
    dirs: dirs.length,
    symlinks: symlinks.length,
    other: other.length,
    bytes: files.reduce((sum, entry) => sum + entry.size, 0),
    extensions,
    items,
    tree,
    truncated: entries.length > items.length,
    scanTruncated,
    ignoredGenerated: !params.includeGenerated,
  };
}

function readTextForInspect(abs: string, size: number): string {
  if (size > MAX_TEXT_FILE_BYTES) throw new Error(`File is too large for fs_inspect text modes (${size} bytes; max ${MAX_TEXT_FILE_BYTES}).`);
  return readFileSync(abs, "utf-8");
}

function lineCount(text: string): number {
  if (text.length === 0) return 0;
  return text.split(/\r?\n/).length;
}

export function runFsInspect(params: FsInspectParams): FsInspectResult {
  if (!params.path) throw new Error("fs_inspect requires path.");
  const mode = params.mode ?? "metadata";
  const scoped = resolveExistingScope(params.root, params.path);
  if (!existsSync(scoped.scopeAbs)) return { kind: "fs_inspect", mode, root: scoped.root, path: scoped.scopeRel, type: "other", exists: false };
  assertContainedByRealpath(scoped.root, scoped.scopeAbs, "path");
  const st = lstatSync(scoped.scopeAbs);
  const type: FsEntryType = st.isFile() ? "file" : st.isDirectory() ? "dir" : st.isSymbolicLink() ? "symlink" : "other";
  const base: FsInspectResult = { kind: "fs_inspect", mode, root: scoped.root, path: scoped.scopeRel, type, exists: true, size: st.size, modifiedMs: st.mtimeMs };
  if (type === "symlink") {
    try {
      base.linkTarget = readlinkSync(scoped.scopeAbs);
    } catch {}
  }
  if (type === "dir") {
    try {
      base.childCount = readdirSync(scoped.scopeAbs).length;
    } catch {
      base.childCount = 0;
    }
    return base;
  }
  if (type !== "file") return base;
  const maxChars = normalizeMaxChars(params.maxChars, DEFAULT_SNIPPET_CHARS);
  const text = readTextForInspect(scoped.scopeAbs, st.size);
  const lines = text.split(/\r?\n/);
  base.totalLines = lineCount(text);
  if (mode === "metadata") return base;
  const count = normalizePositive(params.lines, mode === "range" ? 40 : 40, "lines", 1_000);
  let start = 1;
  let end = Math.min(lines.length, count);
  if (mode === "tail") {
    end = lines.length;
    start = Math.max(1, lines.length - count + 1);
  } else if (mode === "range") {
    start = Math.max(1, normalizePositive(params.startLine, 1, "startLine", Number.MAX_SAFE_INTEGER));
    end = params.endLine !== undefined ? Math.max(start, normalizePositive(params.endLine, start, "endLine", Number.MAX_SAFE_INTEGER)) : Math.min(lines.length, start + count - 1);
    end = Math.min(lines.length, end);
  }
  const numbered = lines.slice(start - 1, end).map((line, index) => `${start + index}: ${line}`).join("\n");
  const truncated = truncateText(numbered, maxChars, params.full);
  return { ...base, startLine: start, endLine: end, text: truncated.text, truncated: truncated.truncated };
}

export function runFsMutate(params: FsMutateParams): FsMutateResult {
  if (!params.path) throw new Error("fs_mutate requires path.");
  if (!params.dryRun) throw new Error("fs_mutate is dry-run-only in this MVP. Pass dryRun:true to preview, or use purpose-built write/edit tools for confirmed content edits.");
  const scoped = resolveScopedRoot(params.root, params.path);
  assertContainedByRealpath(scoped.root, scoped.scopeAbs, "path");
  let toRel: string | undefined;
  if (params.action === "move" || params.action === "copy") {
    if (!params.to) throw new Error(`fs_mutate action=${params.action} requires to.`);
    const to = resolveScopedRoot(params.root, params.to);
    assertContainedByRealpath(to.root, to.scopeAbs, "to");
    toRel = to.scopeRel;
  }
  const exists = existsSync(scoped.scopeAbs);
  const notes = ["dry-run-only MVP; no filesystem mutation was performed"];
  if ((params.action === "remove" || params.action === "move" || params.action === "copy") && !exists) notes.push("source path does not exist");
  if (params.confirm) notes.push("confirm was ignored because apply is not supported in this MVP");
  return {
    kind: "fs_mutate",
    action: params.action,
    root: scoped.root,
    path: scoped.scopeRel,
    to: toRel,
    dryRun: true,
    wouldChange: params.action === "mkdir" || params.action === "touch" ? !exists : exists,
    supportedApply: false,
    notes,
  };
}

function formatContentRows(items: Array<FsContentMatch | FsPathMatch>): string[] {
  const content = items as FsContentMatch[];
  return content.length ? content.map((item) => `  ${item.path},${item.line},${quoteCell(item.preview)}`) : ["  0 results"];
}

function formatPathRows(items: Array<FsContentMatch | FsPathMatch>): string[] {
  const paths = items as FsPathMatch[];
  return paths.length ? paths.map((item) => `  ${item.path},${item.type},${item.size},${quoteCell(item.preview)}`) : ["  0 results"];
}

export function formatFsSearchResult(result: FsSearchResult, nextSteps: string[] = []): string {
  const rows = result.mode === "content" ? formatContentRows(result.items) : formatPathRows(result.items);
  const header = result.mode === "content" ? `items[${result.items.length}]{path,line,preview}:` : `items[${result.items.length}]{path,type,size,preview}:`;
  return [
    "fs_search:",
    `  mode: ${result.mode}`,
    ...(result.query !== undefined ? [`  query: ${result.query}`] : []),
    `  scope: ${result.scope}`,
    `  total: ${result.totalRelation === "lower-bound" ? `>=${result.total}` : result.total}`,
    ...(result.returned !== undefined ? [`  returned: ${result.returned}`] : []),
    ...(result.hasMore !== undefined ? [`  has_more: ${result.hasMore}`] : []),
    `  files: ${result.files}`,
    ...(result.mode === "path" ? [`  dirs: ${result.dirs}`] : []),
    `  engine: ${result.engine}`,
    `  truncated: ${result.truncated}`,
    header,
    ...rows,
  ].join("\n") + formatNextSteps(nextSteps);
}

export function formatFsInventoryResult(result: FsInventoryResult, nextSteps: string[] = []): string {
  const base = [
    "fs_inventory:",
    `  mode: ${result.mode}`,
    `  scope: ${result.scope}`,
    `  depth: ${result.depth}`,
    `  total: ${result.total}`,
    `  files: ${result.files}`,
    `  dirs: ${result.dirs}`,
    `  symlinks: ${result.symlinks}`,
    `  bytes: ${result.bytes}`,
    `  ignored_generated: ${result.ignoredGenerated}`,
    `  truncated: ${result.truncated || result.scanTruncated}`,
  ];
  if (result.mode === "counts") {
    const rows = result.extensions.length ? result.extensions.map((item) => `  ${item.extension},${item.count}`) : ["  0 results"];
    return [...base, `extensions[${result.extensions.length}]{extension,count}:`, ...rows].join("\n") + formatNextSteps(nextSteps);
  }
  if (result.mode === "tree") {
    const rows = result.tree.length ? result.tree.map((line) => `  ${line}`) : ["  0 results"];
    return [...base, `tree[${result.tree.length}]{path}:`, ...rows].join("\n") + formatNextSteps(nextSteps);
  }
  const rows = result.items.length ? result.items.map((item) => `  ${item.path},${item.type},${item.size}`) : ["  0 results"];
  return [...base, `items[${result.items.length}]{path,type,size}:`, ...rows].join("\n") + formatNextSteps(nextSteps);
}

export function formatFsInspectResult(result: FsInspectResult, nextSteps: string[] = []): string {
  const base = [
    "fs_inspect:",
    `  path: ${result.path}`,
    `  mode: ${result.mode}`,
    `  exists: ${result.exists}`,
    `  type: ${result.type}`,
    ...(result.size !== undefined ? [`  bytes: ${result.size}`] : []),
    ...(result.totalLines !== undefined ? [`  lines: ${result.totalLines}`] : []),
    ...(result.childCount !== undefined ? [`  children: ${result.childCount}`] : []),
    ...(result.linkTarget !== undefined ? [`  link_target: ${result.linkTarget}`] : []),
  ];
  if (!result.text) return base.join("\n") + formatNextSteps(nextSteps);
  return [
    ...base,
    `  range: ${result.startLine}-${result.endLine}`,
    `  truncated: ${result.truncated === true}`,
    "content: |-",
    ...result.text.split("\n").map((line) => `  ${line}`),
  ].join("\n") + formatNextSteps(nextSteps);
}

export function formatFsMutateResult(result: FsMutateResult, nextSteps: string[] = []): string {
  return [
    "fs_mutate:",
    "  dry_run: true",
    `  action: ${result.action}`,
    `  path: ${result.path}`,
    ...(result.to ? [`  to: ${result.to}`] : []),
    `  would_change: ${result.wouldChange}`,
    `  supported_apply: ${result.supportedApply}`,
    `notes[${result.notes.length}]{note}:`,
    ...result.notes.map((note) => `  ${note}`),
  ].join("\n") + formatNextSteps(nextSteps);
}

export { adaptFffContentPage, planFffContentSearch, type FsFffGrepMatch, type FsFffPageInput, type FsFffQueryPlan, type FsFffValidatedScope } from "./fff.js";

export function classifyFsBashCommand(command: string): FsBashCommandClassification | undefined {
  const trimmed = command.trim();
  if (!trimmed) return undefined;
  if (/[<>]/.test(trimmed)) return undefined;
  if (/\b(rm|mv|cp|touch|mkdir|rmdir|chmod|chown|truncate|tee|sed|perl|python|python3|node|bun|deno|ruby)\b/i.test(trimmed)) return undefined;
  const cdPrefix = String.raw`(?:cd\s+(?:"[^"]+"|'[^']+'|[^\s;&|]+)\s*&&\s*)?`;
  const match = trimmed.match(new RegExp(`^${cdPrefix}(rg|grep|fd|find|ls|tree|stat|du|wc|head|tail|nl|cat)\\b`, "i"));
  if (!match) return undefined;
  const primary = match[1].toLowerCase();
  if (["rg", "grep", "fd"].includes(primary)) return { family: "search", command: primary, tool: "fs_search", reason: "Raw repository search commands are covered by bounded fs_search." };
  if (primary === "find") return { family: "inventory", command: primary, tool: "fs_inventory", reason: "Raw find/file inventory commands are covered by bounded fs_inventory or fs_search mode=path." };
  if (["ls", "tree", "du"].includes(primary)) return { family: "inventory", command: primary, tool: "fs_inventory", reason: "Raw file inventory commands are covered by bounded fs_inventory." };
  return { family: "inspect", command: primary, tool: "fs_inspect", reason: "Raw file inspection commands are covered by bounded fs_inspect." };
}
