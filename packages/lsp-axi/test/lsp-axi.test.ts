import { describe, expect, test } from "bun:test";
import { formatLspSymbolsResult, runLspSymbols } from "@oneopane/shared/lsp-axi";
import { __testing } from "../index";

describe("lsp-axi helpers", () => {
  test("formats definitive empty symbol results", () => {
    const text = formatLspSymbolsResult({ kind: "lsp_symbols", server: "basedpyright", path: "x.py", view: "functions", status: "ok", total: 0, items: [], truncated: false });
    expect(text).toContain("lsp_symbols:");
    expect(text).toContain("symbols[0]: 0 results");
  });

  test("suggests bounded next steps", () => {
    expect(__testing.symbolsNext("src/app.py", 12)[0]).toContain("fs_inspect");
  });

  test("rejects unsupported file types before launching a server", async () => {
    const result = await runLspSymbols({ root: process.cwd(), path: "package.json" });
    expect(result.status).toBe("unsupported_file");
  });
});
