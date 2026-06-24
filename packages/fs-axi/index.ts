import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  classifyFsBashCommand,
  formatFsInspectResult,
  formatFsInventoryResult,
  formatFsMutateResult,
  formatFsSearchResult,
  runFsInspect,
  runFsInventory,
  runFsMutate,
  runFsSearch,
  type FsInspectParams,
  type FsInventoryParams,
  type FsMutateParams,
  type FsSearchParams,
} from "@oneopane/shared/fs-axi";
import { okText } from "@oneopane/shared/axi";
import { Type } from "typebox";

type ToolCtx = { cwd?: string } | undefined;
type FsSearchToolParams = Omit<FsSearchParams, "root">;
type FsInventoryToolParams = Omit<FsInventoryParams, "root">;
type FsInspectToolParams = Omit<FsInspectParams, "root">;
type FsMutateToolParams = Omit<FsMutateParams, "root">;

const Limit = Type.Optional(Type.Number());
const MaxChars = Type.Optional(Type.Number());
const SafePath = Type.Optional(Type.String({ description: "Safe relative scope path. Absolute paths, ~, and .. are rejected." }));
const Full = Type.Optional(Type.Boolean());

function rootFrom(ctx: ToolCtx): string {
  return ctx?.cwd ?? process.cwd();
}

function quote(value: string): string {
  return value.replaceAll('"', '\\"');
}

function searchNext(result: ReturnType<typeof runFsSearch>, p: FsSearchToolParams): string[] {
  const first = result.items[0];
  const steps: string[] = [];
  if (first && "line" in first) steps.push(`fs_inspect({path:"${quote(first.path)}",mode:"range",startLine:${Math.max(1, first.line - 5)},lines:20})`);
  if (first && !("line" in first)) {
    if (first.type === "dir") steps.push(`fs_inventory({path:"${quote(first.path)}",mode:"list",depth:2})`);
    if (first.type === "file") steps.push(`fs_inspect({path:"${quote(first.path)}",mode:"head",lines:80})`);
  }
  if (p.mode !== "path" && p.query && !p.regex) steps.push(`fs_search({query:"${quote(p.query)}",mode:"content",regex:true,limit:${p.limit ?? 50}})`);
  return steps.slice(0, 3);
}

function inventoryNext(result: ReturnType<typeof runFsInventory>): string[] {
  const firstFile = result.items.find((item) => item.type === "file");
  const firstDir = result.items.find((item) => item.type === "dir");
  return [
    ...(firstDir ? [`fs_inventory({path:"${quote(firstDir.path)}",mode:"list",depth:2})`] : []),
    ...(firstFile ? [`fs_inspect({path:"${quote(firstFile.path)}",mode:"head",lines:80})`] : []),
    `fs_search({query:"<text>",path:"${quote(result.scope === "." ? "" : result.scope)}",mode:"content"})`,
  ].filter((step) => !step.includes('path:""')).slice(0, 3);
}

