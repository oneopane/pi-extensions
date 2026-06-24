import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { defaultPiSessionRoot, projectPiSessionRoot, readPiSessionIndexRecord, scanPiSessionRoots, type PiSessionIndexRecord } from "../pi/session-index/index";
import { clipOneLinePreview, formatAxiRows, formatNextSteps, quoteCell, truncateText } from "../axi/format";

export type SessionScope = "project" | "global" | "current";
export type SessionQueryMode = "recent" | "search" | "resolve";
export type SessionReadMode = "summary" | "transcript" | "tools" | "excerpt";
export type SessionReportKind = "overview" | "usage_stats" | "error_stats" | "handoff_context";

export interface SessionAxiBaseParams {
  root?: string;
  scope?: SessionScope;
  limit?: number;
  maxChars?: number;
  full?: boolean;
  currentSessionFile?: string;
}

export interface SessionQueryParams extends SessionAxiBaseParams {
  mode?: SessionQueryMode;
  query?: string;
  ref?: string;
  cwd?: string;
  toolName?: string;
  maxFiles?: number;
  maxBytesPerFile?: number;
}

export interface SessionReadParams extends SessionAxiBaseParams {
  ref?: string;
  mode?: SessionReadMode;
  toolName?: string;
  line?: number;
  contextLines?: number;
  includeToolArgs?: boolean;
  includeToolResults?: boolean;
  maxBytes?: number;
  maxLines?: number;
}

export interface SessionReportParams extends SessionAxiBaseParams {
  kind?: SessionReportKind;
  query?: string;
  cwd?: string;
  toolName?: string;
  maxFiles?: number;
  maxBytesPerFile?: number;
}

export interface SessionQueryHit {
  sessionFile: string;
  sessionId?: string;
  cwd?: string;
  line?: number;
  timestamp?: string;
  role?: string;
  toolName?: string;
  preview: string;
}

export interface SessionQueryResult {
  kind: "session_query";
  mode: SessionQueryMode;
  scope: SessionScope;
  total: number;
  sessions: PiSessionIndexRecord[];
  hits: SessionQueryHit[];
  scannedFiles: number;
  warnings: string[];
  truncated: boolean;
}

export interface ParsedSessionEntry {
  line: number;
  id?: string;
  timestamp?: string;
  type: string;
  role?: string;
  text?: string;
  toolCalls: ParsedToolCall[];
  toolResult?: ParsedToolResult;
  preview: string;
  isError?: boolean;
}

export interface ParsedToolCall {
  id?: string;
  name: string;
  argumentsPreview: string;
}

export interface ParsedToolResult {
  callId?: string;
  toolName: string;
  isError?: boolean;
  preview: string;
}

export interface ParsedSession {
  kind: "parsed_session";
  sessionFile: string;
  header?: { id?: string; timestamp?: string; cwd?: string; parentSession?: string };
  entries: ParsedSessionEntry[];
  bytesRead: number;
  linesRead: number;
  truncated: boolean;
  warnings: string[];
  totals: {
    entries: number;
    messages: number;
    userMessages: number;
    assistantMessages: number;
    toolCalls: number;
    toolResults: number;
    toolErrors: number;
  };
}

export interface SessionReadResult {
  kind: "session_read";
  mode: SessionReadMode;
  sessionFile: string;
  parsed: ParsedSession;
  items: ParsedSessionEntry[];
  truncated: boolean;
  warnings: string[];
}

export interface SessionReportResult {
  kind: "session_report";
  reportKind: SessionReportKind;
  scope: SessionScope;
  sessions: PiSessionIndexRecord[];
  stats: {
    sessions: number;
    entries: number;
    messages: number;
    toolCalls: number;
    toolResults: number;
    toolErrors: number;
  };
  toolCounts: Array<{ toolName: string; calls: number; results: number; errors: number }>;
  items: string[];
  warnings: string[];
  truncated: boolean;
}

