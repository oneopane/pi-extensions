import { createHash } from "node:crypto";

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export function byteTruncate(value: string, maxBytes: number): { text: string; truncated: boolean; originalBytes: number; renderedBytes: number } {
  const originalBytes = byteLength(value);
  if (originalBytes <= maxBytes) return { text: value, truncated: false, originalBytes, renderedBytes: originalBytes };
  const source = Buffer.from(value);
  let end = Math.max(0, maxBytes);
  let text = source.subarray(0, end).toString("utf8");
  while (byteLength(text) > maxBytes && end > 0) {
    end -= 1;
    text = source.subarray(0, end).toString("utf8");
  }
  return { text, truncated: true, originalBytes, renderedBytes: byteLength(text) };
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortJson(value));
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
