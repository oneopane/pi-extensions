import { createHash } from "node:crypto";
import { TextDecoder } from "node:util";

const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export function byteTruncate(value: string, maxBytes: number): { text: string; truncated: boolean; originalBytes: number; renderedBytes: number } {
  const originalBytes = byteLength(value);
  if (originalBytes <= maxBytes) return { text: value, truncated: false, originalBytes, renderedBytes: originalBytes };
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) return { text: "", truncated: true, originalBytes, renderedBytes: 0 };

  const source = Buffer.from(value);
  let end = Math.min(source.length, Math.floor(maxBytes));
  while (end > 0) {
    const text = decodeUtf8Prefix(source, end);
    if (text !== undefined) return { text, truncated: true, originalBytes, renderedBytes: byteLength(text) };
    end -= 1;
  }
  return { text: "", truncated: true, originalBytes, renderedBytes: 0 };
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

function decodeUtf8Prefix(source: Buffer, end: number): string | undefined {
  try {
    return utf8FatalDecoder.decode(source.subarray(0, end) as unknown as Uint8Array);
  } catch {
    return undefined;
  }
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, sortJson(item)]),
  );
}

export function stableHash(value: unknown): string {
  return sha256Hex(stableStringify(value));
}
