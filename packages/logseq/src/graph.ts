import { access, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { GraphRef, ResolvedGraph } from "./types";

export const LOGSEQ_GRAPH_ROOT_ENV = "LOGSEQ_GRAPH_ROOT";

export class LogseqGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogseqGraphError";
  }
}

export async function resolveGraph(ref: GraphRef = {}): Promise<ResolvedGraph> {
  const candidates = graphRootCandidates(ref);
  const failures: string[] = [];

  for (const candidate of candidates) {
    try {
      return await resolveGraphRoot(candidate);
    } catch (error) {
      failures.push(`${candidate}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new LogseqGraphError(
    failures.length > 0
      ? `No usable Logseq graph root found. Checked: ${failures.join("; ")}`
      : `No Logseq graph root provided. Pass graphRoot, set ${LOGSEQ_GRAPH_ROOT_ENV}, or create ~/Documents/logseq.`,
  );
}

export function graphRootCandidates(ref: GraphRef = {}): string[] {
  const candidates = [ref.graphRoot, process.env[LOGSEQ_GRAPH_ROOT_ENV], resolve(homedir(), "Documents", "logseq")];
  return [...new Set(candidates.filter((candidate): candidate is string => Boolean(candidate?.trim())).map((candidate) => resolve(candidate)))] ;
}

export async function resolveGraphRoot(root: string): Promise<ResolvedGraph> {
  const absoluteRoot = resolve(root);
  const rootStat = await stat(absoluteRoot).catch(() => undefined);
  if (!rootStat?.isDirectory()) {
    throw new LogseqGraphError("Graph root does not exist or is not a directory.");
  }

  const realRoot = await realpath(absoluteRoot);
  const graph = {
    root: absoluteRoot,
    realRoot,
    pagesDir: resolve(absoluteRoot, "pages"),
    journalsDir: resolve(absoluteRoot, "journals"),
    logseqDir: resolve(absoluteRoot, "logseq"),
  } satisfies ResolvedGraph;

  if (!(await looksLikeLogseqGraph(graph))) {
    throw new LogseqGraphError("Directory does not look like a Logseq graph; expected pages/, journals/, or logseq/.");
  }

  return graph;
}

export async function looksLikeLogseqGraph(graph: Pick<ResolvedGraph, "pagesDir" | "journalsDir" | "logseqDir">): Promise<boolean> {
  const checks = await Promise.all([isDirectory(graph.pagesDir), isDirectory(graph.journalsDir), isDirectory(graph.logseqDir)]);
  return checks.some(Boolean);
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export async function assertGraphReadable(graph: ResolvedGraph): Promise<void> {
  await access(graph.realRoot);
}