const DEFAULT_LIMIT = 25;
const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_MAX_FILES = 500;
const DEFAULT_MAX_BYTES_PER_FILE = 2 * 1024 * 1024;
const DEFAULT_READ_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_LINES = 50_000;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback;
}

function homeScrubbed(value: string): string {
  const home = homedir();
  return value.startsWith(home) ? `~${value.slice(home.length)}` : value;
}

function redactString(value: string): string {
  let out = value.replaceAll(homedir(), "~");
  out = out.replace(/(authorization|cookie|x-api-key|api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,'\"]+/gi, "$1=<redacted>");
  out = out.replace(/-----BEGIN [^-]+ PRIVATE KEY-----[\s\S]*?-----END [^-]+ PRIVATE KEY-----/g, "<redacted-private-key>");
  out = out.replace(/\b[A-Za-z0-9_=-]{48,}\b/g, "<redacted-token>");
  return out;
}

function preview(value: string, maxChars = 180, full = false): string {
  return clipOneLinePreview(redactString(value), maxChars, full);
}

function stringifyBounded(value: unknown, maxChars = 400, full = false): string {
  let raw: string;
  try {
    raw = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    raw = String(value);
  }
  return preview(raw ?? "", maxChars, full);
}

function textBlocks(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const block of content) {
    if (typeof block !== "object" || block === null) continue;
    const candidate = block as Record<string, unknown>;
    if (candidate.type === "text" && typeof candidate.text === "string") out.push(candidate.text);
  }
  return out;
}

function toolCalls(content: unknown, full = false): ParsedToolCall[] {
  if (!Array.isArray(content)) return [];
  const out: ParsedToolCall[] = [];
  for (const block of content) {
    if (typeof block !== "object" || block === null) continue;
    const candidate = block as Record<string, unknown>;
    if (candidate.type !== "toolCall") continue;
    const name = typeof candidate.name === "string" ? candidate.name : "<unknown>";
    out.push({
      id: typeof candidate.id === "string" ? candidate.id : undefined,
      name,
      argumentsPreview: stringifyBounded(candidate.arguments, 500, full),
    });
  }
  return out;
}

function parseEntry(raw: unknown, line: number, full = false): ParsedSessionEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === "string" ? obj.type : "unknown";

  if (type === "session") {
    return {
      line,
      type,
      timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
      preview: preview(`session ${typeof obj.id === "string" ? obj.id : ""} ${typeof obj.cwd === "string" ? obj.cwd : ""}`, 220, full),
      toolCalls: [],
    };
  }

  if (type === "message" && typeof obj.message === "object" && obj.message !== null) {
    const message = obj.message as Record<string, unknown>;
    const role = typeof message.role === "string" ? message.role : undefined;
    const text = textBlocks(message.content).join("\n").trim();
    const calls = toolCalls(message.content, full);

    if (role === "toolResult") {
      const result: ParsedToolResult = {
        callId: typeof message.toolCallId === "string" ? message.toolCallId : undefined,
        toolName: typeof message.toolName === "string" ? message.toolName : "<unknown>",
        isError: typeof message.isError === "boolean" ? message.isError : undefined,
        preview: stringifyBounded(message.content, 500, full),
      };
      return {
        line,
        id: typeof obj.id === "string" ? obj.id : undefined,
        timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
        type,
        role,
        toolResult: result,
        isError: result.isError,
        preview: `${result.toolName}${result.isError ? " error" : " result"}: ${result.preview}`,
        toolCalls: [],
      };
    }

    const pieces = [
      text ? preview(text, 260, full) : "",
      ...calls.map((call) => `tool:${call.name} ${call.argumentsPreview}`),
    ].filter(Boolean);
    return {
      line,
      id: typeof obj.id === "string" ? obj.id : undefined,
      timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
      type,
      role,
      text: text ? redactString(text) : undefined,
      toolCalls: calls,
      preview: pieces.join(" | ") || `${role ?? "message"}`,
    };
  }

  if (type === "bashExecution") {
    const command = typeof obj.command === "string" ? obj.command : "";
    return {
      line,
      id: typeof obj.id === "string" ? obj.id : undefined,
      timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
      type,
      role: "toolResult",
      toolResult: { toolName: "bash", isError: Boolean(obj.isError), preview: preview(command || stringifyBounded(obj, 300, full), 300, full) },
      isError: Boolean(obj.isError),
      preview: `bash execution: ${preview(command || stringifyBounded(obj, 300, full), 300, full)}`,
      toolCalls: [],
    };
  }

  const customPreview = typeof obj.content === "string" ? obj.content : stringifyBounded(obj, 300, full);
  return {
    line,
    id: typeof obj.id === "string" ? obj.id : undefined,
    timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
    type,
    preview: preview(customPreview, 260, full),
    toolCalls: [],
  };
}

