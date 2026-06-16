import { mkdir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ResolvedGraph } from "./types";

export class LogseqPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogseqPathError";
  }
}

export function rejectAbsoluteOrTraversal(relativePath: string): void {
  if (!relativePath || relativePath.trim() === "") {
    throw new LogseqPathError("Path must be non-empty.");
  }
  if (isAbsolute(relativePath)) {
    throw new LogseqPathError("Absolute paths are not allowed inside a Logseq graph operation.");
  }
  const parts = relativePath.split(/[\\/]+/u);
  if (parts.includes("..")) {
    throw new LogseqPathError("Path traversal is not allowed inside a Logseq graph operation.");
  }
}

export function isInsideRealRoot(realRoot: string, realCandidate: string): boolean {
  const rel = relative(realRoot, realCandidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export async function safeJoinExisting(graph: ResolvedGraph, relativePath: string): Promise<string> {
  rejectAbsoluteOrTraversal(relativePath);
  const candidate = resolve(graph.root, relativePath);
  const realCandidate = await realpath(candidate).catch(() => {
    throw new LogseqPathError(`Path does not exist inside graph: ${relativePath}`);
  });
  if (!isInsideRealRoot(graph.realRoot, realCandidate)) {
    throw new LogseqPathError("Resolved path escapes the selected Logseq graph root.");
  }
  return candidate;
}

export async function safeJoinForCreate(graph: ResolvedGraph, relativePath: string, options: { createParent?: boolean } = {}): Promise<string> {
  rejectAbsoluteOrTraversal(relativePath);
  const candidate = resolve(graph.root, relativePath);
  const parent = dirname(candidate);
  if (options.createParent !== false) {
    await mkdir(parent, { recursive: true });
  }
  const realParent = await realpath(parent).catch(() => undefined);
  if (realParent) {
    if (!isInsideRealRoot(graph.realRoot, realParent)) {
      throw new LogseqPathError("Parent directory escapes the selected Logseq graph root.");
    }
  } else if (!isInsideRealRoot(graph.root, parent)) {
    throw new LogseqPathError("Parent directory escapes the selected Logseq graph root.");
  }
  return candidate;
}

export async function safePagePath(graph: ResolvedGraph, fileName: string, options: { create?: boolean } = {}): Promise<string> {
  return options.create ? safeJoinForCreate(graph, `pages/${fileName}`) : safeJoinExisting(graph, `pages/${fileName}`);
}

export async function safeJournalPath(graph: ResolvedGraph, fileName: string, options: { create?: boolean } = {}): Promise<string> {
  return options.create ? safeJoinForCreate(graph, `journals/${fileName}`) : safeJoinExisting(graph, `journals/${fileName}`);
}

export async function assertFile(path: string): Promise<void> {
  const info = await stat(path);
  if (!info.isFile()) {
    throw new LogseqPathError(`Expected a file: ${path.split(sep).pop() ?? path}`);
  }
}
