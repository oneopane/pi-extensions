import { describe, expect, test } from "bun:test";
import { compactArgValue, compactValue, entriesByPriority, expandedArgLines, formatDuration, previewLines, safeJson, tableCell, valueSize } from "../src/ui/toolBox/formatting";

describe("toolBox formatting", () => {
  test("truncates long scalar values", () => {
    expect(compactValue("abcdef", 4)).toBe("abc…");
    expect(tableCell("abcdefghijklmnopqrstuvwxyz", 8)).toBe("abcdefg…");
  });

  test("safeJson falls back for circular-ish structures", () => {
    const value: Record<string, unknown> = { name: "loop" };
    value.self = value;
    expect(safeJson(value)).toBe("[object Object]");
  });

  test("previewLines caps lines and characters", () => {
    const lines = previewLines(Array.from({ length: 10 }, (_, index) => `line ${index}`).join("\n"), 3, 1000);
    expect(lines).toContain("  line 0");
    expect(lines).toContain("  … 7 more line(s) omitted");

    const chars = previewLines("x".repeat(20), 10, 5);
    expect(chars.at(-1)).toBe("  … 15 more char(s) omitted");
  });

  test("valueSize and compactArgValue include byte/KB labels", () => {
    expect(valueSize("x".repeat(600))).toBe("600B");
    expect(valueSize("x".repeat(2048))).toBe("2.0KB");
    expect(compactArgValue("x".repeat(600), 12)).toMatch(/^600B x+…$/);
  });

  test("priority ordering is deterministic", () => {
    expect(entriesByPriority({ z: 1, a: 2, runId: 3 }, ["runId", "a"]).map(([key]) => key)).toEqual(["runId", "a", "z"]);
  });

  test("expandedArgLines bounds object previews", () => {
    const lines = expandedArgLines("payload", { a: 1, b: { c: 2 }, d: [1, 2, 3] }, 2);
    expect(lines[0]).toBe("  payload: ");
    expect(lines.at(-1)).toContain("more line(s)");
  });

  test("formatDuration uses compact units", () => {
    expect(formatDuration(42)).toBe("42ms");
    expect(formatDuration(18400)).toBe("18s");
    expect(formatDuration(65000)).toBe("1m 5s");
  });
});
