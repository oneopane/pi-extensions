import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import type { ResolvedGraph } from "./types";

const SEARCH_EXTENSIONS = new Set([".md", ".markdown", ".org"]);

export interface SearchMatch {
  path: string;
  line: number;
  preview: string;
}

export interface SearchResult {
  query: string;
  matches: SearchMatch[];
  truncated: boolean;
}

export async function searchGraph(graph: ResolvedGraph, query: string, limit = 25): Promise<SearchResult> {
  const needle = query.trim();
  if (!needle) throw new Error("Search query must be non-empty.");
  const files = await listSearchFiles(graph);
  const matches: SearchMatch[] = [];
  for (const file of files) {
    const content = await readFile(file, "utf8").catch(() => "");
    const lines = content.split(/\r?\n/u);
    for (const [index, line] of lines.entries()) {
      if (!line.toLowerCase().includes(needle.toLowerCase())) continue;
      matches.push({ path: relative(graph.root, file), line: index + 1, preview: line.trim().slice(0, 240) });
      if (matches.length >= limit) return { query: needle, matches, truncated: true };
    }
  }
  return { query: needle, matches, truncated: false };
}

async function listSearchFiles(graph: ResolvedGraph): Promise<string[]> {
  const roots = [graph.pagesDir, graph.journalsDir];
  const all: string[] = [];
  for (const root of roots) {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isFile() && SEARCH_EXTENSIONS.has(extname(entry.name))) all.push(join(root, entry.name));
    }
  }
  return all.sort();
}
