import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { PiSessionIndexStoreOptions, PiSessionResolvedRoot, PiSessionRootSpec, PiSessionScanOptions } from "./types";

export const DEFAULT_PI_SESSION_INDEX_DIRNAME = "session-index";

export function expandHome(path: string, cwd = process.cwd()): string {
  const cleaned = path.replace(/^@/, "");
  if (cleaned === "~") return homedir();
  if (cleaned.startsWith("~/")) return join(homedir(), cleaned.slice(2));
  return isAbsolute(cleaned) ? cleaned : resolve(cwd, cleaned);
}

export function defaultPiSessionRoot(): string {
  return join(homedir(), ".pi", "agent", "sessions");
}

export function projectPiSessionRoot(cwd = process.cwd()): string {
  return resolve(cwd, ".pi", "sessions");
}

export function defaultGlobalPiSessionIndexDir(): string {
  return join(homedir(), ".pi", "agent", DEFAULT_PI_SESSION_INDEX_DIRNAME);
}

export function defaultProjectPiSessionIndexDir(cwd = process.cwd()): string {
  return resolve(cwd, ".pi", DEFAULT_PI_SESSION_INDEX_DIRNAME);
}

export function resolvePiSessionIndexDir(options: PiSessionIndexStoreOptions = {}): string {
  const cwd = options.cwd ?? process.cwd();
  const envDir = process.env.PI_SESSION_INDEX_DIR;
  if (options.indexDir) return expandHome(options.indexDir, cwd);
  if (envDir) return expandHome(envDir, cwd);
  const scope = options.scope ?? "global";
  if (scope === "project") return defaultProjectPiSessionIndexDir(cwd);
  if (scope === "custom") throw new Error("Pi session index scope=custom requires indexDir");
  return defaultGlobalPiSessionIndexDir();
}

function uniqueSpecs(specs: Array<PiSessionRootSpec & { source: PiSessionResolvedRoot["source"] }>): Array<PiSessionRootSpec & { source: PiSessionResolvedRoot["source"] }> {
  const seen = new Set<string>();
  const out: Array<PiSessionRootSpec & { source: PiSessionResolvedRoot["source"] }> = [];
  for (const spec of specs) {
    const key = resolve(spec.root);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(spec);
  }
  return out;
}

function pathIsWithin(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/") && !rel.startsWith("\\"));
}

async function allowedRealRoots(options: PiSessionScanOptions, specs: PiSessionRootSpec[], cwd: string): Promise<string[]> {
  const customSpecsAreExplicitlyAllowed = !options.allowedRoots?.length;
  const raw = [
    defaultPiSessionRoot(),
    projectPiSessionRoot(cwd),
    process.env.PI_CODING_AGENT_SESSION_DIR,
    ...(options.allowedRoots ?? []),
    ...(customSpecsAreExplicitlyAllowed ? specs.map(spec => spec.root) : []),
  ].filter((value): value is string => Boolean(value));
  const out: string[] = [];
  for (const item of raw) {
    const resolved = expandHome(item, cwd);
    const real = await realpath(resolved).catch(() => undefined);
    if (real && !out.includes(real)) out.push(real);
  }
  return out;
}

export async function resolvePiSessionRoots(options: PiSessionScanOptions = {}): Promise<PiSessionResolvedRoot[]> {
  const cwd = options.cwd ?? process.cwd();
  const specs: Array<PiSessionRootSpec & { source: PiSessionResolvedRoot["source"] }> = [];
  if (options.includeDefaultPiRoot !== false) {
    specs.push({ root: defaultPiSessionRoot(), label: "default-pi", allowMissing: true, source: "default" });
    if (process.env.PI_CODING_AGENT_SESSION_DIR) specs.push({ root: process.env.PI_CODING_AGENT_SESSION_DIR, label: "env-session-dir", allowMissing: true, source: "custom" });
  }
  if (options.includeProjectRoots !== false) specs.push({ root: projectPiSessionRoot(cwd), label: "project-pi", allowMissing: true, source: "project" });
  for (const root of options.roots ?? []) specs.push({ ...root, source: "custom" });

  const normalized = uniqueSpecs(specs.map(spec => ({ ...spec, root: expandHome(spec.root, cwd) })));
  const allowed = await allowedRealRoots(options, normalized, cwd);
  const resolved: PiSessionResolvedRoot[] = [];

  for (const spec of normalized) {
    const warnings: string[] = [];
    const root = resolve(spec.root);
    const info = await lstat(root).catch((error: any) => {
      if (error?.code === "ENOENT" && spec.allowMissing !== false) return undefined;
      warnings.push(`Unable to stat scan root ${root}: ${error?.message ?? String(error)}`);
      return undefined;
    });
    if (!info) {
      resolved.push({ root, label: spec.label, allowMissing: spec.allowMissing, source: spec.source, exists: false, warnings });
      continue;
    }
    if (info.isSymbolicLink() && !options.followSymlinks) {
      warnings.push(`Refusing symlink scan root: ${root}`);
      resolved.push({ root, label: spec.label, allowMissing: spec.allowMissing, source: spec.source, exists: true, warnings });
      continue;
    }
    const realRoot = await realpath(root).catch((error) => {
      warnings.push(`Unable to resolve realpath for scan root ${root}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (realRoot && allowed.length > 0 && !allowed.some(base => pathIsWithin(base, realRoot))) warnings.push(`Scan root is outside allowed roots: ${root}`);
    resolved.push({ root, realRoot, label: spec.label, allowMissing: spec.allowMissing, source: spec.source, exists: true, warnings });
  }

  return resolved;
}
