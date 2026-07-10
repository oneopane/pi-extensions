import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  adaptFffContentPage,
  classifyFsBashCommand,
  formatFsInventoryResult,
  formatFsSearchResult,
  isSafeRelativePath,
  planFffContentSearch,
  resolveScopedRoot,
  runFsInspect,
  runFsInventory,
  runFsMutate,
  runFsSearch,
} from "../src/fs-axi/index";

describe("fs-axi shared core", () => {
  test("guards scoped paths", () => {
    expect(isSafeRelativePath("Docs/Runtime.md")).toBe(true);
    expect(isSafeRelativePath("../Runtime.md")).toBe(false);
    expect(isSafeRelativePath("/tmp/Runtime.md")).toBe(false);
    expect(() => resolveScopedRoot("/tmp", "../x")).toThrow(/safe and relative/);
  });

  test("returns bounded content search matches", () => {
    const root = mkdtempSync(join(tmpdir(), "fs-axi-search-"));
    try {
      mkdirSync(join(root, "Docs"), { recursive: true });
      writeFileSync(join(root, "Docs", "Runtime.md"), "# Runtime\n\nRuntime kernel.\nAnother runtime line.\n", "utf-8");
      writeFileSync(join(root, "Docs", "Other.txt"), "runtime outside markdown\n", "utf-8");

      const result = runFsSearch({ root, query: "runtime", path: "Docs", limit: 2, markdownOnly: true });

      expect(result.total).toBe(3);
      expect(result.files).toBe(1);
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({ path: "Docs/Runtime.md", line: 1 });
      expect(result.truncated).toBe(true);
      expect(formatFsSearchResult(result)).toContain("items[2]{path,line,preview}");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("plans only FFF-compatible content queries", () => {
    expect(planFffContentSearch({ query: "needle", markdownOnly: true }, { relativePath: "src", kind: "dir" })).toMatchObject({
      supported: true,
      query: expect.stringContaining("src/ *.md"),
      smartCase: true,
    });
    expect(planFffContentSearch({ query: "NEEDLE" }, { relativePath: "." })).toEqual({ supported: false, fallbackReason: "case-insensitive-uppercase-query" });
    expect(planFffContentSearch({ query: "needle", includeHidden: true }, { relativePath: "." })).toEqual({ supported: false, fallbackReason: "hidden-files" });
    expect(planFffContentSearch({ query: "needle" }, { relativePath: "src/space dir", kind: "dir" })).toEqual({ supported: false, fallbackReason: "scope-with-whitespace" });
  });

  test("adapts a bounded FFF page without claiming an exact total", () => {
    const result = adaptFffContentPage({
      root: "/tmp/root",
      scope: "src",
      query: "needle",
      hasMore: true,
      nextCursor: "opaque-token",
      params: { maxChars: 200 },
      matches: [{ relativePath: "src/main.ts", lineNumber: 8, lineContent: "needle()", contextBefore: ["before"], contextAfter: ["after"] }],
    });
    expect(result).toMatchObject({ engine: "fff", total: 1, totalRelation: "lower-bound", returned: 1, hasMore: true, nextCursor: "opaque-token", truncated: true });
    expect(result.items[0]).toMatchObject({ path: "src/main.ts", line: 8, startLine: 7, endLine: 9, context: "7: before\n8: needle()\n9: after" });
    expect(formatFsSearchResult(result)).toContain("total: >=1");
  });

  test("searches paths and inventories while ignoring generated dirs", () => {
    const root = mkdtempSync(join(tmpdir(), "fs-axi-inventory-"));
    try {
      mkdirSync(join(root, "src"), { recursive: true });
      mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
      writeFileSync(join(root, "src", "main.test.ts"), "test\n", "utf-8");
      writeFileSync(join(root, "node_modules", "pkg", "ignored.test.ts"), "ignored\n", "utf-8");

      const paths = runFsSearch({ root, mode: "path", query: "*.test.ts", path: ".", depth: 4 });
      expect(paths.total).toBe(1);
      expect(paths.items[0]).toMatchObject({ path: "src/main.test.ts", type: "file" });

      const inventory = runFsInventory({ root, mode: "counts", depth: 4 });
      expect(inventory.files).toBe(1);
      expect(inventory.ignoredGenerated).toBe(true);
      expect(formatFsInventoryResult(inventory)).toContain("extensions[");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("inspects snippets and plans dry-run mutations", () => {
    const root = mkdtempSync(join(tmpdir(), "fs-axi-inspect-"));
    try {
      writeFileSync(join(root, "sample.txt"), "one\ntwo\nthree\nfour\n", "utf-8");
      const inspect = runFsInspect({ root, path: "sample.txt", mode: "range", startLine: 2, lines: 2 });
      expect(inspect.text).toContain("2: two");
      expect(inspect.text).toContain("3: three");

      const dryRun = runFsMutate({ root, action: "remove", path: "sample.txt", dryRun: true });
      expect(dryRun.wouldChange).toBe(true);
      expect(() => runFsMutate({ root, action: "remove", path: "sample.txt" })).toThrow(/dry-run-only/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("classifies raw filesystem bash commands", () => {
    expect(classifyFsBashCommand("rg -n Runtime packages")?.tool).toBe("fs_search");
    expect(classifyFsBashCommand("find packages -maxdepth 2 -type f")?.tool).toBe("fs_inventory");
    expect(classifyFsBashCommand("head -40 package.json")?.tool).toBe("fs_inspect");
    expect(classifyFsBashCommand("bun run typecheck")).toBeUndefined();
  });
});
