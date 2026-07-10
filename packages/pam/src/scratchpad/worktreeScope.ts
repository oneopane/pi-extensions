import { spawnSync } from "node:child_process";
import type { PamScratchpadWorktreeScope, PamScratchpadWorktreeSnapshot } from "./types";

const TIMEOUT_MS = 1_500;
const MAX_BUFFER = 64 * 1024;
const MAX_PATHS = 10;
const PATH_LIMIT = 120;
const SUMMARY_LIMIT = 500;

function cap(value: string, limit = SUMMARY_LIMIT): string {
  return value.length > limit ? `${value.slice(0, Math.max(0, limit - 1))}…` : value;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function noneSnapshot(error?: string): PamScratchpadWorktreeSnapshot {
  return { vcs: "none", ok: !error, dirty: false, changedPaths: [], summary: error ? `vcs unavailable: ${error}` : "no supported VCS detected", error };
}

function run(cwd: string | undefined, command: string, args: string[]): { status: number | null; stdout: string; stderr: string; error?: string } {
  try {
    const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: false, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER });
    return {
      status: typeof result.status === "number" ? result.status : null,
      stdout: typeof result.stdout === "string" ? result.stdout : "",
      stderr: typeof result.stderr === "string" ? result.stderr : "",
      error: result.error ? result.error.message : undefined
    };
  } catch (error) {
    return { status: null, stdout: "", stderr: "", error: error instanceof Error ? error.message : String(error) };
  }
}

function truncatePaths(paths: string[]): { paths: string[]; truncated?: boolean } {
  const normalized = unique(paths.map(path => cap(path.trim(), PATH_LIMIT)).filter(path => path && !path.includes("\0"))).sort();
  return normalized.length > MAX_PATHS ? { paths: normalized.slice(0, MAX_PATHS), truncated: true } : { paths: normalized };
}

function parseGitStatus(output: string): { paths: string[]; truncated?: boolean } {
  const paths: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const raw = line.slice(3).trim();
    if (!raw) continue;
    const renamed = raw.includes(" -> ") ? raw.split(" -> ").at(-1) ?? raw : raw;
    paths.push(renamed.replace(/^"|"$/g, ""));
  }
  return truncatePaths(paths);
}

function parseJjStatus(output: string): { paths: string[]; truncated?: boolean } {
  const paths: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*[A-Z?]{1,2}\s+(.+)$/);
    if (!match) continue;
    const path = match[1]?.trim();
    if (path && !path.startsWith("(") && !path.includes(" ")) paths.push(path);
    else if (path) paths.push(path);
  }
  return truncatePaths(paths);
}

function snapshotJj(cwd: string | undefined): PamScratchpadWorktreeSnapshot | undefined {
  const root = run(cwd, "jj", ["root"]);
  if (root.status !== 0) return undefined;
  const status = run(cwd, "jj", ["status"]);
  if (status.error || status.status !== 0) return { vcs: "jj", ok: false, dirty: false, changedPaths: [], summary: "jj status failed", error: cap(status.error ?? status.stderr ?? "unknown jj status error") };
  const parsed = parseJjStatus(status.stdout);
  const dirty = parsed.paths.length > 0 || !/(?:working copy (?:is )?clean|nothing changed)/i.test(status.stdout);
  return { vcs: "jj", ok: true, dirty, changedPaths: parsed.paths, summary: cap(status.stdout.trim() || (dirty ? "dirty" : "clean")), truncated: parsed.truncated };
}

function snapshotGit(cwd: string | undefined): PamScratchpadWorktreeSnapshot | undefined {
  const root = run(cwd, "git", ["rev-parse", "--show-toplevel"]);
  if (root.status !== 0) return undefined;
  const status = run(cwd, "git", ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status.error || status.status !== 0) return { vcs: "git", ok: false, dirty: false, changedPaths: [], summary: "git status failed", error: cap(status.error ?? status.stderr ?? "unknown git status error") };
  const parsed = parseGitStatus(status.stdout);
  return { vcs: "git", ok: true, dirty: parsed.paths.length > 0, changedPaths: parsed.paths, summary: cap(status.stdout.trim() || "clean"), truncated: parsed.truncated };
}

export function snapshotWorktree(cwd?: string): PamScratchpadWorktreeSnapshot {
  try {
    return snapshotJj(cwd) ?? snapshotGit(cwd) ?? noneSnapshot();
  } catch (error) {
    return noneSnapshot(error instanceof Error ? error.message : String(error));
  }
}

export function computeWorktreeScope(before: PamScratchpadWorktreeSnapshot, after: PamScratchpadWorktreeSnapshot): PamScratchpadWorktreeScope {
  const beforeSet = new Set(before.changedPaths);
  const afterSet = new Set(after.changedPaths);
  const introduced = after.changedPaths.filter(path => !beforeSet.has(path));
  const cleared = before.changedPaths.filter(path => !afterSet.has(path));
  return {
    before,
    after,
    dirtyBefore: before.dirty,
    dirtyAfter: after.dirty,
    changedPathsIntroduced: introduced,
    changedPathsCleared: cleared,
    summaryChanged: before.summary !== after.summary,
    truncated: before.truncated || after.truncated || undefined,
    error: before.error ?? after.error
  };
}

export function captureWorktreeScope(cwd?: string, before: PamScratchpadWorktreeSnapshot = snapshotWorktree(cwd)): PamScratchpadWorktreeScope {
  try {
    return computeWorktreeScope(before, snapshotWorktree(cwd));
  } catch (error) {
    const fallback = noneSnapshot(error instanceof Error ? error.message : String(error));
    return computeWorktreeScope(before, fallback);
  }
}
