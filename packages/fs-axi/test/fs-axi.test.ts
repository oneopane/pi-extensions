import { describe, expect, test } from "bun:test";
import { classifyFsBashCommand, formatFsSearchResult } from "@oneopane/shared/fs-axi";

describe("fs-axi extension helpers", () => {
  test("formats AXI search result text", () => {
    const text = formatFsSearchResult({ kind: "fs_search", mode: "content", query: "x", root: "/tmp", scope: ".", total: 0, files: 0, dirs: 0, items: [], truncated: false, engine: "fallback" });
    expect(text).toContain("fs_search:");
    expect(text).toContain("0 results");
  });

  test("recognizes shell commands that fs_axi replaces", () => {
    expect(classifyFsBashCommand("rg -n foo src")?.family).toBe("search");
    expect(classifyFsBashCommand("ls -la")?.tool).toBe("fs_inventory");
    expect(classifyFsBashCommand("tail -100 app.log")?.tool).toBe("fs_inspect");
  });
});
