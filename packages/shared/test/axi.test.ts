import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { clipOneLinePreview, formatAxiRows, formatNextSteps, isSafeRelativePath, resolveScopedRoot, truncateText } from "../src/axi/index";

describe("shared AXI utilities", () => {
  test("validates safe relative paths", () => {
    expect(isSafeRelativePath("Docs/Guide.md")).toBe(true);
    expect(isSafeRelativePath("../Guide.md")).toBe(false);
    expect(isSafeRelativePath("/tmp/Guide.md")).toBe(false);
    expect(isSafeRelativePath("~/Guide.md")).toBe(false);
    expect(isSafeRelativePath("C:\\Guide.md")).toBe(false);
    expect(isSafeRelativePath("\\\\server\\share")).toBe(false);
    expect(isSafeRelativePath("Guide\0.md")).toBe(false);
  });

  test("resolves scoped roots without escaping", () => {
    const root = mkdtempSync(join(tmpdir(), "axi-"));
    try {
      expect(resolveScopedRoot(root, "Docs").scopeRel).toBe("Docs");
      expect(() => resolveScopedRoot(root, "../outside")).toThrow(/safe and relative/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("formats previews, rows, next steps, and truncation", () => {
    expect(clipOneLinePreview("  hello   world  ", 50)).toBe("hello world");
    expect(clipOneLinePreview("abcdef", 3)).toBe("abc…");
    expect(formatNextSteps(["tool({})"])).toBe("\nnext[1]:\n  tool({})");
    expect(formatAxiRows("items", ["path"], ["A.md"])).toBe("items[1]{path}:\n  A.md");
    expect(truncateText("abcdef", 3).truncated).toBe(true);
  });
});
