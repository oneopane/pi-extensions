import { createReadStream, existsSync } from "node:fs";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { EvidenceRef } from "../types";
import type { ImprovementKitStore } from "../../storage/store";
import { linkEvidence } from "./evidenceRefs";

export type JsonObject = Record<string, unknown>;
export type SessionCoverage = "complete" | "partial";
export interface SessionSearchParams { query: string; root?: string; allowedRoots?: string[]; since?: string; until?: string; limit?: number; maxFiles?: number; maxBytesPerFile?: number; eventTypes?: string[]; roles?: string[]; toolNames?: string[]; cwdHint?: string; record?: boolean; domain?: string; feedbackId?: string; }
export interface SessionExcerptParams { path?: string; sessionPath?: string; allowedRoots?: string[]; aroundLine?: number; line?: number; contextLines?: number; maxBytes?: number; }
export interface SessionSnippet { line: number; timestamp?: string; eventType?: string; role?: string; toolName?: string; customType?: string; id?: string; parentId?: string; matchedTerms?: string[]; snippet: string; warnings?: string[]; }
export interface SessionSearchResult { path: string; line: number; score: number; timestamp?: string; eventType?: string; role?: string; toolName?: string; customType?: string; id?: string; parentId?: string; matchedTerms: string[]; snippet: string; modifiedAt: string; sizeBytes: number; coverage: SessionCoverage; warnings: string[]; }
export interface SessionSearchResponse { query: string; root: string; results: SessionSearchResult[]; scanned: { files: number; maxFiles: number; maxBytesPerFile: number }; warnings: string[]; }
export interface SessionExcerptResponse { path: string; snippets: SessionSnippet[]; warnings: string[]; }

function obj(value: unknown): JsonObject { return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {}; }
function str(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
export function sessionSearchTerms(query: string): string[] { return [...new Set(query.toLowerCase().split(/[^a-z0-9_./-]+/).filter(t => t.length > 2))].slice(0, 16); }
export function clampInt(raw: unknown, fallback: number, min: number, max: number): number { const n = Number(raw); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback; }
export function redactSessionSnippet(text: string, maxLength = 360): string { return text.replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED-KEY]").replace(/(api[-_ ]?key|token|password|secret|private[_-]?key)([\"':= ]+)([^\s\"',}]+)/gi, "$1$2[REDACTED]").slice(0, maxLength); }

export async function allowedSessionRoot(root?: string, allowedRoots: string[] = []): Promise<string> {
  const cleaned = String(root ?? join(homedir(), ".pi/agent/sessions")).replace(/^@/, "");
  const extraRoots = [process.env.IMPROVEMENT_KIT_SESSION_ROOTS].flatMap(value => value?.split(":").filter(Boolean) ?? []);
  const baseRoots = [join(homedir(), ".pi/agent/sessions"), ...extraRoots, ...allowedRoots];
  const targetStat = await lstat(resolve(cleaned));
  if (targetStat.isSymbolicLink()) throw new Error(`Refusing symlink session root: ${cleaned}`);
  const realTarget = await realpath(resolve(cleaned));
  for (const base of baseRoots) {
    const realBase = await realpath(resolve(base)).catch(() => undefined);
    if (!realBase) continue;
    const rel = relative(realBase, realTarget);
    if (!rel || (!rel.startsWith("..") && !rel.startsWith("/"))) return realTarget;
  }
  throw new Error(`Refusing to search outside allowed session roots: ${cleaned}`);
}

async function* walkJsonl(dir: string, opts: { maxFiles: number; maxDirs: number; maxDepth: number; since?: Date; until?: Date }, depth = 0, counts = { files: 0, dirs: 0 }): AsyncGenerator<string> {
  if (!existsSync(dir) || depth > opts.maxDepth || counts.dirs >= opts.maxDirs || counts.files >= opts.maxFiles) return;
  counts.dirs += 1;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (counts.files >= opts.maxFiles) return;
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) yield* walkJsonl(path, opts, depth + 1, counts);
    else if (entry.isFile() && path.endsWith(".jsonl")) {
      const info = await stat(path).catch(() => undefined);
      if (!info || (opts.since && info.mtime < opts.since) || (opts.until && info.mtime > opts.until)) continue;
      counts.files += 1; yield path;
    }
  }
}

