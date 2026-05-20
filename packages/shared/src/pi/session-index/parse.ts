import { open, stat } from "node:fs/promises";
import type { PiSessionHeaderMetadata, PiSessionParsedMetadata, PiSessionParseOptions } from "./types";

const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_MAX_LINES = 10_000;

function obj(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback;
}

function normalizeHeader(value: unknown): PiSessionHeaderMetadata | undefined {
  const entry = obj(value);
  if (!entry || entry.type !== "session") return undefined;
  const id = str(entry.id);
  const timestamp = str(entry.timestamp);
  const cwd = str(entry.cwd);
  if (!id || !timestamp || !cwd) return undefined;
  const version = num(entry.version);
  return {
    type: "session",
    id,
    timestamp,
    cwd,
    version,
    parentSession: str(entry.parentSession),
  };
}

function contentToText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  const parts: string[] = [];
  for (const item of content) {
    const block = obj(item);
    if (!block) continue;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.join("\n") || undefined;
}

function firstUserMessageText(entry: Record<string, unknown>): string | undefined {
  if (entry.type !== "message") return undefined;
  const message = obj(entry.message);
  if (!message || message.role !== "user") return undefined;
  const text = contentToText(message.content);
  return text?.slice(0, 1000);
}

export async function parsePiSessionFile(path: string, options: PiSessionParseOptions = {}): Promise<PiSessionParsedMetadata> {
  const maxBytes = clampInt(options.maxBytes, DEFAULT_MAX_BYTES, 1024, 32 * 1024 * 1024);
  const maxLines = clampInt(options.maxLines, DEFAULT_MAX_LINES, 1, 1_000_000);
  const warnings: string[] = [];
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    return {
      path,
      entryCount: 0,
      bytesRead: 0,
      truncated: false,
      status: "unreadable",
      warnings: [`Unable to stat session file: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
  if (!info.isFile()) {
    return {
      path,
      entryCount: 0,
      bytesRead: 0,
      truncated: false,
      status: "unreadable",
      warnings: ["Path is not a regular file"],
    };
  }

  const bytesToRead = Math.min(info.size, maxBytes);
  const buffer = Buffer.alloc(bytesToRead);
  let bytesRead = 0;
  let handle;
  try {
    handle = await open(path, "r");
    if (bytesToRead > 0) {
      const result = await handle.read(buffer, 0, bytesToRead, 0);
      bytesRead = result.bytesRead;
    }
  } catch (error) {
    return {
      path,
      entryCount: 0,
      bytesRead,
      truncated: false,
      status: "unreadable",
      warnings: [`Unable to read session file: ${error instanceof Error ? error.message : String(error)}`],
    };
  } finally {
    await handle?.close().catch(() => undefined);
  }

  const truncated = bytesRead < info.size;
  if (truncated) warnings.push(`Scanned first ${bytesRead} of ${info.size} bytes`);

  const text = buffer.subarray(0, bytesRead).toString("utf8");
  const endsWithLineBreak = text.endsWith("\n") || text.endsWith("\r");
  const lines = text.split(/\r?\n/);
  if (endsWithLineBreak && lines[lines.length - 1] === "") lines.pop();

  let header: PiSessionHeaderMetadata | undefined;
  let sawFirstContentLine = false;
  let entryCount = 0;
  let sessionName: string | undefined;
  let firstUserMessage: string | undefined;
  let parsedLineCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    if (parsedLineCount >= maxLines) {
      warnings.push(`Stopped after maxLines=${maxLines}`);
      break;
    }
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;
    parsedLineCount += 1;
    const isLastLine = i === lines.length - 1;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      if (isLastLine && !endsWithLineBreak) {
        warnings.push(`Ignored partial trailing JSONL line ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
      } else {
        warnings.push(`Malformed JSONL line ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!sawFirstContentLine) sawFirstContentLine = true;
      continue;
    }

    const entry = obj(parsed);
    if (!entry) {
      warnings.push(`JSONL line ${i + 1} is not an object`);
      if (!sawFirstContentLine) sawFirstContentLine = true;
      continue;
    }

    if (!sawFirstContentLine) {
      sawFirstContentLine = true;
      header = normalizeHeader(entry);
      if (!header) warnings.push(`First JSONL object is not a valid Pi session header`);
      continue;
    }

    if (entry.type === "session" && !header) {
      header = normalizeHeader(entry);
      if (!header) warnings.push(`Session header line ${i + 1} is invalid`);
      continue;
    }

    entryCount += 1;
    if (entry.type === "session_info" && typeof entry.name === "string") sessionName = entry.name;
    if (!firstUserMessage) firstUserMessage = firstUserMessageText(entry);
  }

  if (!sawFirstContentLine) warnings.push("Session file is empty");
  if (!header) warnings.push("No valid Pi session header found");

  return {
    path,
    header,
    sessionName,
    firstUserMessage,
    entryCount,
    bytesRead,
    truncated,
    status: header ? "present" : "malformed",
    warnings,
  };
}
