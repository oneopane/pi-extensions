import { readFile } from "node:fs/promises";
import { readDirectGraphConfig, listDirectPages, type LogseqFileNameFormat } from "./directGraphDiscovery";
import type { ResolvedGraph } from "./types";

const SUPPORTED_EXTENSIONS = new Set([".md", ".markdown", ".org"]);

export interface PageFile {
  title: string;
  path: string;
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
  return pages.map((page) => ({ title: page.title, path: page.absolutePath, fileName: page.fileName, extension: page.extension }));
}

export async function findPageFile(graph: ResolvedGraph, title: string): Promise<PageFile | undefined> {
  const normalized = normalizeTitle(title);
  const config = await readDirectGraphConfig(graph);
  const directPages = await listDirectPages(graph, config);
  const pages = directPages.map((page) => ({ title: page.title, path: page.absolutePath, fileName: page.fileName, extension: page.extension }));
  const byFileName = pages.find((page) => normalizeTitle(page.title) === normalized);
  if (byFileName) return byFileName;

  for (const page of pages) {
    const content = await readFile(page.path, "utf8").catch(() => "");
    const propertyTitle = extractTitleProperty(content);
    if (propertyTitle && normalizeTitle(propertyTitle) === normalized) return { ...page, title: propertyTitle };
  }

  return undefined;
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase();
}

function extractTitleProperty(content: string): string | undefined {
  for (const line of content.split(/\r?\n/u).slice(0, 20)) {
    const match = /^(?:title|alias)::\s*(.+)$/iu.exec(line.trim());
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}
