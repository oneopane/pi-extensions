import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, statSync } from "node:fs";

export type MetricRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is MetricRecord { return typeof value === "object" && value !== null && !Array.isArray(value); }
export function wordCount(text: string): number { return (text.match(/\b\S+\b/g) ?? []).length; }
export function lineCount(text: string): number { return text ? text.split(/\r?\n/).length : 0; }
export function shortHash(text: string): string { return createHash("sha256").update(text).digest("hex").slice(0, 12); }
export function stringStats(text: string, previewChars = 240): Record<string, unknown> {
  return { chars: text.length, lines: lineCount(text), words: wordCount(text), sha256: shortHash(text), preview: text.slice(0, previewChars) };
}
export function compactValue(value: unknown): unknown {
  if (typeof value === "string") return value.length > 240 ? stringStats(value) : value;
  if (Array.isArray(value)) return { count: value.length };
  if (isRecord(value)) return { keys: Object.keys(value).slice(0, 20) };
  return value;
}

export function rotateJsonlIfNeeded(abs: string, maxBytes: number): void {
  if (!existsSync(abs)) return;
  if (statSync(abs).size < maxBytes) return;
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  renameSync(abs, abs.replace(/\.jsonl$/i, `-${stamp}.jsonl`));
}

export function readJsonlRecords(abs: string, maxRecords = 20_000): MetricRecord[] {
  if (!existsSync(abs)) return [];
  const lines = readFileSync(abs, "utf-8").split(/\r?\n/).filter(Boolean).slice(-maxRecords);
  const records: MetricRecord[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (isRecord(parsed)) records.push(parsed);
    } catch {}
  }
  return records;
}

export function countBy<T extends MetricRecord>(records: T[], keyFn: (record: T) => string | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    const key = keyFn(record);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function formatCounts(name: string, counts: Map<string, number>, limit: number): string[] {
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
  return [`${name}[${rows.length}]{name,count}:`, ...(rows.length ? rows.map(([key, count]) => `  ${key},${count}`) : ["  0 results"] )];
}

export function numericValues<T extends MetricRecord>(records: T[], key: string): number[] {
  return records.map((r) => Number(r[key])).filter((n) => Number.isFinite(n));
}
export function average(nums: number[]): number { return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 0; }
export function percentile(nums: number[], p: number): number {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}
export function recordString(record: MetricRecord, key: string): string | undefined { return typeof record[key] === "string" ? record[key] : undefined; }
export function recordNumber(record: MetricRecord, key: string): number | undefined { const n = Number(record[key]); return Number.isFinite(n) ? n : undefined; }
