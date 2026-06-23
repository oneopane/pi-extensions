import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { LOGSEQ_GRAPH_ROOT_ENV } from "./graph";

const WRITE_TOOLS = new Set(["write", "edit"]);
const MUTATING_SHELL_PATTERN = /(^|[;&|\n\s])(mv|rm|cp|touch|mkdir|rmdir|tee|truncate|perl|python|python3|node|bun|sed)\b|>|>>/u;
const LOGSEQ_TOOL_HINT = "Direct writes to Logseq graph files are blocked. Use logseq_create_page, logseq_rename_page, logseq_edit_page, logseq_append_to_page, logseq_append_to_journal, logseq_update_block, logseq_insert_child_block, or logseq_insert_sibling_block instead.";

export function registerLogseqWriteProtection(pi: ExtensionAPI) {
  if (typeof pi.on !== "function") return;
  pi.on("tool_call", async (event, ctx) => {
    if (WRITE_TOOLS.has(event.toolName)) {
      const input = event.input as Record<string, unknown>;
      const path = typeof input.path === "string" ? input.path : undefined;
      if (!path) return undefined;
      const protectedPath = await isProtectedLogseqPath(path);
      if (!protectedPath) return undefined;
      ctx.ui.notify(`Blocked direct ${event.toolName} to Logseq graph path: ${path}`, "warning");
      return { block: true, reason: `${LOGSEQ_TOOL_HINT} Protected graph: ${protectedPath}` };
    }

    if (event.toolName === "bash") {
      const command = typeof event.input?.command === "string" ? event.input.command : "";
      if (!MUTATING_SHELL_PATTERN.test(command)) return undefined;
      const protectedRoot = await commandTouchesKnownGraph(command);
      if (!protectedRoot) return undefined;
      ctx.ui.notify("Blocked shell command that appears to mutate a Logseq graph path.", "warning");
      return { block: true, reason: `${LOGSEQ_TOOL_HINT} Protected graph: ${protectedRoot}` };
    }

    return undefined;
  });
}

async function isProtectedLogseqPath(path: string): Promise<string | undefined> {
  const absolute = resolvePath(path);
  if (isRepoFixturePath(absolute)) return undefined;
  const known = await knownGraphRoots();
  for (const root of known) {
    if (isInsidePath(absolute, root)) return root;
  }
  return findContainingGraphRoot(absolute);
}

async function commandTouchesKnownGraph(command: string): Promise<string | undefined> {
  const known = await knownGraphRoots();
  for (const root of known) {
    if (command.includes(root)) return root;
  }
  return undefined;
}

async function knownGraphRoots(): Promise<string[]> {
  const candidates = [process.env[LOGSEQ_GRAPH_ROOT_ENV], resolve(homedir(), "Documents", "logseq")].filter((value): value is string => Boolean(value));
  const roots: string[] = [];
  for (const candidate of candidates) {
    const resolved = resolve(candidate);
    if (await graphRootMatchKind(resolved)) roots.push(resolved);
    const graph = await findContainingGraphRoot(resolved);
    if (graph) roots.push(resolved, graph);
  }
  return [...new Set(roots)];
}

async function findContainingGraphRoot(path: string): Promise<string | undefined> {
  const absolute = resolvePath(path);
  let current = await existingAncestor(absolute);
  while (true) {
    if (isRepoFixturePath(current)) return undefined;
    const graphRootMatch = await graphRootMatchKind(current);
    if (graphRootMatch === "strong") return current;
    if (graphRootMatch === "logseq-only" && isInsideGraphContentPath(absolute, current)) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

async function existingAncestor(path: string): Promise<string> {
  let current = path;
  while (!(await stat(current).catch(() => undefined))) {
    const parent = dirname(current);
    if (parent === current) return current;
    current = parent;
  }
  return current;
}

async function graphRootMatchKind(path: string): Promise<"strong" | "logseq-only" | undefined> {
  const [hasPages, hasJournals, hasLogseq] = await Promise.all(["pages", "journals", "logseq"].map((part) => stat(resolve(path, part)).then((s) => s.isDirectory()).catch(() => false)));
  if (hasPages || hasJournals) return "strong";
  if (hasLogseq) return "logseq-only";
  return undefined;
}

function isInsideGraphContentPath(path: string, root: string): boolean {
  return ["pages", "journals", "logseq"].some((part) => isInsidePath(path, resolve(root, part)));
}

function resolvePath(path: string): string {
  return isAbsolute(path) ? resolve(path) : resolve(process.cwd(), path);
}

function isInsidePath(path: string, root: string): boolean {
  const normalizedRoot = root.endsWith(sep) ? root : `${root}${sep}`;
  return path === root || path.startsWith(normalizedRoot);
}

function isRepoFixturePath(path: string): boolean {
  const repoLogseq = resolve(process.cwd(), "packages", "logseq");
  return isInsidePath(path, repoLogseq);
}
