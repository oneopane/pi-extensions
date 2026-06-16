import { readFile, readdir } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import type { ResolvedGraph } from "./types";

export type LogseqFileNameFormat = "legacy" | "triple-lowbar";

export interface DirectGraphConfig {
  hidden: string[];
  fileNameFormat: LogseqFileNameFormat;
  fileNameFormatExplicit: boolean;
  journalPageTitleFormat?: string;
  dateFormatter?: string;
}

export interface DirectGraphFile {
  absolutePath: string;
  relativePath: string;
  extension: string;
  kind: "page" | "journal" | "other";
}

export interface DirectPageEntry extends DirectGraphFile {
  kind: "page";
  title: string;
  canonicalTitle: string;
  fileName: string;
}

export interface DirectJournalEntry extends DirectGraphFile {
  kind: "journal";
  title: string;
  journalDay?: number;
  fileName: string;
}

const TEXT_EXTENSIONS = new Set([".md", ".markdown", ".org"]);
const ALWAYS_IGNORED = ["logseq/.recycle", "logseq/bak", "logseq/version-files"];
const ALWAYS_IGNORED_EXACT = new Set(["logseq/graphs-txid.edn", "logseq/pages-metadata.edn"]);

export async function readDirectGraphConfig(graph: ResolvedGraph): Promise<DirectGraphConfig> {
  const raw = await readFile(join(graph.logseqDir, "config.edn"), "utf8").catch(() => "");
  return parseDirectGraphConfig(raw);
}

export function parseDirectGraphConfig(raw: string): DirectGraphConfig {
  const fileNameFormatExplicit = /:file\/name-format\s+:(?:triple-lowbar|legacy)/u.test(raw);
  return {
    hidden: parseHidden(raw),
    fileNameFormat: /:file\/name-format\s+:triple-lowbar/u.test(raw) ? "triple-lowbar" : "legacy",
    fileNameFormatExplicit,
    journalPageTitleFormat: parseStringValue(raw, ":journal/page-title-format"),
    dateFormatter: parseStringValue(raw, ":date-formatter"),
  };
}

export async function discoverDirectGraphFiles(graph: ResolvedGraph, config?: DirectGraphConfig): Promise<DirectGraphFile[]> {
  const resolvedConfig = config ?? (await readDirectGraphConfig(graph));
  const files = await walkGraph(graph.root, graph.root);
  return files
    .map((absolutePath) => ({ absolutePath, relativePath: normalizeRelativePath(relative(graph.root, absolutePath)), extension: extname(absolutePath).toLowerCase() }))
    .filter((file) => TEXT_EXTENSIONS.has(file.extension))
    .filter((file) => !isIgnoredRelativePath(file.relativePath, resolvedConfig.hidden))
    .map((file) => ({ ...file, kind: classifyGraphFile(file.relativePath) }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

export async function listDirectPages(graph: ResolvedGraph, config?: DirectGraphConfig): Promise<DirectPageEntry[]> {
  const resolvedConfig = config ?? (await readDirectGraphConfig(graph));
  const files = await discoverDirectGraphFiles(graph, resolvedConfig);
  return files
    .filter((file): file is DirectGraphFile & { kind: "page" } => file.kind === "page")
    .map((file) => {
      const fileName = basename(file.relativePath);
      const title = pageTitleFromFile(fileName, resolvedConfig.fileNameFormat);
      return { ...file, kind: "page" as const, title, canonicalTitle: canonicalPageTitle(title), fileName };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export async function listDirectJournals(graph: ResolvedGraph, config?: DirectGraphConfig): Promise<DirectJournalEntry[]> {
  const resolvedConfig = config ?? (await readDirectGraphConfig(graph));
  const files = await discoverDirectGraphFiles(graph, resolvedConfig);
  return files
    .filter((file): file is DirectGraphFile & { kind: "journal" } => file.kind === "journal")
    .map((file) => {
      const fileName = basename(file.relativePath);
      const title = pageTitleFromFile(fileName, resolvedConfig.fileNameFormat);
      return { ...file, kind: "journal" as const, title, journalDay: journalDayFromTitle(title), fileName };
    })
    .sort((a, b) => (b.journalDay ?? 0) - (a.journalDay ?? 0) || b.title.localeCompare(a.title));
}

export function pageTitleFromFile(fileName: string, format: LogseqFileNameFormat): string {
  const extension = extname(fileName);
  const stem = basename(fileName, extension);
  if (/^contents$/iu.test(stem)) return "Contents";
  const decoded = safeDecodeURIComponent(stem);
  const namespaced = format === "triple-lowbar" ? decoded.replace(/___/gu, "/") : decoded.replace(/\./gu, "/");
  return namespaced.replace(/^\/+|\/+$/gu, "").normalize("NFC");
}

export function canonicalPageTitle(title: string): string {
  return title.trim().replace(/^\/+|\/+$/gu, "").normalize("NFC").toLowerCase();
}

export function journalDayFromTitle(title: string): number | undefined {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(title);
  const underscore = /^(\d{4})_(\d{2})_(\d{2})$/u.exec(title);
  const match = iso ?? underscore;
  if (!match) return undefined;
  const [, year, month, day] = match;
  return Number(`${year}${month}${day}`);
}

function parseHidden(raw: string): string[] {
  const match = /:hidden\s+\[([^\]]*)\]/su.exec(raw);
  if (!match?.[1]) return [];
  return [...match[1].matchAll(/"([^"]+)"/gu)].map((item) => item[1]).filter(Boolean);
}

function parseStringValue(raw: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const match = new RegExp(`${escaped}\\s+\"([^\"]+)\"`, "u").exec(raw);
  return match?.[1];
}

async function walkGraph(root: string, current: string): Promise<string[]> {
  const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const path = join(current, entry.name);
    const relativePath = normalizeRelativePath(relative(root, path));
    if (isAlwaysIgnored(relativePath)) continue;
    if (entry.isDirectory()) {
      files.push(...(await walkGraph(root, path)));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files;
}

function classifyGraphFile(relativePath: string): DirectGraphFile["kind"] {
  if (relativePath.startsWith("pages/")) return "page";
  if (relativePath.startsWith("journals/")) return "journal";
  return "other";
}

function isIgnoredRelativePath(relativePath: string, hidden: string[]): boolean {
  if (isAlwaysIgnored(relativePath)) return true;
  const rooted = `/${relativePath}`;
  return hidden.some((pattern) => {
    const normalized = pattern.startsWith("/") ? pattern : `/${pattern}`;
    return rooted === normalized || rooted.startsWith(`${normalized.replace(/\/+$/u, "")}/`);
  });
}

function isAlwaysIgnored(relativePath: string): boolean {
  const normalized = normalizeRelativePath(relativePath);
  if (normalized === ".DS_Store" || normalized.includes("/node_modules/") || normalized.startsWith("node_modules/")) return true;
  if (ALWAYS_IGNORED_EXACT.has(normalized)) return true;
  return ALWAYS_IGNORED.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`));
}

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/gu, "/");
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
