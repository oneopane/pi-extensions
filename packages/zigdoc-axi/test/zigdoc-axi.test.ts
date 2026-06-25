import { describe, expect, test } from "bun:test";
import { formatZigdocResult, runZigdocQuery } from "@oneopane/shared/zigdoc-axi";

describe("zigdoc-axi", () => {
  test("formats definitive empty output", () => {
    const text = formatZigdocResult({ kind: "zigdoc_query", status: "ok", root: "/tmp", scope: ".", symbol: "std.ArrayList", text: "", truncated: false });
    expect(text).toContain("zigdoc_query:");
    expect(text).toContain("text: 0 results");
  });

  test("rejects shell-like symbols", () => {
    expect(() => runZigdocQuery({ root: process.cwd(), symbol: "std.ArrayList; rm -rf /" })).toThrow("symbol must");
    expect(() => runZigdocQuery({ root: process.cwd(), symbol: "--help" })).toThrow("symbol must");
  });

  test("reports missing scope before invoking zigdoc", () => {
    const result = runZigdocQuery({ root: process.cwd(), path: "definitely-missing-zig-project", symbol: "std.ArrayList" });
    expect(result.status).toBe("not_found");
  });
});
