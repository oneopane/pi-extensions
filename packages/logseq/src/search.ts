import { readFile } from "node:fs/promises";
import type { DirectGraphConfig } from "./directGraphDiscovery";
import { discoverDirectGraphFiles } from "./directGraphDiscovery";
import type { ResolvedGraph } from "./types";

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

export async function searchGraph(graph: ResolvedGraph, query: string, limit = 25, config?: DirectGraphConfig): Promise<SearchResult> {
  const needle = query.trim();
  if (!needle) throw new Error("Search query must be non-empty.");
  const files = (await discoverDirectGraphFiles(graph, config)).filter((file) => file.kind === "page" || file.kind === "journal");
  const matches: SearchMatch[] = [];
  for (const file of files) {
    const content = await readFile(file.absolutePath, "utf8").catch(() => "");
    const lines = content.split(/\r?\n/u);
    for (const [index, line] of lines.entries()) {
      if (!line.toLowerCase().includes(needle.toLowerCase())) continue;
      matches.push({ path: file.relativePath, line: index + 1, preview: line.trim().slice(0, 240) });
      if (matches.length >= limit) return { query: needle, matches, truncated: true };
    }
  }
  return { query: needle, matches, truncated: false };
}
