import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  adaptFffContentPage,
  classifyFsBashCommand,
  formatFsInspectResult,
  formatFsInventoryResult,
  formatFsMutateResult,
  formatFsSearchResult,
  runFsInspect,
  runFsInventory,
  planFffContentSearch,
  resolveFsSearchScope,
  runFsMutate,
  runFsSearch,
  type FsInspectParams,
  type FsInventoryParams,
  type FsMutateParams,
  type FsSearchParams,
} from "@oneopane/shared/fs-axi";
import { okText } from "@oneopane/shared/axi";
import { Type } from "typebox";
import { FffSearchError, FffSearchManager, type FffFinder, type FffFinderFactory, type FffResult } from "./fff-search.js";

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
  if (result.hasMore && result.nextCursor && p.query) {
    const optional = [
      p.path ? `path:"${quote(p.path)}"` : undefined,
      p.regex ? "regex:true" : undefined,
      p.caseSensitive !== undefined ? `caseSensitive:${p.caseSensitive}` : undefined,
      p.fileGlob ? `fileGlob:"${quote(p.fileGlob)}"` : undefined,
      p.markdownOnly ? "markdownOnly:true" : undefined,
      p.includeHidden !== undefined ? `includeHidden:${p.includeHidden}` : undefined,
      p.includeGenerated !== undefined ? `includeGenerated:${p.includeGenerated}` : undefined,
      p.before !== undefined ? `before:${p.before}` : undefined,
      p.after !== undefined ? `after:${p.after}` : undefined,
      `limit:${p.limit ?? 50}`,
    ].filter(Boolean).join(",");
    steps.push(`fs_search({query:"${quote(p.query)}",mode:"content",cursor:"${quote(result.nextCursor)}",${optional}})`);
  }
  if (first && "line" in first) steps.push(`fs_inspect({path:"${quote(first.path)}",mode:"range",startLine:${Math.max(1, first.line - 5)},lines:20})`);
  if (first && !("line" in first)) {
    if (first.type === "dir") steps.push(`fs_inventory({path:"${quote(first.path)}",mode:"list",depth:2})`);
    if (first.type === "file") steps.push(`fs_inspect({path:"${quote(first.path)}",mode:"head",lines:80})`);
  }
  if (p.mode !== "path" && p.query && !p.regex) steps.push(`fs_search({query:"${quote(p.query)}",mode:"content",regex:true,limit:${p.limit ?? 50}})`);
  return steps.slice(0, 3);
}

function fallbackContentSearch(root: string, p: FsSearchToolParams, fallbackReason: string) {
  if (p.cursor) throw new Error("FFF cursor continuation is unavailable; rerun fs_search without cursor to start a new search.");
  return { ...runFsSearch({ root, ...p, includeHidden: p.includeHidden ?? false }), fallbackReason };
}

function pageLimit(value: number | undefined): number {
  if (value === undefined) return 50;
  if (!Number.isFinite(value) || value < 1) throw new Error("limit must be a positive finite number for indexed content search.");
  return Math.min(Math.floor(value), 500);
}

function scopeKind(path: string): "file" | "dir" | undefined {
  try { return lstatSync(path).isFile() ? "file" : "dir"; } catch { return undefined; }
}

function queryFingerprint(root: string, query: string, p: FsSearchToolParams): string {
  return createHash("sha256").update(JSON.stringify({ root, query, regex: p.regex === true, caseSensitive: p.caseSensitive, path: p.path ?? ".", fileGlob: p.fileGlob, markdownOnly: p.markdownOnly === true, includeHidden: p.includeHidden === true, includeGenerated: p.includeGenerated === true, before: p.before ?? 0, after: p.after ?? 0 })).digest("hex");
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
  let manager: FffSearchManager | undefined;
  let managerPromise: Promise<FffSearchManager> | undefined;

  async function getManager(): Promise<FffSearchManager> {
    if (manager) return manager;
    if (!managerPromise) {
      managerPromise = import("@ff-labs/fff-node").then((sdk) => {
        const factory: FffFinderFactory = {
          create: (options) => sdk.FileFinder.create(options) as FffResult<FffFinder>,
        };
        manager = new FffSearchManager(factory);
        return manager;
      }).finally(() => { managerPromise = undefined; });
    }
    return managerPromise;
  }

  async function runIndexedContentSearch(root: string, p: FsSearchToolParams, signal?: AbortSignal) {
    const scoped = resolveFsSearchScope(root, p.path);
    const plan = planFffContentSearch(p, { relativePath: scoped.scopeRel, kind: scopeKind(scoped.scopeAbs) });
    if (!plan.supported || !plan.query) return fallbackContentSearch(root, p, plan.fallbackReason ?? "unsupported-fff-query");
    const fingerprint = queryFingerprint(scoped.root, plan.query, p);
    try {
      const page = await (await getManager()).search({
        root: scoped.root,
        fingerprint,
        query: plan.query,
        options: { mode: p.regex ? "regex" : "plain", smartCase: plan.smartCase!, beforeContext: plan.beforeContext!, afterContext: plan.afterContext!, pageSize: pageLimit(p.limit) },
        cursor: p.cursor,
      }, signal);
      return adaptFffContentPage({ root: scoped.root, scope: scoped.scopeRel, query: p.query?.trim() ?? "", matches: page.items, hasMore: page.hasMore, nextCursor: page.nextCursor, params: p });
    } catch (error) {
      if (p.cursor) throw error;
      const reason = error instanceof FffSearchError ? error.code : "native-unavailable";
      return fallbackContentSearch(root, p, reason);
    }
  }

  pi.on("session_start", (_event, ctx) => {
    void getManager().then((instance) => instance.warm(rootFrom(ctx))).catch(() => undefined);
  });
  pi.on("session_shutdown", () => { manager?.destroy(); manager = undefined; managerPromise = undefined; });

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
      includeHidden: Type.Optional(Type.Boolean({ description: "Defaults to false so indexed FFF content search can be primary. Pass true for exact hidden-file fallback search." })),
      includeGenerated: Type.Optional(Type.Boolean()),
      cursor: Type.Optional(Type.String({ description: "Opaque continuation token from a prior FFF-backed content-search page." })),
    }),
    execute: async (_id: string, p: FsSearchToolParams, signal, _onUpdate, ctx) => {
      const root = rootFrom(ctx);
      const result = (p.mode ?? "content") === "path"
        ? runFsSearch({ root, ...p })
        : await runIndexedContentSearch(root, p, signal);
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