export default function registerFsAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input?.command === "string" ? event.input.command : "";
    const classification = classifyFsBashCommand(command);
    if (!classification) return undefined;
    const reason = `${classification.reason} Use ${classification.tool} instead so output stays path-safe, bounded, and structured.`;
    ctx?.ui?.notify?.(`Blocked raw filesystem bash; use ${classification.tool}.`, "warning");
    return { block: true, reason };
  });

  pi.registerTool({
    name: "fs_search",
    label: "Filesystem AXI: Search",
    description: "Safe bounded filesystem search: rg-like content search plus fd/find-like path/name/glob search with concise AXI summaries.",
    promptSnippet: "Use fs_search instead of raw rg/grep/find/fd when you need bounded repository content or path search.",
    promptGuidelines: [
      "Read-only filesystem search tool.",
      "Use safe relative paths only; no absolute paths, ~, or .. segments.",
      "Prefer domain tools such as obsidian_query or logseq_search inside protected knowledge-base roots.",
      "Use mode=content for text matches and mode=path for file/name/glob discovery.",
    ],
    parameters: Type.Object({
      query: Type.Optional(Type.String()),
      mode: Type.Optional(Type.Union([Type.Literal("content"), Type.Literal("path")])),
      path: SafePath,
      regex: Type.Optional(Type.Boolean()),
      caseSensitive: Type.Optional(Type.Boolean()),
      fileGlob: Type.Optional(Type.String()),
      before: Type.Optional(Type.Number()),
      after: Type.Optional(Type.Number()),
      limit: Limit,
      maxChars: MaxChars,
      full: Full,
      depth: Type.Optional(Type.Number()),
      includeHidden: Type.Optional(Type.Boolean()),
      includeGenerated: Type.Optional(Type.Boolean()),
    }),
    execute: async (_id: string, p: FsSearchToolParams, _signal, _onUpdate, ctx) => {
      const result = runFsSearch({ root: rootFrom(ctx), ...p });
      return okText(formatFsSearchResult(result, searchNext(result, p)), { ...result });
    },
  });

  pi.registerTool({
    name: "fs_inventory",
    label: "Filesystem AXI: Inventory",
    description: "Safe bounded filesystem inventory: list/tree/counts with depth/limit and generated directories ignored by default.",
    promptSnippet: "Use fs_inventory instead of raw ls/tree/find/stat/du/wc for compact repository file inventory.",
    promptGuidelines: [
      "Read-only filesystem inventory tool.",
      "Generated directories such as node_modules, .git, .jj, .pi, dist, build, coverage, and target are ignored by default.",
      "Use mode=list for rows, mode=tree for layout, and mode=counts for extension/count summaries.",
    ],
    parameters: Type.Object({
      path: SafePath,
      mode: Type.Optional(Type.Union([Type.Literal("list"), Type.Literal("tree"), Type.Literal("counts")])),
      depth: Type.Optional(Type.Number()),
      limit: Limit,
      fileGlob: Type.Optional(Type.String()),
      includeHidden: Type.Optional(Type.Boolean()),
      includeGenerated: Type.Optional(Type.Boolean()),
      full: Full,
    }),
    execute: async (_id: string, p: FsInventoryToolParams, _signal, _onUpdate, ctx) => {
      const result = runFsInventory({ root: rootFrom(ctx), ...p });
      return okText(formatFsInventoryResult(result, inventoryNext(result)), { ...result });
    },
  });

  pi.registerTool({
    name: "fs_inspect",
    label: "Filesystem AXI: Inspect",
    description: "Safe bounded file inspection: metadata plus head/tail/range snippets with line numbers.",
    promptSnippet: "Use fs_inspect instead of raw stat/wc/head/tail/cat/nl for bounded file metadata and snippets.",
    promptGuidelines: [
      "Read-only filesystem inspection tool.",
      "Use mode=metadata for size/type/line counts, mode=head or mode=tail for snippets, and mode=range for line ranges.",
      "Use safe relative paths only; use domain tools inside protected vaults/graphs.",
    ],
    parameters: Type.Object({
      path: Type.String(),
      mode: Type.Optional(Type.Union([Type.Literal("metadata"), Type.Literal("head"), Type.Literal("tail"), Type.Literal("range")])),
      startLine: Type.Optional(Type.Number()),
      endLine: Type.Optional(Type.Number()),
      lines: Type.Optional(Type.Number()),
      maxChars: MaxChars,
      full: Full,
    }),
    execute: async (_id: string, p: FsInspectToolParams, _signal, _onUpdate, ctx) => {
      const result = runFsInspect({ root: rootFrom(ctx), ...p });
      const next = result.exists && result.type === "dir" ? [`fs_inventory({path:"${quote(result.path)}",mode:"list",depth:2})`] : [`fs_search({query:"<text>",path:"${quote(result.path)}"})`];
      return okText(formatFsInspectResult(result, next), { ...result });
    },
  });

  pi.registerTool({
    name: "fs_mutate",
    label: "Filesystem AXI: Mutate (dry-run)",
    description: "Conservative filesystem mutation preview. MVP is dry-run-only and path-safe; no files are changed.",
    promptSnippet: "Use fs_mutate only for explicit filesystem-operation previews; MVP requires dryRun:true and does not apply changes.",
    promptGuidelines: [
      "Mutation preview tool; dryRun:true is required in the MVP.",
      "Use write/edit for explicit content edits and domain write tools for protected roots.",
      "Use safe relative paths only; no absolute paths, ~, or .. segments.",
    ],
    parameters: Type.Object({
      action: Type.Union([Type.Literal("mkdir"), Type.Literal("remove"), Type.Literal("move"), Type.Literal("copy"), Type.Literal("touch")]),
      path: Type.String(),
      to: Type.Optional(Type.String()),
      recursive: Type.Optional(Type.Boolean()),
      dryRun: Type.Optional(Type.Boolean()),
      confirm: Type.Optional(Type.Boolean()),
    }),
    execute: async (_id: string, p: FsMutateToolParams, _signal, _onUpdate, ctx) => {
      const result = runFsMutate({ root: rootFrom(ctx), ...p });
      return okText(formatFsMutateResult(result, [`fs_inventory({path:"${quote(result.path.split("/").slice(0, -1).join("/") || ".")}",mode:"list"})`]), { ...result });
    },
  });
}