function addTotals(parsed: ParsedSession): void {
  parsed.totals.entries = parsed.entries.length;
  for (const entry of parsed.entries) {
    if (entry.type === "message") parsed.totals.messages += 1;
    if (entry.role === "user") parsed.totals.userMessages += 1;
    if (entry.role === "assistant") parsed.totals.assistantMessages += 1;
    parsed.totals.toolCalls += entry.toolCalls.length;
    if (entry.toolResult) {
      parsed.totals.toolResults += 1;
      if (entry.toolResult.isError) parsed.totals.toolErrors += 1;
    }
  }
}

export async function parseSessionFile(sessionFile: string, params: { maxBytes?: number; maxLines?: number; full?: boolean } = {}): Promise<ParsedSession> {
  const resolved = resolve(sessionFile);
  const maxBytes = clampInt(params.maxBytes, DEFAULT_READ_MAX_BYTES, 1024, 64 * 1024 * 1024);
  const maxLines = clampInt(params.maxLines, DEFAULT_MAX_LINES, 1, 500_000);
  const warnings: string[] = [];
  const info = await stat(resolved);
  const byteLimit = Math.min(info.size, maxBytes);
  const stream = createReadStream(resolved, { encoding: "utf8", start: 0, end: Math.max(0, byteLimit - 1) });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  const entries: ParsedSessionEntry[] = [];
  let line = 0;
  let header: ParsedSession["header"];

  try {
    for await (const rawLine of rl) {
      line += 1;
      if (line > maxLines) {
        warnings.push(`Stopped after maxLines=${maxLines}`);
        break;
      }
      if (!rawLine.trim()) continue;
      let raw: unknown;
      try {
        raw = JSON.parse(rawLine);
      } catch (error) {
        warnings.push(`Line ${line} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (typeof raw === "object" && raw !== null && (raw as { type?: unknown }).type === "session") {
        const obj = raw as Record<string, unknown>;
        header = {
          id: typeof obj.id === "string" ? obj.id : undefined,
          timestamp: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
          cwd: typeof obj.cwd === "string" ? obj.cwd : undefined,
          parentSession: typeof obj.parentSession === "string" ? obj.parentSession : undefined,
        };
      }
      const entry = parseEntry(raw, line, params.full);
      if (entry) entries.push(entry);
    }
  } finally {
    rl.close();
  }

  const parsed: ParsedSession = {
    kind: "parsed_session",
    sessionFile: resolved,
    header,
    entries,
    bytesRead: byteLimit,
    linesRead: line,
    truncated: info.size > byteLimit || line > maxLines,
    warnings,
    totals: { entries: 0, messages: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, toolErrors: 0 },
  };
  if (info.size > byteLimit) parsed.warnings.push(`Stopped after maxBytes=${maxBytes}`);
  addTotals(parsed);
  return parsed;
}

function pathWithin(base: string, target: string): boolean {
  const rel = relative(resolve(base), resolve(target));
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/") && !rel.startsWith("\\"));
}

async function allowedRoots(cwd: string): Promise<string[]> {
  const roots = [defaultPiSessionRoot(), projectPiSessionRoot(cwd), process.env.PI_CODING_AGENT_SESSION_DIR].filter((value): value is string => Boolean(value));
  return roots.map((root) => resolve(root));
}

async function assertAllowedSessionFile(file: string, cwd: string): Promise<string> {
  const resolved = resolve(file.replace(/^~(?=\/|$)/, homedir()));
  const roots = await allowedRoots(cwd);
  if (!roots.some((root) => pathWithin(root, resolved))) {
    throw new Error(`Session file is outside allowed Pi session roots: ${homeScrubbed(resolved)}`);
  }
  return resolved;
}

async function scanSessions(params: SessionAxiBaseParams & { cwd?: string; maxFiles?: number; maxBytesPerFile?: number } = {}): Promise<{ records: PiSessionIndexRecord[]; scannedFiles: number; warnings: string[] }> {
  const cwd = params.root ?? process.cwd();
  const scope = params.scope ?? "project";
  const explicitEnvRoot = process.env.PI_CODING_AGENT_SESSION_DIR;
  const scan = await scanPiSessionRoots({
    cwd,
    roots: explicitEnvRoot && scope !== "global" ? [{ root: explicitEnvRoot, label: "env-session-dir", allowMissing: true }] : undefined,
    includeDefaultPiRoot: scope === "global" || !explicitEnvRoot,
    includeProjectRoots: true,
    maxFiles: clampInt(params.maxFiles, DEFAULT_MAX_FILES, 1, 100_000),
    maxBytesPerFile: clampInt(params.maxBytesPerFile, DEFAULT_MAX_BYTES_PER_FILE, 1024, 16 * 1024 * 1024),
  });
  const wantedCwd = params.cwd ?? cwd;
  const records = scope === "global" ? scan.records : scan.records.filter((record) => record.cwd === wantedCwd || pathWithin(wantedCwd, record.sessionFile));
  records.sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
  return { records, scannedFiles: scan.scanned.files, warnings: scan.warnings };
}

async function resolveSessionRef(ref: string | undefined, params: SessionAxiBaseParams = {}): Promise<PiSessionIndexRecord> {
  const cwd = params.root ?? process.cwd();
  const actualRef = ref === "current" || !ref ? params.currentSessionFile : ref;
  if (!actualRef) throw new Error("No session ref provided and no current session file is available");

  if (actualRef.endsWith(".jsonl") || actualRef.includes("/") || actualRef.startsWith("~")) {
    const file = await assertAllowedSessionFile(actualRef, cwd);
    return readPiSessionIndexRecord(file, { cwd, maxBytesPerFile: DEFAULT_MAX_BYTES_PER_FILE });
  }

  const scanned = await scanSessions({ ...params, root: cwd, scope: params.scope ?? "project", maxFiles: DEFAULT_MAX_FILES });
  const record = scanned.records.find((candidate) => candidate.sessionId === actualRef || basename(candidate.sessionFile).includes(actualRef) || candidate.ownerId === actualRef);
  if (!record) throw new Error(`No session matched ref ${actualRef}`);
  return record;
}

function sessionMatchesQuery(entry: ParsedSessionEntry, query: string | undefined, toolName: string | undefined): boolean {
  if (toolName) {
    const toolMatches = entry.toolCalls.some((call) => call.name === toolName) || entry.toolResult?.toolName === toolName;
    if (!toolMatches) return false;
  }
  if (!query) return true;
  const haystack = [entry.preview, entry.text, ...entry.toolCalls.map((call) => `${call.name} ${call.argumentsPreview}`), entry.toolResult?.preview].filter(Boolean).join("\n").toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export async function runSessionQuery(params: SessionQueryParams = {}): Promise<SessionQueryResult> {
  const mode = params.mode ?? (params.ref ? "resolve" : params.query ? "search" : "recent");
  const scope = params.scope ?? "project";
  const limit = clampInt(params.limit, DEFAULT_LIMIT, 1, 200);
  const warnings: string[] = [];

  if (mode === "resolve") {
    const record = await resolveSessionRef(params.ref, params);
    return { kind: "session_query", mode, scope, total: 1, sessions: [record], hits: [], scannedFiles: 1, warnings: record.warnings, truncated: false };
  }

  const scanned = await scanSessions(params);
  warnings.push(...scanned.warnings);
  const sessions = scanned.records.slice(0, limit);
  const hits: SessionQueryHit[] = [];

  if (mode === "search" || params.toolName) {
    for (const record of scanned.records) {
      if (hits.length >= limit) break;
      if (record.status !== "present") continue;
      const parsed = await parseSessionFile(record.realSessionFile, { maxBytes: params.maxBytesPerFile ?? DEFAULT_MAX_BYTES_PER_FILE, full: params.full }).catch((error) => {
        warnings.push(`Unable to parse ${homeScrubbed(record.realSessionFile)}: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
      });
      if (!parsed) continue;
      for (const entry of parsed.entries) {
        if (!sessionMatchesQuery(entry, params.query, params.toolName)) continue;
        hits.push({ sessionFile: record.sessionFile, sessionId: record.sessionId, cwd: record.cwd, line: entry.line, timestamp: entry.timestamp, role: entry.role, toolName: entry.toolCalls[0]?.name ?? entry.toolResult?.toolName, preview: preview(entry.preview, 220, params.full) });
        if (hits.length >= limit) break;
      }
    }
  }

  return {
    kind: "session_query",
    mode,
    scope,
    total: mode === "search" || params.toolName ? hits.length : scanned.records.length,
    sessions: mode === "search" || params.toolName ? scanned.records.slice(0, Math.min(scanned.records.length, limit)) : sessions,
    hits,
    scannedFiles: scanned.scannedFiles,
    warnings,
    truncated: (mode === "search" || params.toolName ? hits.length >= limit : scanned.records.length > sessions.length),
  };
}

