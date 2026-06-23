import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { findPageFile } from "./filename";
import { canonicalPageTitle, listDirectPages, type DirectPageEntry } from "./directGraphDiscovery";
import type { ResolvedGraph } from "./types";

export interface DirectBlock {
  id: string;
  uuid?: string;
  content: string;
  marker?: string;
  priority?: string;
  scheduled?: DirectDateToken;
  deadline?: DirectDateToken;
  level: number;
  lineStart: number;
  lineEnd: number;
  page: string;
  filePath: string;
  refs: string[];
  tags: string[];
  blockRefs: string[];
  properties: Record<string, string | boolean | number>;
  children: DirectBlock[];
}

export interface DirectDateToken {
  raw: string;
  normalized?: string;
}

export interface DirectPageMetadata {
  aliases: string[];
  tags: string[];
  properties: Record<string, string | boolean | number>;
  pathRefs: string[];
}

export interface DirectIndexWarning {
  code: "duplicate-uuid";
  uuid: string;
  blocks: Array<{ page: string; blockId: string; filePath: string; lineStart: number }>;
}

export interface DirectPageBlocks {
  page: string;
  canonicalPage: string;
  filePath: string;
  metadata: DirectPageMetadata;
  warnings: DirectIndexWarning[];
  blocks: DirectBlock[];
}

const MARKERS = new Set(["NOW", "LATER", "TODO", "DOING", "DONE", "WAITING", "WAIT", "CANCELED", "CANCELLED", "IN-PROGRESS"]);

export async function getDirectPageBlocks(graph: ResolvedGraph, pageTitle: string): Promise<DirectPageBlocks | undefined> {
  const pageFile = await findPageFile(graph, pageTitle);
  if (!pageFile) return undefined;
  const raw = await readFile(pageFile.path, "utf8");
  const page = pageFile.title;
  const filePath = relative(graph.root, pageFile.path);
  return buildDirectPageBlocks(page, canonicalPageTitle(page), filePath, raw);
}

export async function indexDirectGraphBlocks(graph: ResolvedGraph): Promise<DirectPageBlocks[]> {
  const pages = await listDirectPages(graph);
  const indexed: DirectPageBlocks[] = [];
  for (const page of pages) {
    indexed.push(await indexDirectPageEntry(page, graph.root));
  }
  const warnings = duplicateUuidWarnings(indexed.flatMap((page) => page.blocks));
  for (const page of indexed) page.warnings = warnings.filter((warning) => warning.blocks.some((block) => block.filePath === page.filePath));
  return indexed;
}

export interface DirectBlockSearchMatch {
  page: string;
  blockId: string;
  uuid?: string;
  lineStart: number;
  content: string;
  filePath: string;
}

export async function searchDirectBlocks(graph: ResolvedGraph, query: string, limit = 25): Promise<{ query: string; matches: DirectBlockSearchMatch[]; truncated: boolean }> {
  const needle = query.trim().toLowerCase();
  if (!needle) throw new Error("Block search query must be non-empty.");
  return queryBlocks(graph, limit, (block) => block.content.toLowerCase().includes(needle), { query: query.trim() });
}

export async function queryDirectTasks(graph: ResolvedGraph, limit = 25) {
  return queryBlocks(graph, limit, (block) => Boolean(block.marker && block.marker !== "DONE" && block.marker !== "CANCELED" && block.marker !== "CANCELLED"), { query: "tasks" });
}

export async function queryDirectAgenda(graph: ResolvedGraph, date?: string, limit = 25) {
  return queryBlocks(graph, limit, (block) => {
    if (!block.scheduled && !block.deadline) return false;
    return date ? block.scheduled?.normalized === date || block.deadline?.normalized === date : true;
  }, { query: date ? `agenda:${date}` : "agenda" });
}

