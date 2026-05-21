import { open, stat } from "node:fs/promises";
import { parseSessionService } from "../services/sessions";

export interface LoopTranscriptTailOptions {
  maxBytes?: number;
  maxEntries?: number;
  maxLines?: number;
  preferActiveBranch?: boolean;
}

export interface LoopTranscriptLine {
  kind: "message" | "tool" | "event" | "error";
  text: string;
  role?: string;
  timestamp?: string;
  entryId?: string;
}

export interface LoopTranscriptTail {
  sessionFile: string;
  lines: LoopTranscriptLine[];
  truncated: boolean;
  warnings: string[];
  rollup?: {
    messages: number;
    toolCalls: number;
    toolResults: number;
    errors: number;
    parseErrors: number;
  };
}

const DEFAULT_MAX_BYTES = 128 * 1024;
const DEFAULT_MAX_ENTRIES = 80;
const DEFAULT_MAX_LINES = 200;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function oneLine(value: unknown, max = 500): string {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return oneLine(content);
  const parts = content.map(part => {
    const record = asRecord(part);
    if (!record) return oneLine(part);
    if (typeof record.text === "string") return record.text;
    if (record.type === "toolCall") return `tool call ${oneLine(record.name ?? record.toolName ?? record.id ?? "")}`;
    if (record.type === "toolResult") return `tool result ${oneLine(record.name ?? record.toolName ?? record.id ?? "")}`;
    return oneLine(record);
  }).filter(Boolean);
  return parts.join(" ");
}

export function formatSessionEntryForLoopTranscript(entry: unknown): LoopTranscriptLine {
  const record = asRecord(entry) ?? {};
  const message = asRecord(record.message);
  const role = typeof message?.role === "string" ? message.role : typeof record.role === "string" ? record.role : undefined;
  const timestamp = typeof record.timestamp === "string" ? record.timestamp : undefined;
  const entryId = typeof record.id === "string" ? record.id : undefined;
  if (message) {
    const isTool = role === "toolResult" || role === "bashExecution" || (Array.isArray(message.content) && message.content.some(part => asRecord(part)?.type === "toolCall"));
    const text = contentText(message.content ?? message.text ?? message.summary ?? message.finalResponse ?? message.errorMessage);
    return { kind: message.isError || message.errorMessage ? "error" : isTool ? "tool" : "message", role, timestamp, entryId, text: `${role ?? "message"}: ${oneLine(text)}` };
  }
  const type = typeof record.type === "string" ? record.type : "entry";
  if (type === "custom_message" || type === "custom") return { kind: "event", timestamp, entryId, text: `${type}: ${oneLine(record.text ?? record.message ?? record.summary ?? record)}` };
  if (type === "session") return { kind: "event", timestamp, entryId, text: "session started" };
  if (type === "parse_error") return { kind: "error", timestamp, entryId, text: `parse error: ${oneLine(record.error)}` };
  return { kind: "event", timestamp, entryId, text: `${type}: ${oneLine(record.summary ?? record.label ?? record)}` };
}

async function readTailText(path: string, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  const info = await stat(path);
  const start = Math.max(0, info.size - maxBytes);
  const length = info.size - start;
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    await file.read(buffer, 0, length, start);
    let text = buffer.toString("utf8");
    if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    return { text, truncated: start > 0 };
  } finally {
    await file.close();
  }
}

function parseTailJsonl(text: string, warnings: string[]): unknown[] {
  return text.split("\n").filter(Boolean).flatMap((line, index) => {
    try { return [JSON.parse(line)]; }
    catch (error) { warnings.push(`line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`); return [{ type: "parse_error", error: error instanceof Error ? error.message : String(error) }]; }
  });
}

export async function readLoopTranscriptTail(sessionFile: string | undefined, options: LoopTranscriptTailOptions = {}): Promise<LoopTranscriptTail> {
  const file = sessionFile ?? "";
  const maxBytes = Math.max(1024, options.maxBytes ?? DEFAULT_MAX_BYTES);
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const maxLines = Math.max(1, options.maxLines ?? DEFAULT_MAX_LINES);
  if (!sessionFile) return { sessionFile: file, lines: [], truncated: false, warnings: ["No session file is available for this session binding."] };

  const warnings: string[] = [];
  if (options.preferActiveBranch !== false) {
    try {
      const parsed = await parseSessionService(sessionFile);
      const entries = parsed.activeBranch.length ? parsed.activeBranch : parsed.entries;
      return {
        sessionFile,
        lines: entries.slice(-maxEntries).map(formatSessionEntryForLoopTranscript).slice(-maxLines),
        truncated: entries.length > maxEntries,
        warnings: parsed.parserErrors.map(error => `line ${error.line}: ${error.error}`),
        rollup: { messages: parsed.rollup.messages, toolCalls: parsed.rollup.toolCalls, toolResults: parsed.rollup.toolResults, errors: parsed.rollup.errors, parseErrors: parsed.rollup.parseErrors }
      };
    } catch (error) {
      warnings.push(`active branch parse failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  try {
    const tail = await readTailText(sessionFile, maxBytes);
    const entries = parseTailJsonl(tail.text, warnings).slice(-maxEntries);
    return { sessionFile, lines: entries.map(formatSessionEntryForLoopTranscript).slice(-maxLines), truncated: tail.truncated || entries.length >= maxEntries, warnings };
  } catch (error) {
    return { sessionFile, lines: [], truncated: false, warnings: [`Unable to read session file: ${error instanceof Error ? error.message : String(error)}`] };
  }
}
