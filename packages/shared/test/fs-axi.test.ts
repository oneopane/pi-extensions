import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  classifyFsBashCommand,
  formatFsInventoryResult,
  formatFsSearchResult,
  isSafeRelativePath,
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