export async function queryDirectPageRefs(graph: ResolvedGraph, page: string, limit = 25) {
  const canonical = canonicalPageTitle(page);
  return queryBlocks(graph, limit, (block) => block.refs.some((ref) => canonicalPageTitle(ref) === canonical), { query: `page-ref:${page}` });
}

export const queryDirectBacklinks = queryDirectPageRefs;

export async function queryDirectBlockBacklinks(graph: ResolvedGraph, uuid: string, limit = 25) {
  return queryBlocks(graph, limit, (block) => block.blockRefs.includes(uuid), { query: `block-ref:${uuid}` });
}

export async function queryDirectProperties(graph: ResolvedGraph, key: string, value?: string, limit = 25) {
  const normalizedKey = normalizePropertyKey(key);
  return queryBlocks(graph, limit, (block) => {
    const property = block.properties[normalizedKey];
    if (property === undefined) return false;
    return value === undefined ? true : String(property) === value;
  }, { query: value === undefined ? `property:${normalizedKey}` : `property:${normalizedKey}=${value}` });
}

export async function queryDirectNamespaces(graph: ResolvedGraph, namespace?: string, limit = 100) {
  const pages = await indexDirectGraphBlocks(graph);
  const prefix = namespace ? `${namespace.replace(/\/+$/u, "")}/` : undefined;
  const matches = unique(pages
    .flatMap((page) => namespaceLookupTitles(page))
    .filter((page) => page.includes("/"))
    .filter((page) => !prefix || page === namespace || page.startsWith(prefix)))
    .slice(0, limit);
  return { query: namespace ? `namespace:${namespace}` : "namespaces", matches, truncated: matches.length >= limit };
}

function namespaceLookupTitles(page: DirectPageBlocks): string[] {
  const stem = page.filePath.replace(/^pages\//u, "").replace(/\.[^.]+$/u, "");
  return unique([
    page.page,
    stem.replace(/___/gu, "/"),
    stem.replace(/\./gu, "/"),
  ]);
}

async function queryBlocks(graph: ResolvedGraph, limit: number, predicate: (block: DirectBlock) => boolean, extra: { query: string }): Promise<{ query: string; matches: DirectBlockSearchMatch[]; truncated: boolean }> {
  const pages = await indexDirectGraphBlocks(graph);
  const matches: DirectBlockSearchMatch[] = [];
  for (const page of pages) {
    for (const block of flattenBlocks(page.blocks)) {
      if (!predicate(block)) continue;
      matches.push({ page: page.page, blockId: block.id, uuid: block.uuid, lineStart: block.lineStart, content: block.content, filePath: page.filePath });
      if (matches.length >= limit) return { ...extra, matches, truncated: true };
    }
  }
  return { ...extra, matches, truncated: false };
}

async function indexDirectPageEntry(page: DirectPageEntry, graphRoot: string): Promise<DirectPageBlocks> {
  const raw = await readFile(page.absolutePath, "utf8").catch(() => "");
  return buildDirectPageBlocks(page.title, page.canonicalTitle, relative(graphRoot, page.absolutePath), raw);
}

function buildDirectPageBlocks(page: string, canonicalPage: string, filePath: string, raw: string): DirectPageBlocks {
  const metadata = extractPageMetadata(raw, page, filePath);
  const blocks = parseMarkdownBlocks(raw, { page, filePath, inheritedRefs: metadata.pathRefs });
  return { page, canonicalPage, filePath, metadata, warnings: duplicateUuidWarnings(blocks), blocks };
}

function parseMarkdownBlocks(raw: string, context: { page: string; filePath: string; inheritedRefs: string[] }): DirectBlock[] {
  const lines = raw.split(/\r?\n/u);
  const roots: DirectBlock[] = [];
  const stack: DirectBlock[] = [];
  let current: DirectBlock | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = /^(\s*)-\s?(.*)$/u.exec(line);
    const headingMatch = /^(\*+)\s+(.*)$/u.exec(line);
    if (match || headingMatch) {
      const level = match ? indentationLevel(match[1] ?? "") : (headingMatch?.[1]?.length ?? 1) - 1;
      const content = match ? match[2] ?? "" : headingMatch?.[2] ?? "";
      const block = buildBlock(content, level, index + 1, context);
      while (stack.length > level) stack.pop();
      const parent = stack[level - 1];
      if (parent) parent.children.push(block);
      else roots.push(block);
      stack[level] = block;
      stack.length = level + 1;
      current = block;
      continue;
    }

    const orgProperty = /^\s*:([A-Za-z0-9_-]+):\s*(.*?)\s*$/u.exec(line);
    if (current && orgProperty && orgProperty[1] !== "PROPERTIES" && orgProperty[1] !== "END") {
      current.content = `${current.content}\n${orgProperty[1]}:: ${orgProperty[2] ?? ""}`.trim();
      current.lineEnd = index + 1;
      applyBlockMetadata(current, context.inheritedRefs);
      continue;
    }

    if (current && line.trim() && line.trim() !== ":PROPERTIES:" && line.trim() !== ":END:") {
      current.content = `${current.content}\n${line.trimEnd()}`.trim();
      current.lineEnd = index + 1;
      applyBlockMetadata(current, context.inheritedRefs);
    }
  }

  return roots;
}

