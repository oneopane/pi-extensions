import path from "node:path";
import { byteLength, byteTruncate, sha256Hex } from "../hash";
import type { PromptLineRange } from "./types";

export interface PromptLineRangeValidationIssue {
  code: "invalid-range";
  message: string;
  path: string;
}

export interface PromptLineRangeValidationResult {
  ok: boolean;
  issues: PromptLineRangeValidationIssue[];
}

export interface RenderLineNumberedExcerptOptions {
  lineNumbers?: boolean;
  language?: string;
  maxBytes?: number;
  truncationMarker?: string;
}

export function validateLineRanges(ranges: PromptLineRange[], pathPrefix = "$.ranges"): PromptLineRangeValidationResult {
  const issues: PromptLineRangeValidationIssue[] = [];
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return { ok: false, issues: [{ code: "invalid-range", message: "ranges must be a non-empty array", path: pathPrefix }] };
  }
  ranges.forEach((range, index) => {
    const path = `${pathPrefix}[${index}]`;
    if (!range || typeof range !== "object") {
      issues.push({ code: "invalid-range", message: "range must be an object", path });
      return;
    }
    if (!Number.isInteger(range.startLine) || range.startLine < 1) issues.push({ code: "invalid-range", message: "startLine must be a positive integer", path: `${path}.startLine` });
    if (!Number.isInteger(range.endLine) || range.endLine < 1) issues.push({ code: "invalid-range", message: "endLine must be a positive integer", path: `${path}.endLine` });
    if (Number.isInteger(range.startLine) && Number.isInteger(range.endLine) && range.endLine < range.startLine) issues.push({ code: "invalid-range", message: "endLine must be greater than or equal to startLine", path });
  });
  return { ok: issues.length === 0, issues };
}

export function expandLineRanges(ranges: PromptLineRange[], options: { contextLines?: number; totalLines?: number } = {}): PromptLineRange[] {
  const contextLines = Math.max(0, Math.floor(options.contextLines ?? 0));
  const totalLines = options.totalLines === undefined ? undefined : Math.max(0, Math.floor(options.totalLines));
  return ranges.map(range => {
    const startLine = Math.max(1, range.startLine - contextLines);
    const endLine = totalLines === undefined ? range.endLine + contextLines : Math.min(totalLines, range.endLine + contextLines);
    return { startLine, endLine: Math.max(startLine, endLine) };
  });
}

export function mergeLineRanges(ranges: PromptLineRange[], options: { mergeGapLines?: number } = {}): PromptLineRange[] {
  if (ranges.length === 0) return [];
  const mergeGapLines = Math.max(0, Math.floor(options.mergeGapLines ?? 0));
  const sorted = ranges.map(range => ({ ...range })).sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const merged: PromptLineRange[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (!previous) {
      merged.push(range);
      continue;
    }
    if (range.startLine <= previous.endLine + 1 + mergeGapLines) previous.endLine = Math.max(previous.endLine, range.endLine);
    else merged.push(range);
  }
  return merged;
}

export function splitTextLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function excerptLines(lines: string[], ranges: PromptLineRange[]): string {
  const chunks: string[] = [];
  ranges.forEach((range, index) => {
    if (index > 0) chunks.push("⋮");
    const start = Math.max(1, range.startLine);
    const end = Math.min(lines.length, range.endLine);
    for (let line = start; line <= end; line += 1) chunks.push(lines[line - 1] ?? "");
  });
  return chunks.join("\n");
}

export function renderLineNumberedExcerpt(lines: string[], ranges: PromptLineRange[], options: RenderLineNumberedExcerptOptions = {}): { text: string; originalBytes: number; renderedBytes: number; truncated: boolean } {
  const width = String(Math.max(...ranges.map(range => range.endLine), 1)).length;
  const parts: string[] = [];
  ranges.forEach((range, index) => {
    if (index > 0) parts.push("⋮");
    const start = Math.max(1, range.startLine);
    const end = Math.min(lines.length, range.endLine);
    for (let line = start; line <= end; line += 1) {
      const body = lines[line - 1] ?? "";
      parts.push(options.lineNumbers === false ? body : `${String(line).padStart(width, " ")} | ${body}`);
    }
  });
  const text = parts.join("\n");
  const originalBytes = byteLength(text);
  if (options.maxBytes === undefined || originalBytes <= options.maxBytes) return { text, originalBytes, renderedBytes: originalBytes, truncated: false };
  const marker = options.truncationMarker ?? "\n[truncated]";
  const markerBytes = byteLength(marker);
  const truncated = byteTruncate(text, Math.max(0, options.maxBytes - markerBytes)).text + (markerBytes <= options.maxBytes ? marker : "");
  return { text: truncated, originalBytes, renderedBytes: byteLength(truncated), truncated: true };
}

export function sourceIdFromParts(kind: string, index: number, parts: unknown): string {
  return `${kind}-${index + 1}-${sha256Hex(JSON.stringify(parts)).slice(0, 12)}`;
}

export function normalizeAllowedPath(inputPath: string, root?: string): { ok: true; path: string; displayPath: string } | { ok: false; reason: string } {
  if (!inputPath || typeof inputPath !== "string") return { ok: false, reason: "path must be a non-empty string" };
  const normalizedRoot = root ? path.resolve(root) : undefined;
  const resolvedPath = normalizedRoot && !path.isAbsolute(inputPath) ? path.resolve(normalizedRoot, inputPath) : path.resolve(inputPath);
  if (normalizedRoot) {
    const relative = path.relative(normalizedRoot, resolvedPath);
    if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
      return { ok: true, path: resolvedPath, displayPath: relative === "" ? "." : relative };
    }
    return { ok: false, reason: `path is outside allowed root ${normalizedRoot}` };
  }
  return { ok: true, path: resolvedPath, displayPath: inputPath };
}

export function computeExcerptSha256(lines: string[], ranges: PromptLineRange[]): string {
  return sha256Hex(excerptLines(lines, ranges));
}
