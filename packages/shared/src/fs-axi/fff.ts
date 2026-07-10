import { clipOneLinePreview, truncateText } from "../axi/index.js";
import type { FsContentMatch, FsSearchParams, FsSearchResult } from "./index.js";

/** A validated scope supplied by the Pi-facing lifecycle adapter. */
export interface FsFffValidatedScope {
  relativePath: string;
  kind?: "file" | "dir";
}

export interface FsFffQueryPlan {
  supported: boolean;
  query?: string;
  smartCase?: boolean;
  beforeContext?: number;
  afterContext?: number;
  fallbackReason?: string;
}

/** Structural representation of the portion of an FFF grep match used by fs-axi. */
export interface FsFffGrepMatch {
  relativePath: string;
  lineNumber: number;
  lineContent: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface FsFffPageInput {
  root: string;
  scope: string;
  query: string;
  matches: FsFffGrepMatch[];
  hasMore: boolean;
  nextCursor?: string;
  params: Pick<FsSearchParams, "full" | "maxChars">;
}

const GENERATED_DIRS = [
  ".git", ".jj", ".hg", ".svn", ".pi", "node_modules", "vendor", "dist", "build", "coverage", ".next", ".nuxt", "out", "target", ".turbo", ".cache", ".pytest_cache", ".mypy_cache", ".ruff_cache", "__pycache__", ".venv", "venv",
];

function unsupported(reason: string): FsFffQueryPlan {
  return { supported: false, fallbackReason: reason };
}

function hasParserUnsafeWhitespace(value: string): boolean {
  return /\s/.test(value);
}

function scopeConstraint(scope: FsFffValidatedScope): string | undefined {
  if (scope.relativePath === ".") return undefined;
  return scope.kind === "file" ? scope.relativePath : `${scope.relativePath.replace(/\/$/, "")}/`;
}

/**
 * Translates already-validated fs-axi parameters into FFF's inline grep query.
 * It deliberately returns a fallback plan where FFF cannot preserve semantics.
 */
export function planFffContentSearch(
  params: Pick<FsSearchParams, "query" | "regex" | "caseSensitive" | "fileGlob" | "markdownOnly" | "includeHidden" | "includeGenerated" | "before" | "after">,
  scope: FsFffValidatedScope,
): FsFffQueryPlan {
  const query = params.query?.trim();
  if (!query) return unsupported("missing-query");
  if (params.includeHidden === true) return unsupported("hidden-files");
  if (params.includeGenerated === true) return unsupported("generated-files");
  if (hasParserUnsafeWhitespace(scope.relativePath)) return unsupported("scope-with-whitespace");
  if (params.fileGlob && hasParserUnsafeWhitespace(params.fileGlob)) return unsupported("file-glob-with-whitespace");

  // FFF only offers smart-case. For case-insensitive searches containing upper
  // case, neither smartCase setting preserves the existing rg -i semantics.
  const wantsInsensitive = params.caseSensitive !== true;
  if (wantsInsensitive && query !== query.toLowerCase()) return unsupported("case-insensitive-uppercase-query");

  const constraints = [
    scopeConstraint(scope),
    params.markdownOnly ? "*.md" : undefined,
    params.fileGlob,
    ...(params.includeGenerated === false || params.includeGenerated === undefined ? GENERATED_DIRS.map((dir) => `!${dir}/`) : []),
  ].filter((value): value is string => Boolean(value));

  return {
    supported: true,
    query: [...constraints, query].join(" "),
    smartCase: wantsInsensitive,
    beforeContext: Math.max(0, Math.min(100, Math.floor(params.before ?? 0))),
    afterContext: Math.max(0, Math.min(100, Math.floor(params.after ?? 0))),
  };
}

/** Converts a structurally typed FFF page into the shared, bounded result shape. */
export function adaptFffContentPage(input: FsFffPageInput): FsSearchResult {
  const maxChars = Math.max(1, Math.min(100_000, Math.floor(input.params.maxChars ?? 180)));
  const items: FsContentMatch[] = input.matches.map((match) => {
    const before = match.contextBefore ?? [];
    const after = match.contextAfter ?? [];
    const startLine = Math.max(1, match.lineNumber - before.length);
    const endLine = match.lineNumber + after.length;
    const contextLines = [...before, match.lineContent, ...after];
    const context = contextLines.length > 1
      ? truncateText(contextLines.map((line, index) => `${startLine + index}: ${line}`).join("\n"), maxChars, input.params.full).text
      : undefined;
    return {
      path: match.relativePath,
      line: match.lineNumber,
      preview: clipOneLinePreview(match.lineContent, maxChars, input.params.full),
      ...(context ? { startLine, endLine, context } : {}),
    };
  });
  const files = new Set(items.map((item) => item.path));
  return {
    kind: "fs_search",
    mode: "content",
    query: input.query,
    root: input.root,
    scope: input.scope,
    total: items.length,
    files: files.size,
    dirs: 0,
    items,
    truncated: input.hasMore,
    engine: "fff",
    returned: items.length,
    totalRelation: "lower-bound",
    hasMore: input.hasMore,
    nextCursor: input.nextCursor,
  };
}
