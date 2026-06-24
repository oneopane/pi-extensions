import { describe, expect, test } from "bun:test";
import { classifyWebShellCommand, formatWebSearchResult } from "../../shared/src/web-axi/index.js";

describe("web-axi extension helpers", () => {
  test("formats deterministic empty search state", () => {
    const text = formatWebSearchResult({ kind: "web_search", query: "pi", provider: "unconfigured", total: 0, items: [], truncated: false, warnings: ["No provider"] });
    expect(text).toContain("web_search:");
    expect(text).toContain("0 results");
    expect(text).toContain("warnings[1]");
  });

  test("blocks plain public curl but not localhost process checks", () => {
    expect(classifyWebShellCommand("curl https://example.com/").block).toBe(true);
    expect(classifyWebShellCommand("curl http://127.0.0.1:3000/health").block).toBe(false);
    expect(classifyWebShellCommand("curl -H 'Authorization: token' https://example.com/api").block).toBe(false);
  });
});