function buildBlock(content: string, level: number, line: number, context: { page: string; filePath: string; inheritedRefs: string[] }): DirectBlock {
  const block: DirectBlock = {
    id: `${context.filePath}:${line}`,
    content: content.trim(),
    level,
    lineStart: line,
    lineEnd: line,
    page: context.page,
    filePath: context.filePath,
    refs: [],
    tags: [],
    blockRefs: [],
    properties: {},
    children: [],
  };
  applyBlockMetadata(block, context.inheritedRefs);
  return block;
}

function applyBlockMetadata(block: DirectBlock, inheritedRefs: string[] = []): void {
  block.properties = extractProperties(block.content);
  const id = block.properties.id;
  block.uuid = typeof id === "string" && isUuid(id) ? id : undefined;
  block.refs = unique([...inheritedRefs, ...extractPageRefs(block.content), ...propertyRefValues(block.properties)]);
  block.tags = unique([...extractTags(block.content), ...csvProperty(block.properties.tags)]);
  block.blockRefs = unique(extractBlockRefs(block.content));
  const first = block.content.trim().split(/\s+/u)[0];
  block.marker = first && MARKERS.has(first) ? first : undefined;
  block.priority = extractPriority(block.content);
  block.scheduled = extractDateToken(block.content, "SCHEDULED");
  block.deadline = extractDateToken(block.content, "DEADLINE");
}

function indentationLevel(indent: string): number {
  let spaces = 0;
  for (const char of indent) spaces += char === "\t" ? 2 : 1;
  return Math.floor(spaces / 2);
}

function extractProperties(content: string): Record<string, string | boolean | number> {
  const properties: Record<string, string | boolean | number> = {};
  for (const line of content.split(/\r?\n/u)) {
    const match = /^\s*([A-Za-z0-9_-][A-Za-z0-9_ -]*)::\s*(.*?)\s*$/u.exec(line);
    if (!match) continue;
    properties[normalizePropertyKey(match[1])] = parsePropertyValue(match[2] ?? "");
  }
  return properties;
}

function normalizePropertyKey(key: string): string {
  const normalized = key.trim().toLowerCase().replace(/[\s_]+/gu, "-");
  return normalized === "custom-id" ? "id" : normalized;
}

function parsePropertyValue(value: string): string | boolean | number {
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+$/u.test(value)) return Number(value);
  return value;
}

function extractPageRefs(content: string): string[] {
  return [...content.matchAll(/\[\[([^\[\]]+)\]\]/gu)].map((match) => match[1].trim()).filter(Boolean);
}

