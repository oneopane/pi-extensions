import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

export interface StructuredFileReference { id?: string; path: string; startLine?: number; endLine?: number; symbol?: string; [key: string]: unknown }
export interface StructuredRefIssue { severity: "error" | "warning"; code: string; path?: string; id?: string; message: string }
export interface StructuredRefRead { ref: StructuredFileReference; content?: string; startLine?: number; endLine?: number; lineCount?: number; issues: StructuredRefIssue[] }
export interface StructuredValidationResult { ok: boolean; issues: StructuredRefIssue[]; references: StructuredFileReference[]; ids: string[] }

function obj(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function arr(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function isFileReference(value: unknown): value is StructuredFileReference { const o = obj(value); return typeof o.path === "string" && ("startLine" in o || "endLine" in o || "symbol" in o || "purpose" in o || "freshness" in o || "kind" in o); }
function normalizeRef(value: unknown): StructuredFileReference | undefined { if (typeof value === "string") return { path: value }; if (isFileReference(value)) return value; return undefined; }
function safeInt(value: unknown): number | undefined { return Number.isInteger(value) ? value as number : undefined; }
function within(root: string, path: string): boolean { const rel = relative(root, path); return rel === "" || (!!rel && !rel.startsWith("..") && !isAbsolute(rel)); }
function resolveUnderCwd(cwd: string, refPath: string): string { const root = resolve(cwd); const full = resolve(root, refPath.replace(/^@/, "")); if (!within(root, full)) throw new Error(`Refusing reference outside cwd: ${refPath}`); return full; }

export function collectFileReferences(value: unknown, out: StructuredFileReference[] = [], seen = new Set<unknown>()): StructuredFileReference[] {
  if (!value || typeof value !== "object" || seen.has(value)) return out;
  seen.add(value);
  const ref = normalizeRef(value);
  if (ref) out.push(ref);
  if (Array.isArray(value)) for (const child of value) collectFileReferences(child, out, seen);
  else for (const child of Object.values(value as Record<string, unknown>)) collectFileReferences(child, out, seen);
  return out;
}

export function collectIds(value: unknown, out = new Set<string>(), seen = new Set<unknown>()): Set<string> {
  if (!value || typeof value !== "object" || seen.has(value)) return out;
  seen.add(value);
  const o = obj(value);
  if (typeof o.id === "string") out.add(o.id);
  for (const child of Array.isArray(value) ? value : Object.values(o)) collectIds(child, out, seen);
  return out;
}

function collectIdLinks(value: unknown, ids = new Set<string>(), seen = new Set<unknown>()): Set<string> {
  if (!value || typeof value !== "object" || seen.has(value)) return ids;
  seen.add(value);
  const o = obj(value);
  for (const key of ["supports", "covers", "relatedIds", "fixIds", "gapIds", "resolves", "planIds", "requirementIds", "readReceiptIds", "decisionIds", "legacyIds", "dependsOn", "evidenceIds", "recommendedIds"]) for (const item of arr(o[key])) if (typeof item === "string") ids.add(item);
  for (const child of Array.isArray(value) ? value : Object.values(o)) collectIdLinks(child, ids, seen);
  return ids;
}

async function readLines(fullPath: string): Promise<string[]> { return (await readFile(fullPath, "utf8")).split(/\r?\n/); }

export async function readStructuredReferences(params: { refs?: unknown[]; ref?: unknown; cwd?: string; maxBytesPerRef?: number }): Promise<{ reads: StructuredRefRead[]; issues: StructuredRefIssue[] }> {
  const cwd = params.cwd ?? process.cwd();
  const rawRefs = params.refs ?? (params.ref ? [params.ref] : []);
  const maxBytes = Math.max(1, Math.min(params.maxBytesPerRef ?? 16000, 128000));
  const reads: StructuredRefRead[] = [];
  const issues: StructuredRefIssue[] = [];
  for (const raw of rawRefs) {
    const ref = normalizeRef(raw);
    if (!ref) { issues.push({ severity: "error", code: "invalid-ref", message: "Expected FileReference or path string." }); continue; }
    const itemIssues: StructuredRefIssue[] = [];
    try {
      const full = resolveUnderCwd(cwd, ref.path);
      if (!existsSync(full)) { itemIssues.push({ severity: "error", code: "path-missing", path: ref.path, id: ref.id, message: `Path does not exist: ${ref.path}` }); reads.push({ ref, issues: itemIssues }); issues.push(...itemIssues); continue; }
      const info = await stat(full);
      if (!info.isFile()) { itemIssues.push({ severity: "error", code: "not-file", path: ref.path, id: ref.id, message: `Path is not a file: ${ref.path}` }); reads.push({ ref, issues: itemIssues }); issues.push(...itemIssues); continue; }
      const lines = await readLines(full);
      const start = Math.max(1, safeInt(ref.startLine) ?? 1);
      const end = Math.min(lines.length, Math.max(start, safeInt(ref.endLine) ?? lines.length));
      if (start > lines.length) itemIssues.push({ severity: "error", code: "line-out-of-range", path: ref.path, id: ref.id, message: `startLine ${start} exceeds file line count ${lines.length}` });
      if (safeInt(ref.endLine) !== undefined && (ref.endLine as number) > lines.length) itemIssues.push({ severity: "warning", code: "end-line-clamped", path: ref.path, id: ref.id, message: `endLine ${ref.endLine} exceeds file line count ${lines.length}` });
      const numbered = lines.slice(start - 1, end).map((line, i) => `${start + i}: ${line}`).join("\n");
      const content = Buffer.byteLength(numbered, "utf8") > maxBytes ? Buffer.from(numbered).subarray(0, maxBytes).toString("utf8") : numbered;
      reads.push({ ref, content, startLine: start, endLine: end, lineCount: lines.length, issues: itemIssues });
    } catch (error) { itemIssues.push({ severity: "error", code: "read-failed", path: ref.path, id: ref.id, message: error instanceof Error ? error.message : String(error) }); reads.push({ ref, issues: itemIssues }); }
    issues.push(...itemIssues);
  }
  return { reads, issues };
}

export async function validateStructuredArtifact(params: { artifact: unknown; cwd?: string; checkPaths?: boolean; checkLinks?: boolean }): Promise<StructuredValidationResult> {
  const references = collectFileReferences(params.artifact);
  const issues: StructuredRefIssue[] = [];
  if (params.checkPaths ?? true) issues.push(...(await readStructuredReferences({ refs: references, cwd: params.cwd, maxBytesPerRef: 1 })).issues);
  const ids = collectIds(params.artifact);
  if (params.checkLinks ?? true) {
    for (const link of collectIdLinks(params.artifact)) if (!ids.has(link)) issues.push({ severity: "warning", code: "unresolved-id-link", id: link, message: `Linked ID is not defined in artifact: ${link}` });
  }
  return { ok: !issues.some(i => i.severity === "error"), issues, references, ids: [...ids].sort() };
}

export function queryStructuredArtifact(params: { artifact: unknown; id: string }): { found: unknown[] } {
  const found: unknown[] = [];
  const visit = (value: unknown, seen = new Set<unknown>()) => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (obj(value).id === params.id) found.push(value);
    for (const child of Array.isArray(value) ? value : Object.values(value as Record<string, unknown>)) visit(child, seen);
  };
  visit(params.artifact);
  return { found };
}