export async function runSessionRead(params: SessionReadParams = {}): Promise<SessionReadResult> {
  const mode = params.mode ?? "summary";
  const limit = clampInt(params.limit, DEFAULT_LIMIT, 1, 500);
  const record = await resolveSessionRef(params.ref ?? "current", params);
  const parsed = await parseSessionFile(record.realSessionFile, { maxBytes: params.maxBytes, maxLines: params.maxLines, full: params.full });
  const warnings = [...record.warnings, ...parsed.warnings];
  let entries = parsed.entries;

  if (params.toolName) entries = entries.filter((entry) => entry.toolCalls.some((call) => call.name === params.toolName) || entry.toolResult?.toolName === params.toolName);
  if (mode === "transcript") entries = entries.filter((entry) => entry.role === "user" || entry.role === "assistant");
  if (mode === "tools") entries = entries.filter((entry) => entry.toolCalls.length || entry.toolResult);
  if (mode === "excerpt" && params.line) {
    const context = clampInt(params.contextLines, 8, 0, 100);
    entries = entries.filter((entry) => Math.abs(entry.line - params.line!) <= context);
  }
  if (mode === "summary") entries = entries.filter((entry) => entry.role === "user" || entry.role === "assistant" || entry.toolCalls.length || entry.toolResult).slice(0, limit);
  else entries = entries.slice(0, limit);

  return { kind: "session_read", mode, sessionFile: record.sessionFile, parsed, items: entries, truncated: entries.length < parsed.entries.length, warnings };
}