function extractText(value: unknown, depth = 0): string[] {
  if (depth > 4 || value == null) return [];
  if (typeof value === "string") return [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(v => extractText(v, depth + 1));
  const o = obj(value);
  return ["text", "content", "summary", "result", "error", "name", "path", "cwd"].flatMap(k => extractText(o[k], depth + 1));
}

export function projectSessionEvent(line: string): Omit<SessionSnippet, "line"> & { searchable: string } {
  try {
    const r = obj(JSON.parse(line)); const message = obj(r.message);
    const content = message.content ?? r.content ?? r.summary ?? r.data ?? r.result;
    const toolName = str(r.toolName) ?? str(message.toolName) ?? str(message.name);
    const role = str(message.role) ?? str(r.role);
    const eventType = str(r.type) ?? "unknown";
    const customType = str(r.customType);
    const timestamp = str(r.timestamp) ?? str(message.timestamp);
    const parts = [timestamp, eventType, role && `role=${role}`, toolName && `tool=${toolName}`, customType && `custom=${customType}`, str(r.cwd), ...extractText(content)];
    const searchable = parts.filter(Boolean).join(" ");
    return { timestamp, eventType, role, toolName, customType, id: str(r.id), parentId: str(r.parentId), snippet: redactSessionSnippet(searchable), searchable };
  } catch (error) {
    return { snippet: redactSessionSnippet(line), searchable: line, warnings: [`Malformed JSONL line: ${error instanceof Error ? error.message : String(error)}`] };
  }
}

function passesFilters(p: ReturnType<typeof projectSessionEvent>, params: SessionSearchParams): boolean {
  if (params.eventTypes?.length && (!p.eventType || !params.eventTypes.includes(p.eventType))) return false;
  if (params.roles?.length && (!p.role || !params.roles.includes(p.role))) return false;
  if (params.toolNames?.length && (!p.toolName || !params.toolNames.includes(p.toolName))) return false;
  if (params.cwdHint && !p.searchable.includes(params.cwdHint)) return false;
  return true;
}

async function scoreSession(path: string, queryTerms: string[], params: SessionSearchParams, maxBytes: number): Promise<{ results: SessionSearchResult[]; warnings: string[] }> {
  const info = await stat(path).catch(() => undefined); if (!info) return { results: [], warnings: [] };
  const out: SessionSearchResult[] = []; const warnings: string[] = []; let bytes = 0; let lineNo = 0;
  const stream = createReadStream(path, { encoding: "utf8", highWaterMark: 64 * 1024 }); const rl = createInterface({ input: stream, crlfDelay: Infinity });
  try { for await (const line of rl) { lineNo += 1; bytes += Buffer.byteLength(line, "utf8") + 1; const projected = projectSessionEvent(line); if (projected.warnings?.length) warnings.push(...projected.warnings.map(w => `${path}:${lineNo}: ${w}`)); if (passesFilters(projected, params)) { const lower = projected.searchable.toLowerCase(); const matchedTerms = queryTerms.filter(t => lower.includes(t)); if (matchedTerms.length) out.push({ path, line: lineNo, score: matchedTerms.length, timestamp: projected.timestamp, eventType: projected.eventType, role: projected.role, toolName: projected.toolName, customType: projected.customType, id: projected.id, parentId: projected.parentId, matchedTerms, snippet: projected.snippet, modifiedAt: info.mtime.toISOString(), sizeBytes: info.size, coverage: bytes >= info.size ? "complete" : "partial", warnings: projected.warnings ?? [] }); } if (bytes >= maxBytes) break; } } finally { rl.close(); stream.destroy(); }
  if (bytes < info.size) { const warning = `Scanned first ${bytes} of ${info.size} bytes in ${path}`; warnings.push(warning); for (const r of out) r.warnings.push(warning); }
  return { results: out, warnings };
}

export async function searchSessions(params: SessionSearchParams): Promise<SessionSearchResponse> {
  const queryTerms = sessionSearchTerms(String(params.query ?? "")); if (!queryTerms.length) throw new Error("Please provide more specific search terms.");
  const root = await allowedSessionRoot(params.root, params.allowedRoots); const limit = clampInt(params.limit, 10, 1, 50); const maxFiles = clampInt(params.maxFiles, 300, 1, 1000); const maxBytesPerFile = clampInt(params.maxBytesPerFile, 256 * 1024, 16 * 1024, 1024 * 1024);
  const results: SessionSearchResult[] = []; let files = 0; const warnings: string[] = [];
  for await (const path of walkJsonl(root, { maxFiles, maxDirs: 1000, maxDepth: 8, since: params.since ? new Date(params.since) : undefined, until: params.until ? new Date(params.until) : undefined })) { files += 1; const scored = await scoreSession(path, queryTerms, params, maxBytesPerFile); results.push(...scored.results); warnings.push(...scored.warnings); }
  results.sort((a, b) => b.score - a.score || String(b.timestamp ?? b.modifiedAt).localeCompare(String(a.timestamp ?? a.modifiedAt)));
  if (files >= maxFiles) warnings.push(`Stopped after maxFiles=${maxFiles}`);
  return { query: params.query, root, results: results.slice(0, limit), scanned: { files, maxFiles, maxBytesPerFile }, warnings };
}

export async function sessionExcerpt(params: SessionExcerptParams): Promise<SessionExcerptResponse> {
  const path = await allowedSessionRoot(params.path ?? params.sessionPath, params.allowedRoots); const aroundLine = clampInt(params.aroundLine ?? params.line, 1, 1, Number.MAX_SAFE_INTEGER); const contextLines = clampInt(params.contextLines, 3, 0, 20); const from = Math.max(1, aroundLine - contextLines); const to = aroundLine + contextLines; const maxBytes = clampInt(params.maxBytes, 128 * 1024, 4 * 1024, 512 * 1024);
  const snippets: SessionSnippet[] = []; const warnings: string[] = []; let bytes = 0; let lineNo = 0;
  const stream = createReadStream(path, { encoding: "utf8", highWaterMark: 64 * 1024 }); const rl = createInterface({ input: stream, crlfDelay: Infinity });
  try { for await (const line of rl) { lineNo += 1; bytes += Buffer.byteLength(line, "utf8") + 1; if (lineNo >= from && lineNo <= to) { const p = projectSessionEvent(line); snippets.push({ line: lineNo, timestamp: p.timestamp, eventType: p.eventType, role: p.role, toolName: p.toolName, customType: p.customType, id: p.id, parentId: p.parentId, snippet: p.snippet, warnings: p.warnings }); if (p.warnings?.length) warnings.push(...p.warnings.map(w => `L${lineNo}: ${w}`)); } if (lineNo >= to || bytes >= maxBytes) break; } } finally { rl.close(); stream.destroy(); }
  if (bytes >= maxBytes) warnings.push(`Stopped after maxBytes=${maxBytes}`);
  return { path, snippets, warnings };
}

export async function searchSessionsWithStore(store: ImprovementKitStore, params: SessionSearchParams): Promise<SessionSearchResponse> {
  const result = await searchSessions(params);
  if (params.record) await store.record("feedback.session_search.recorded", { domain: params.domain, feedbackId: params.feedbackId, query: params.query, result });
  if (params.feedbackId && result.results.length) {
    const evidence: EvidenceRef[] = result.results.map(hit => ({ kind: "session", path: hit.path, lineStart: hit.line, lineEnd: hit.line, text: hit.snippet }));
    await linkEvidence(store, { feedbackId: params.feedbackId, evidence });
  }
  return result;
}
