import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

export const SCHEMA_VERSION = "0.1.0";
export const DEFAULT_STORE_DIR = join(homedir(), ".pi", "agent", "pam");
export const REDACTED = "[REDACTED]";
const SENSITIVE_KEY_PATTERNS = [/prompt/i, /^stdout$/i, /^stderr$/i, /^output$/i, /^error$/i, /^command$/i, /token/i, /password/i, /secret/i, /api[-_]?key/i, /access[-_]?key/i, /private[-_]?key/i];

export function now(): string { return new Date().toISOString(); }
export function id(prefix: string): string { return `${prefix}-${randomUUID()}`; }
export function sha256Text(value: string): string { return createHash("sha256").update(value).digest("hex"); }
export async function sha256File(path: string): Promise<string> { return createHash("sha256").update(await readFile(path) as any).digest("hex"); }
export function inferMimeType(path: string): string {
  const ext = path.toLowerCase().split(".").pop();
  const map: Record<string, string> = { json: "application/json", jsonl: "application/x-ndjson", md: "text/markdown", txt: "text/plain", ts: "text/typescript", js: "text/javascript", swift: "text/x-swift", sql: "application/sql", yml: "application/yaml", yaml: "application/yaml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf" };
  return map[ext ?? ""] ?? "application/octet-stream";
}

function isSensitiveKey(key: string): boolean { return SENSITIVE_KEY_PATTERNS.some(pattern => pattern.test(key)); }

function firstJsonValueEnd(text: string): number | undefined {
  let start = 0;
  while (/\s/.test(text[start] ?? "")) start++;
  const first = text[start];
  if (first !== "{" && first !== "[") return undefined;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) { if (escaped) escaped = false; else if (char === "\\") escaped = true; else if (char === "\"") inString = false; continue; }
    if (char === "\"") { inString = true; continue; }
    if (char === "{") stack.push("}");
    else if (char === "[") stack.push("]");
    else if (char === stack[stack.length - 1]) { stack.pop(); if (stack.length === 0) return index + 1; }
  }
  return undefined;
}

export function parseStoredState(text: string): { raw: any; repaired: boolean } {
  try { return { raw: JSON.parse(text), repaired: false }; }
  catch (error) {
    const end = firstJsonValueEnd(text);
    if (end !== undefined && text.slice(end).trim().length > 0) return { raw: JSON.parse(text.slice(0, end)), repaired: true };
    throw error;
  }
}

export function redactJson(value: unknown, redactedFields: string[] = [], path = "$"): unknown {
  if (Array.isArray(value)) return value.map((item, index) => redactJson(item, redactedFields, `${path}[${index}]`));
  if (!value || typeof value !== "object") return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) { const childPath = `${path}.${key}`; if (isSensitiveKey(key)) { result[key] = REDACTED; redactedFields.push(childPath); } else result[key] = redactJson(child, redactedFields, childPath); }
  return result;
}