function extractTags(content: string): string[] {
  const simple = [...content.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)].map((match) => match[1]);
  const bracketed = [...content.matchAll(/#\[\[([^\[\]]+)\]\]/gu)].map((match) => match[1].trim());
  return [...simple, ...bracketed].filter(Boolean);
}

function extractBlockRefs(content: string): string[] {
  return [...content.matchAll(/\(\(([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12})\)\)/gu)].map((match) => match[1]);
}

function propertyRefValues(properties: Record<string, string | boolean | number>): string[] {
  return Object.values(properties).flatMap((value) => (typeof value === "string" ? extractPageRefs(value) : []));
}

function extractPageMetadata(raw: string, page: string, filePath: string): DirectPageMetadata {
  const properties: Record<string, string | boolean | number> = {};
  for (const line of raw.split(/\r?\n/u)) {
    const match = /^\s*([A-Za-z0-9_-][A-Za-z0-9_ -]*)::\s*(.*?)\s*$/u.exec(line);
    if (!match) continue;
    const key = normalizePropertyKey(match[1]);
    if (key === "alias" || key === "aliases" || key === "tags" || key === "page-tags") properties[key] = parsePropertyValue(match[2] ?? "");
  }
  const aliases = unique([...csvProperty(properties.alias), ...csvProperty(properties.aliases)]);
  const tags = unique([...csvProperty(properties.tags), ...csvProperty(properties["page-tags"])]);
  return { aliases, tags, properties, pathRefs: unique([...pagePathRefs(page), ...filePathPageRefs(filePath)]) };
}

function csvProperty(value: string | boolean | number | undefined): string[] {
  if (typeof value !== "string") return [];
  const refs = extractPageRefs(value);
  const withoutRefs = value.replace(/#?\[\[[^\[\]]+\]\]/gu, " ");
  const plain = withoutRefs.split(",").flatMap((part) => part.trim().startsWith("#") ? part.trim().split(/\s+/u) : [part.trim()]);
  return unique([...plain.map((item) => item.replace(/^#/, "").trim()).filter(Boolean), ...refs]);
}

function filePathPageRefs(filePath: string): string[] {
  const parts = filePath.replace(/\.[^.]+$/u, "").split(/[\\/]+/u).filter((part) => part !== "pages" && part !== "journals");
  return parts.length > 1 ? parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/")) : [];
}

function pagePathRefs(page: string): string[] {
  const parts = page.split("/").map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/")) : [];
}

function extractPriority(content: string): string | undefined {
  return /\[#([A-C])\]/u.exec(content)?.[1];
}

function extractDateToken(content: string, label: "SCHEDULED" | "DEADLINE"): DirectDateToken | undefined {
  const match = new RegExp(`${label}:\\s*([<[]([^>\\]]+)[>\\]])`, "u").exec(content);
  if (!match) return undefined;
  return { raw: match[1] ?? "", normalized: normalizeDateToken(match[2] ?? "") };
}

function normalizeDateToken(value: string): string | undefined {
  return /(\d{4}-\d{2}-\d{2})/u.exec(value)?.[1];
}

function duplicateUuidWarnings(blocks: DirectBlock[]): DirectIndexWarning[] {
  const byUuid = new Map<string, DirectBlock[]>();
  for (const block of flattenBlocks(blocks)) {
    if (!block.uuid) continue;
    byUuid.set(block.uuid, [...(byUuid.get(block.uuid) ?? []), block]);
  }
  return [...byUuid.entries()]
    .filter(([, duplicates]) => duplicates.length > 1)
    .map(([uuid, duplicates]) => ({
      code: "duplicate-uuid" as const,
      uuid,
      blocks: duplicates.map((block) => ({ page: block.page, blockId: block.id, filePath: block.filePath, lineStart: block.lineStart })),
    }));
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function isUuid(value: string): boolean {
  return /^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/u.test(value);
}

function flattenBlocks(blocks: DirectBlock[]): DirectBlock[] {
  return blocks.flatMap((block) => [block, ...flattenBlocks(block.children)]);
}