export async function runSessionReport(params: SessionReportParams = {}): Promise<SessionReportResult> {
  const reportKind = params.kind ?? "overview";
  const scope = params.scope ?? "project";
  const limit = clampInt(params.limit, DEFAULT_LIMIT, 1, 200);
  const scanned = await scanSessions(params);
  const sessions = scanned.records.slice(0, limit);
  const warnings = [...scanned.warnings];
  const toolMap = new Map<string, { toolName: string; calls: number; results: number; errors: number }>();
  const stats = { sessions: sessions.length, entries: 0, messages: 0, toolCalls: 0, toolResults: 0, toolErrors: 0 };
  const items: string[] = [];

  for (const record of sessions) {
    if (record.status !== "present") continue;
    const parsed = await parseSessionFile(record.realSessionFile, { maxBytes: params.maxBytesPerFile ?? DEFAULT_MAX_BYTES_PER_FILE, full: params.full }).catch((error) => {
      warnings.push(`Unable to parse ${homeScrubbed(record.realSessionFile)}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (!parsed) continue;
    stats.entries += parsed.totals.entries;
    stats.messages += parsed.totals.messages;
    stats.toolCalls += parsed.totals.toolCalls;
    stats.toolResults += parsed.totals.toolResults;
    stats.toolErrors += parsed.totals.toolErrors;

    for (const entry of parsed.entries) {
      for (const call of entry.toolCalls) {
        const row = toolMap.get(call.name) ?? { toolName: call.name, calls: 0, results: 0, errors: 0 };
        row.calls += 1;
        toolMap.set(call.name, row);
      }
      if (entry.toolResult) {
        const row = toolMap.get(entry.toolResult.toolName) ?? { toolName: entry.toolResult.toolName, calls: 0, results: 0, errors: 0 };
        row.results += 1;
        if (entry.toolResult.isError) row.errors += 1;
        toolMap.set(entry.toolResult.toolName, row);
      }
    }

    if (reportKind === "handoff_context") {
      const firstUser = parsed.entries.find((entry) => entry.role === "user")?.preview;
      const latestAssistant = [...parsed.entries].reverse().find((entry) => entry.role === "assistant" && entry.preview)?.preview;
      items.push(`${homeScrubbed(record.sessionFile)} | ${preview(firstUser ?? "", 120, params.full)} | latest: ${preview(latestAssistant ?? "", 120, params.full)}`);
    }
  }

  const toolCounts = [...toolMap.values()].sort((a, b) => b.calls + b.results - (a.calls + a.results));
  if (reportKind !== "handoff_context") {
    items.push(...sessions.map((record) => `${homeScrubbed(record.sessionFile)},${record.sessionId ?? "-"},${quoteCell(record.cwd ?? "")},${record.entryCount ?? 0}`));
  }

  return { kind: "session_report", reportKind, scope, sessions, stats, toolCounts, items: items.slice(0, limit), warnings, truncated: scanned.records.length > sessions.length };
}

export function formatSessionQueryResult(result: SessionQueryResult, maxChars = DEFAULT_MAX_CHARS, full = false): string {
  const base = [`session_query:`, `  mode: ${result.mode}`, `  scope: ${result.scope}`, `  total: ${result.total}`, `  sessions: ${result.sessions.length}`, `  hits: ${result.hits.length}`, `  scanned_files: ${result.scannedFiles}`, `  truncated: ${result.truncated}`];
  const sessionRows = result.sessions.map((record) => `${homeScrubbed(record.sessionFile)},${record.sessionId ?? "-"},${quoteCell(record.cwd ?? "")},${record.entryCount ?? 0},${record.modifiedAt}`);
  const hitRows = result.hits.map((hit) => `${homeScrubbed(hit.sessionFile)},${hit.line ?? "-"},${hit.role ?? "-"},${hit.toolName ?? "-"},${quoteCell(hit.preview)}`);
  const warnings = result.warnings.slice(0, 5).map((warning) => quoteCell(warning));
  const text = [
    ...base,
    formatAxiRows("sessions", ["file", "id", "cwd", "entries", "modified"], sessionRows),
    ...(hitRows.length ? [formatAxiRows("hits", ["file", "line", "role", "tool", "preview"], hitRows)] : []),
    ...(warnings.length ? [formatAxiRows("warnings", ["warning"], warnings)] : []),
  ].join("\n") + formatNextSteps(result.sessions[0] ? [`session_read({ref:${JSON.stringify(result.sessions[0].sessionId ?? result.sessions[0].sessionFile)}})`, `session_report({kind:"usage_stats"})`] : []);
  return truncateText(text, maxChars, full).text;
}

export function formatSessionReadResult(result: SessionReadResult, params: { maxChars?: number; full?: boolean; includeToolArgs?: boolean; includeToolResults?: boolean } = {}): string {
  const parsed = result.parsed;
  const base = [`session_read:`, `  mode: ${result.mode}`, `  file: ${homeScrubbed(result.sessionFile)}`, `  session_id: ${parsed.header?.id ?? "-"}`, `  cwd: ${parsed.header?.cwd ? homeScrubbed(parsed.header.cwd) : "-"}`, `  entries: ${parsed.totals.entries}`, `  messages: ${parsed.totals.messages}`, `  tool_calls: ${parsed.totals.toolCalls}`, `  tool_results: ${parsed.totals.toolResults}`, `  tool_errors: ${parsed.totals.toolErrors}`, `  truncated: ${result.truncated || parsed.truncated}`];
  const rows = result.items.map((entry) => {
    const tool = entry.toolCalls.map((call) => call.name).join("+") || entry.toolResult?.toolName || "-";
    let value = entry.preview;
    if (!params.includeToolArgs && entry.toolCalls.length) value = entry.toolCalls.map((call) => `tool:${call.name}`).join(" | ");
    if (!params.includeToolResults && entry.toolResult) value = `${entry.toolResult.toolName}${entry.toolResult.isError ? " error" : " result"}`;
    return `${entry.line},${entry.role ?? entry.type},${tool},${quoteCell(preview(value, 260, params.full))}`;
  });
  const warnings = result.warnings.slice(0, 5).map((warning) => quoteCell(warning));
  const text = [...base, formatAxiRows("items", ["line", "role", "tool", "preview"], rows), ...(warnings.length ? [formatAxiRows("warnings", ["warning"], warnings)] : [])].join("\n");
  return truncateText(text, params.maxChars ?? DEFAULT_MAX_CHARS, params.full).text;
}

export function formatSessionReportResult(result: SessionReportResult, maxChars = DEFAULT_MAX_CHARS, full = false): string {
  const base = [`session_report:`, `  kind: ${result.reportKind}`, `  scope: ${result.scope}`, `  sessions: ${result.stats.sessions}`, `  entries: ${result.stats.entries}`, `  messages: ${result.stats.messages}`, `  tool_calls: ${result.stats.toolCalls}`, `  tool_results: ${result.stats.toolResults}`, `  tool_errors: ${result.stats.toolErrors}`, `  truncated: ${result.truncated}`];
  const toolRows = result.toolCounts.map((tool) => `${tool.toolName},${tool.calls},${tool.results},${tool.errors}`);
  const itemRows = result.items.map((item) => quoteCell(item));
  const warnings = result.warnings.slice(0, 5).map((warning) => quoteCell(warning));
  const text = [...base, formatAxiRows("tools", ["tool", "calls", "results", "errors"], toolRows), formatAxiRows(result.reportKind === "handoff_context" ? "handoff_context" : "sessions", ["item"], itemRows), ...(warnings.length ? [formatAxiRows("warnings", ["warning"], warnings)] : [])].join("\n");
  return truncateText(text, maxChars, full).text;
}

export function classifySessionShellCommand(command: string): { tool: string; reason: string } | undefined {
  const trimmed = command.trim();
  if (!trimmed) return undefined;
  const mentionsSessions = /\.pi\/agent\/sessions|\.pi\/sessions|session.*\.jsonl|\.jsonl/.test(trimmed);
  const parsesJsonl = /\b(jq|python3?|node|rg|grep|find|cat|tail|head)\b/.test(trimmed);
  if (mentionsSessions && parsesJsonl) return { tool: "session_query/session_read", reason: "Pi session JSONL inspection should use session_axi for redaction, bounds, and schema-aware parsing." };
  return undefined;
}
