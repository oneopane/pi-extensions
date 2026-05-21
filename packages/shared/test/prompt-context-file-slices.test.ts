import { describe, expect, test } from "bun:test";
import { expandLineRanges, mergeLineRanges, renderLineNumberedExcerpt, splitTextLines, validateLineRanges } from "../src/prompt/context";

describe("prompt context file slices", () => {
  test("validates one-based inclusive ranges", () => {
    expect(validateLineRanges([{ startLine: 1, endLine: 1 }]).ok).toBe(true);
    const invalid = validateLineRanges([{ startLine: 0, endLine: 1 }, { startLine: 4, endLine: 3 }]);
    expect(invalid.ok).toBe(false);
    expect(invalid.issues.map(issue => issue.path)).toContain("$.ranges[0].startLine");
    expect(invalid.issues.map(issue => issue.path)).toContain("$.ranges[1]");
  });

  test("expands context lines at file boundaries", () => {
    expect(expandLineRanges([{ startLine: 2, endLine: 3 }], { contextLines: 2, totalLines: 4 })).toEqual([{ startLine: 1, endLine: 4 }]);
  });

  test("merges overlaps adjacency and configured gaps", () => {
    expect(mergeLineRanges([{ startLine: 3, endLine: 5 }, { startLine: 1, endLine: 2 }])).toEqual([{ startLine: 1, endLine: 5 }]);
    expect(mergeLineRanges([{ startLine: 1, endLine: 2 }, { startLine: 5, endLine: 6 }], { mergeGapLines: 2 })).toEqual([{ startLine: 1, endLine: 6 }]);
  });

  test("renders line-numbered excerpts and truncates on UTF-8 byte boundaries", () => {
    const lines = splitTextLines("alpha\nbravo\nemoji 😀 line\ndelta");
    const rendered = renderLineNumberedExcerpt(lines, [{ startLine: 2, endLine: 3 }], { maxBytes: 26 });
    expect(rendered.text).toContain("2 | bravo");
    expect(rendered.text).toContain("[truncated]");
    expect(rendered.renderedBytes).toBeLessThanOrEqual(26);
  });
});
