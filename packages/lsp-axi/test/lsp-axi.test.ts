import { describe, expect, test } from "bun:test";
import { formatLspHoverResult, formatLspSymbolsResult, runLspHover, runLspSymbols } from "@oneopane/shared/lsp-axi";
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

  test("formats definitive empty hover results", () => {
    const text = formatLspHoverResult({ kind: "lsp_hover", server: "basedpyright", path: "x.py", line: 1, character: 0, status: "ok", truncated: false });
    expect(text).toContain("lsp_hover:");
    expect(text).toContain("text: 0 results");
  });

  test("rejects unsupported file types before launching a server", async () => {
    const symbolResult = await runLspSymbols({ root: process.cwd(), path: "package.json" });
    const hoverResult = await runLspHover({ root: process.cwd(), path: "package.json", line: 1, character: 0 });
    expect(symbolResult.status).toBe("unsupported_file");
    expect(hoverResult.status).toBe("unsupported_file");
  });
});
