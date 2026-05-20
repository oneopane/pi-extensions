import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parsePiSessionFile } from "./parse";
import { expandHome, resolvePiSessionRoots } from "./roots";
import type { PiSessionIndexRecord, PiSessionScanOptions, PiSessionScanResult } from "./types";

const DEFAULT_MAX_FILES = 1_000;
const DEFAULT_MAX_DIRS = 5_000;
const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_MAX_BYTES_PER_FILE = 256 * 1024;

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback;
}

function nowIso(): string {
  return new Date().toISOString();
}

export async function readPiSessionIndexRecord(sessionFile: string, options: { cwd?: string; maxBytesPerFile?: number } = {}): Promise<PiSessionIndexRecord> {
  const cwd = options.cwd ?? process.cwd();
  const resolvedFile = resolve(expandHome(sessionFile, cwd));
  const indexedAt = nowIso();
  const warnings: string[] = [];
  const lstatInfo = await lstat(resolvedFile).catch((error: any) => {
    if (error?.code === "ENOENT") return undefined;
    warnings.push(`Unable to stat session file: ${error?.message ?? String(error)}`);
    return undefined;
  });

  if (!lstatInfo) {
    return {
      sessionFile: resolvedFile,
      realSessionFile: resolvedFile,
      sessionDir: dirname(resolvedFile),
      modifiedAt: indexedAt,
      sizeBytes: 0,
      indexedAt,
      status: "missing",
      warnings: warnings.length ? warnings : ["Session file is missing"],
    };
  }

  if (lstatInfo.isSymbolicLink()) warnings.push(`Session file path is a symlink; storing resolved target realpath`);
  const realSessionFile = await realpath(resolvedFile).catch((error) => {
    warnings.push(`Unable to resolve session realpath: ${error instanceof Error ? error.message : String(error)}`);
    return resolvedFile;
  });
  const info = await stat(realSessionFile).catch((error) => {
    warnings.push(`Unable to stat resolved session file: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (!info || !info.isFile()) {
    return {
      sessionFile: resolvedFile,
      realSessionFile,
      sessionDir: dirname(realSessionFile),
      modifiedAt: info?.mtime.toISOString() ?? indexedAt,
      sizeBytes: info?.size ?? 0,
      indexedAt,
      status: "unreadable",
      warnings: warnings.length ? warnings : ["Session file is not readable as a regular file"],
    };
  }

  const parsed = await parsePiSessionFile(realSessionFile, { maxBytes: options.maxBytesPerFile ?? DEFAULT_MAX_BYTES_PER_FILE });
  const allWarnings = [...warnings, ...parsed.warnings];
  return {
    sessionFile: resolvedFile,
    realSessionFile,
    sessionDir: dirname(realSessionFile),
    sessionId: parsed.header?.id,
    cwd: parsed.header?.cwd,
    parentSession: parsed.header?.parentSession,
    createdAt: parsed.header?.timestamp,
    modifiedAt: info.mtime.toISOString(),
    sizeBytes: info.size,
    indexedAt,
    sessionName: parsed.sessionName,
    firstUserMessage: parsed.firstUserMessage,
    entryCount: parsed.entryCount,
    status: parsed.status,
    warnings: allWarnings,
  };
}

async function walkJsonl(
  dir: string,
  options: Required<Pick<PiSessionScanOptions, "maxFiles" | "maxDirs" | "maxDepth" | "maxBytesPerFile" | "followSymlinks">>,
  counts: { files: number; dirs: number },
  warnings: string[],
  records: PiSessionIndexRecord[],
  depth = 0,
): Promise<void> {
  if (counts.files >= options.maxFiles || counts.dirs >= options.maxDirs) return;
  if (depth > options.maxDepth) return;
  counts.dirs += 1;

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    warnings.push(`Unable to read scan directory ${dir}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (counts.files >= options.maxFiles) return;
    if (counts.dirs >= options.maxDirs) return;
    const path = resolve(dir, entry.name);
    if (entry.isSymbolicLink() && !options.followSymlinks) {
      warnings.push(`Skipped symlink while scanning: ${path}`);
      continue;
    }
    if (entry.isDirectory()) {
      if (depth >= options.maxDepth) {
        warnings.push(`Skipped directory beyond maxDepth=${options.maxDepth}: ${path}`);
        continue;
      }
      const realDir = options.followSymlinks ? await realpath(path).catch(() => path) : path;
      await walkJsonl(realDir, options, counts, warnings, records, depth + 1);
      continue;
    }
    if (!entry.isFile() || !path.endsWith(".jsonl")) continue;
    counts.files += 1;
    records.push(await readPiSessionIndexRecord(path, { maxBytesPerFile: options.maxBytesPerFile }));
  }
}

export async function scanPiSessionRoots(options: PiSessionScanOptions = {}): Promise<PiSessionScanResult> {
  const maxFiles = clampInt(options.maxFiles, DEFAULT_MAX_FILES, 1, 100_000);
  const maxDirs = clampInt(options.maxDirs, DEFAULT_MAX_DIRS, 1, 500_000);
  const maxDepth = clampInt(options.maxDepth, DEFAULT_MAX_DEPTH, 0, 64);
  const maxBytesPerFile = clampInt(options.maxBytesPerFile, DEFAULT_MAX_BYTES_PER_FILE, 1024, 32 * 1024 * 1024);
  const followSymlinks = Boolean(options.followSymlinks);
  const roots = await resolvePiSessionRoots(options);
  const warnings = roots.flatMap(root => root.warnings.map(warning => `${root.root}: ${warning}`));
  const records: PiSessionIndexRecord[] = [];
  const counts = { files: 0, dirs: 0 };

  for (const root of roots) {
    if (counts.files >= maxFiles || counts.dirs >= maxDirs) break;
    if (!root.exists) {
      if (root.allowMissing === false) warnings.push(`Scan root is missing: ${root.root}`);
      continue;
    }
    if (!root.realRoot) continue;
    if (root.warnings.some(warning => warning.includes("Refusing symlink") || warning.includes("outside allowed roots"))) continue;
    const info = await stat(root.realRoot).catch((error) => {
      warnings.push(`Unable to stat scan root ${root.root}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (!info?.isDirectory()) {
      warnings.push(`Scan root is not a directory: ${root.root}`);
      continue;
    }
    await walkJsonl(root.root, { maxFiles, maxDirs, maxDepth, maxBytesPerFile, followSymlinks }, counts, warnings, records, 0);
  }

  if (counts.files >= maxFiles) warnings.push(`Stopped after maxFiles=${maxFiles}`);
  if (counts.dirs >= maxDirs) warnings.push(`Stopped after maxDirs=${maxDirs}`);

  return {
    roots,
    records,
    scanned: { files: counts.files, dirs: counts.dirs, maxFiles, maxDirs, maxDepth, maxBytesPerFile },
    warnings,
  };
}
