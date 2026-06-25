import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import { formatLspHoverResult, formatLspSymbolsResult, runLspHover, runLspSymbols, type LspHoverParams, type LspServerId, type LspSymbolView, type LspSymbolsParams } from "@oneopane/shared/lsp-axi";
import { Type } from "typebox";

type ToolCtx = { cwd?: string } | undefined;
type LspSymbolsToolParams = Omit<LspSymbolsParams, "root">;
type LspHoverToolParams = Omit<LspHoverParams, "root">;

const Limit = Type.Optional(Type.Number());
const MaxChars = Type.Optional(Type.Number());
const Full = Type.Optional(Type.Boolean());
const SafePath = Type.String({ description: "Safe relative Python file path. Absolute paths, ~, and .. are rejected." });
const Server = Type.Optional(Type.Union([Type.Literal("basedpyright")]));
const View = Type.Optional(Type.Union([Type.Literal("outline"), Type.Literal("classes"), Type.Literal("functions"), Type.Literal("methods"), Type.Literal("docstrings"), Type.Literal("imports")]));

function rootFrom(ctx: ToolCtx): string { return ctx?.cwd ?? process.cwd(); }
function quote(value: string): string { return value.replaceAll('"', '\\"'); }

function symbolsNext(path: string, line?: number): string[] {
  return [
    line ? `fs_inspect({path:"${quote(path)}",mode:"range",startLine:${Math.max(1, line - 3)},lines:30})` : `fs_inspect({path:"${quote(path)}",mode:"head",lines:80})`,
    `lsp_symbols({path:"${quote(path)}",view:"functions"})`,
  ].slice(0, 2);
}

export default function registerLspAxi(pi: ExtensionAPI) {
  pi.registerTool({
    name: "lsp_symbols",
    label: "LSP AXI: Symbols",
    description: "Bounded read-only LSP document-symbol summaries. MVP supports BasedPyright for Python files.",
    promptSnippet: "Use lsp_symbols for semantic Python symbol outlines when BasedPyright information is useful.",
    promptGuidelines: [
      "Read-only LSP semantic inspection tool.",
      "Use safe relative paths only; no absolute paths, ~, or .. segments.",
      "MVP supports .py/.pyi files via basedpyright-langserver --stdio.",
      "Use views such as outline, classes, functions, methods, and docstrings to keep output focused.",
    ],
    parameters: Type.Object({
      path: SafePath,
      server: Server,
      view: View,
      query: Type.Optional(Type.String()),
      limit: Limit,
      maxChars: MaxChars,
      full: Full,
      timeoutMs: Type.Optional(Type.Number()),
    }),
    execute: async (_id: string, p: LspSymbolsToolParams, _signal, _onUpdate, ctx) => {
      const result = await runLspSymbols({ root: rootFrom(ctx), ...p });
      const next = symbolsNext(result.path, result.items[0]?.line);
      return okText(formatLspSymbolsResult(result, next), { ...result });
    },
  });

  pi.registerTool({
    name: "lsp_hover",
    label: "LSP AXI: Hover",
    description: "Bounded read-only LSP hover text for Python files via BasedPyright.",
    promptSnippet: "Use lsp_hover for concise BasedPyright hover/type documentation at a known Python position.",
    promptGuidelines: [
      "Read-only LSP semantic inspection tool.",
      "Use safe relative paths only; positions are 1-based line and 0-based character.",
      "Prefer lsp_symbols first when you need to discover candidate line positions.",
    ],
    parameters: Type.Object({
      path: SafePath,
      line: Type.Number(),
      character: Type.Number(),
      server: Server,
      maxChars: MaxChars,
      full: Full,
      timeoutMs: Type.Optional(Type.Number()),
    }),
    execute: async (_id: string, p: LspHoverToolParams, _signal, _onUpdate, ctx) => {
      const result = await runLspHover({ root: rootFrom(ctx), ...p });
      return okText(formatLspHoverResult(result, [`fs_inspect({path:"${quote(result.path)}",mode:"range",startLine:${Math.max(1, result.line - 3)},lines:20})`]), { ...result });
    },
  });
}

export const __testing = { symbolsNext };
export type { LspServerId, LspSymbolView };
