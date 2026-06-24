import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { average, compactValue, countBy, formatCounts, lineCount, numericValues, percentile, readJsonlRecords, recordNumber, recordString, shortHash, stringStats, wordCount } from "../src/metrics/index";

describe("shared metrics utilities", () => {
  test("summarizes strings deterministically", () => {
    expect(lineCount("a\nb")).toBe(2);
    expect(wordCount("hello world")).toBe(2);
    expect(shortHash("hello")).toHaveLength(12);
    expect(stringStats("hello world", 5)).toMatchObject({ chars: 11, lines: 1, words: 2, preview: "hello" });
    expect(compactValue([1, 2])).toEqual({ count: 2 });
  });

  test("computes counts and numeric stats", () => {
    const rows = [{ kind: "a", duration: 10 }, { kind: "b", duration: 20 }, { kind: "a", duration: 30 }];
    expect([...countBy(rows, (r) => r.kind).entries()]).toEqual([["a", 2], ["b", 1]]);
    expect(formatCounts("kinds", countBy(rows, (r) => r.kind), 10)).toEqual(["kinds[2]{name,count}:", "  a,2", "  b,1"]);
    expect(numericValues(rows, "duration")).toEqual([10, 20, 30]);
    expect(average([10, 20, 30])).toBe(20);
    expect(percentile([30, 10, 20], 0.95)).toBe(20);
    expect(recordString({ x: "y" }, "x")).toBe("y");
    expect(recordNumber({ x: "5" }, "x")).toBe(5);
  });

  test("reads bounded JSONL object records and skips invalid lines", () => {
    const dir = mkdtempSync(join(tmpdir(), "metrics-"));
    try {
      const file = join(dir, "usage.jsonl");
      writeFileSync(file, '{"a":1}\nnot-json\n[1]\n{"b":2}\n', "utf-8");
      expect(readJsonlRecords(file, 10)).toEqual([{ a: 1 }, { b: 2 }]);
      expect(readJsonlRecords(file, 1)).toEqual([{ b: 2 }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
