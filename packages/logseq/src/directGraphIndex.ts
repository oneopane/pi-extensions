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

export interface DirectPageBlocks {
  page: string;
  canonicalPage: string;
  filePath: string;
  blocks: DirectBlock[];
}

const MARKERS = new Set(["NOW", "LATER", "TODO", "DOING", "DONE", "WAITING", "WAIT", "CANCELED", "CANCELLED", "IN-PROGRESS"]);

export async function getDirectPageBlocks(graph: ResolvedGraph, pageTitle: string): Promise<DirectPageBlocks | undefined> {
  const pageFile = await findPageFile(graph, pageTitle);
  if (!pageFile) return undefined;
  const raw = await readFile(pageFile.path, "utf8");
  const page = pageFile.title;
  return { page, canonicalPage: canonicalPageTitle(page), filePath: relative(graph.root, pageFile.path), blocks: parseMarkdownBlocks(raw, { page, filePath: relative(graph.root, pageFile.path) }) };
}

export async function indexDirectGraphBlocks(graph: ResolvedGraph): Promise<DirectPageBlocks[]> {
  const pages = await listDirectPages(graph);
  const indexed: DirectPageBlocks[] = [];
  for (const page of pages) {
    indexed.push(await indexDirectPageEntry(page, graph.root));
  }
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
  const pages = await indexDirectGraphBlocks(graph);
  const matches: DirectBlockSearchMatch[] = [];
  for (const page of pages) {
    for (const block of flattenBlocks(page.blocks)) {
      if (!block.content.toLowerCase().includes(needle)) continue;
      matches.push({ page: page.page, blockId: block.id, uuid: block.uuid, lineStart: block.lineStart, content: block.content, filePath: page.filePath });
      if (matches.length >= limit) return { query: query.trim(), matches, truncated: true };
    }
  }
  return { query: query.trim(), matches, truncated: false };
}

async function indexDirectPageEntry(page: DirectPageEntry, graphRoot: string): Promise<DirectPageBlocks> {
  const raw = await readFile(page.absolutePath, "utf8").catch(() => "");
  return { page: page.title, canonicalPage: page.canonicalTitle, filePath: relative(graphRoot, page.absolutePath), blocks: parseMarkdownBlocks(raw, { page: page.title, filePath: relative(graphRoot, page.absolutePath) }) };
}

function parseMarkdownBlocks(raw: string, context: { page: string; filePath: string }): DirectBlock[] {
  const lines = raw.split(/\r?\n/u);
  const roots: DirectBlock[] = [];
  const stack: DirectBlock[] = [];
  let current: DirectBlock | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = /^(\s*)-\s?(.*)$/u.exec(line);
    if (match) {
      const level = indentationLevel(match[1] ?? "");
      const content = match[2] ?? "";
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

    if (current && line.trim()) {
      current.content = `${current.content}\n${line.trimEnd()}`.trim();
      current.lineEnd = index + 1;
      applyBlockMetadata(current);
    }
  }

  return roots;
}

function buildBlock(content: string, level: number, line: number, context: { page: string; filePath: string }): DirectBlock {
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
  applyBlockMetadata(block);
  return block;
}

function applyBlockMetadata(block: DirectBlock): void {
  block.properties = extractProperties(block.content);
  const id = block.properties.id;
  block.uuid = typeof id === "string" && isUuid(id) ? id : undefined;
  block.refs = unique([...extractPageRefs(block.content), ...propertyRefValues(block.properties)]);
  block.tags = unique(extractTags(block.content));
  block.blockRefs = unique(extractBlockRefs(block.content));
  const first = block.content.trim().split(/\s+/u)[0];
  block.marker = first && MARKERS.has(first) ? first : undefined;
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

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function isUuid(value: string): boolean {
  return /^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/u.test(value);
}

function flattenBlocks(blocks: DirectBlock[]): DirectBlock[] {
  return blocks.flatMap((block) => [block, ...flattenBlocks(block.children)]);
}
