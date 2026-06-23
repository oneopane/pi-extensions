import { readFile } from "node:fs/promises";
import { canonicalPageTitle, readDirectGraphConfig, listDirectPages, pageTitleFromFile, type DirectPageEntry, type LogseqFileNameFormat } from "./directGraphDiscovery";
import { normalizePageArg, normalizePagePropertyValue } from "./pageArgs";
import type { ResolvedGraph } from "./types";

const SUPPORTED_EXTENSIONS = new Set([".md", ".markdown", ".org"]);

export interface PageFile {
  title: string;
  path: string;
  relativePath: string;
  fileName: string;
  extension: string;
}

export function titleToFileStem(title: string, format: LogseqFileNameFormat = "triple-lowbar"): string {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("Page title must be non-empty.");
  const namespaceSeparator = format === "legacy" ? "." : "___";
  return trimmed
    .replace(/[/\\]+/gu, namespaceSeparator)
    .replace(/[\u0000-\u001f<>:"|?*]+/gu, "_")
    .replace(/\s+/gu, " ")
    .replace(/^\.+$/u, "_")
    .trim();
}

export function titleToPageFileName(title: string, extension = ".md", format: LogseqFileNameFormat = "triple-lowbar"): string {
  const normalizedExtension = extension.startsWith(".") ? extension : `.${extension}`;
  if (!SUPPORTED_EXTENSIONS.has(normalizedExtension)) throw new Error(`Unsupported Logseq page extension: ${extension}`);
  return `${titleToFileStem(title, format)}${normalizedExtension}`;
}

export function fileStemToTitle(stem: string): string {
  return stem.replace(/___/gu, "/");
}

export async function listPageFiles(graph: ResolvedGraph): Promise<PageFile[]> {
  const config = await readDirectGraphConfig(graph);
  const pages = await listDirectPages(graph, config);
  return pages.map((page) => pageEntryToFile(page));
}

export async function findPageFile(graph: ResolvedGraph, title: string): Promise<PageFile | undefined> {
  const normalized = normalizeTitle(title);
  const config = await readDirectGraphConfig(graph);
  const directPages = await listDirectPages(graph, config);
  const byDiscoveredTitle = findPageByLookupTitle(directPages, config.fileNameFormat, normalized);
  if (byDiscoveredTitle) return byDiscoveredTitle;

  for (const page of directPages) {
    const file = pageEntryToFile(page);
    const content = await readFile(file.path, "utf8").catch(() => "");
    const propertyTitle = extractTitleProperty(content);
    if (propertyTitle && normalizeTitle(propertyTitle) === normalized) return { ...file, title: propertyTitle };
  }

  return undefined;
}

export async function suggestPageFiles(graph: ResolvedGraph, title: string, limit = 5): Promise<PageFile[]> {
  const normalized = normalizeTitle(title);
  if (!normalized) return [];
  const config = await readDirectGraphConfig(graph);
  const directPages = await listDirectPages(graph, config);
  const suggestions: Array<PageFile & { score: number }> = [];

  for (const page of directPages) {
    const file = pageEntryToFile(page);
    const content = await readFile(file.path, "utf8").catch(() => "");
    const lookupTitles = unique([...pageLookupTitles(page, config.fileNameFormat), extractTitleProperty(content)]);
    const best = lookupTitles
      .map((lookupTitle) => ({ title: lookupTitle, score: scoreTitleMatch(normalized, normalizeTitle(lookupTitle)) }))
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))[0];
    if (best) suggestions.push({ ...file, title: best.title, score: best.score });
  }

  return suggestions
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, Math.max(0, limit))
    .map(({ score: _score, ...suggestion }) => suggestion);
}

function findPageByLookupTitle(pages: DirectPageEntry[], format: LogseqFileNameFormat, normalized: string): PageFile | undefined {
  for (const page of pages) {
    for (const lookupTitle of pageLookupTitles(page, format)) {
      if (normalizeTitle(lookupTitle) === normalized) return pageEntryToFile(page, lookupTitle);
    }
  }
  return undefined;
}

function pageEntryToFile(page: DirectPageEntry, title = page.title): PageFile {
  return { title, path: page.absolutePath, relativePath: page.relativePath, fileName: page.fileName, extension: page.extension };
}

function pageLookupTitles(page: DirectPageEntry, format: LogseqFileNameFormat): string[] {
  return unique([
    page.title,
    pageTitleFromFile(page.fileName, format),
    pageTitleFromFile(page.fileName, "triple-lowbar"),
    pageTitleFromFile(page.fileName, "legacy"),
    pageTitleFromRelativePath(page.relativePath, format),
    pageTitleFromRelativePath(page.relativePath, "triple-lowbar"),
    pageTitleFromRelativePath(page.relativePath, "legacy"),
  ]);
}

function pageTitleFromRelativePath(relativePath: string, format: LogseqFileNameFormat): string {
  const parts = relativePath.replace(/\\/gu, "/").replace(/^(?:pages|journals)\//u, "").split("/").filter(Boolean);
  const leaf = parts.pop();
  if (!leaf) return "";
  const namespace = parts.map((part) => pageTitleFromFile(`${part}.md`, format));
  return [...namespace, pageTitleFromFile(leaf, format)].filter(Boolean).join("/").normalize("NFC");
}

function normalizeTitle(title: string): string {
  if (!title.trim()) return "";
  return canonicalPageTitle(normalizePageArg(title).page);
}

function scoreTitleMatch(requested: string, candidate: string): number {
  if (!requested || !candidate) return 0;
  if (candidate === requested) return 100;
  if (candidate.endsWith(`/${requested}`)) return 90;
  if (requested.endsWith(`/${candidate}`)) return 80;
  if (candidate.includes(requested)) return 70;

  const requestedBase = lastTitlePart(requested);
  const candidateBase = lastTitlePart(candidate);
  if (requestedBase && candidateBase === requestedBase) return 60;
  if (requestedBase && candidateBase.includes(requestedBase)) return 50;

  const tokens = requested.split(/[\s/_-]+/u).filter(Boolean);
  if (tokens.length > 0 && tokens.every((token) => candidate.includes(token))) return 40;
  return 0;
}

function lastTitlePart(title: string): string {
  return title.split("/").filter(Boolean).pop() ?? "";
}

function unique<T>(items: Array<T | undefined>): T[] {
  return [...new Set(items.filter((item): item is T => item !== undefined && item !== ""))];
}

function extractTitleProperty(content: string): string | undefined {
  for (const line of content.split(/\r?\n/u).slice(0, 20)) {
    const match = /^(?:title|alias)::\s*(.+)$/iu.exec(line.trim());
    if (match?.[1]) {
      try {
        return normalizePagePropertyValue(match[1]);
      } catch {
        return match[1].trim();
      }
    }
  }
  return undefined;
}
