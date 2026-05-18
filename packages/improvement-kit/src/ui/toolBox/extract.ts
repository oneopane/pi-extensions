import type { ToolBoxCollectFieldsOptions } from "./types";

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function firstContentText(result: unknown): string | undefined {
  const content = (result as { content?: unknown } | undefined)?.content;
  const item = Array.isArray(content)
    ? content.find((entry): entry is { type: string; text: string } => {
      const record = asRecord(entry);
      return record.type === "text" && typeof record.text === "string";
    })
    : undefined;
  return item?.text;
}

function shouldStop(value: unknown, depth: number, maxDepth: number, seen: WeakSet<object>): value is null | undefined {
  if (depth > maxDepth || !value || typeof value !== "object") return true;
  if (seen.has(value)) return true;
  seen.add(value);
  return false;
}

export function findScalar(value: unknown, keys: readonly string[], depth = 0, maxDepth = 7, seen = new WeakSet<object>()): string | undefined {
  if (shouldStop(value, depth, maxDepth, seen)) return undefined;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 10)) {
      const found = findScalar(item, keys, depth + 1, maxDepth, seen);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    const item = record[key];
    if (["string", "number", "boolean"].includes(typeof item)) return String(item);
  }
  for (const child of Object.values(record)) {
    const found = findScalar(child, keys, depth + 1, maxDepth, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function findArray(value: unknown, keys: readonly string[], depth = 0, maxDepth = 7, seen = new WeakSet<object>()): unknown[] | undefined {
  if (shouldStop(value, depth, maxDepth, seen)) return undefined;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 10)) {
      const found = findArray(item, keys, depth + 1, maxDepth, seen);
      if (found) return found;
    }
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as unknown[];
  for (const child of Object.values(record)) {
    const found = findArray(child, keys, depth + 1, maxDepth, seen);
    if (found) return found;
  }
  return undefined;
}

export function findObject(value: unknown, keys: readonly string[], depth = 0, maxDepth = 7, seen = new WeakSet<object>()): Record<string, unknown> | undefined {
  if (shouldStop(value, depth, maxDepth, seen) || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    const item = record[key];
    if (item && typeof item === "object" && !Array.isArray(item)) return item as Record<string, unknown>;
  }
  for (const child of Object.values(record)) {
    const found = findObject(child, keys, depth + 1, maxDepth, seen);
    if (found) return found;
  }
  return undefined;
}

export function collectFields(value: unknown, keys: readonly string[], options: ToolBoxCollectFieldsOptions = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const keySet = new Set(keys);
  const maxDepth = options.maxDepth ?? 6;
  const maxArrayItems = options.maxArrayItems ?? 10;
  const seen = new WeakSet<object>();

  function visit(item: unknown, depth: number): void {
    if (depth > maxDepth || !item || typeof item !== "object") return;
    if (seen.has(item)) return;
    seen.add(item);
    if (Array.isArray(item)) {
      for (const child of item.slice(0, maxArrayItems)) visit(child, depth + 1);
      return;
    }
    const record = item as Record<string, unknown>;
    for (const [key, field] of Object.entries(record)) {
      if (keySet.has(key) && out[key] === undefined && ["string", "number", "boolean"].includes(typeof field)) out[key] = String(field);
    }
    for (const child of Object.values(record)) visit(child, depth + 1);
  }

  visit(value, 0);
  return out;
}
