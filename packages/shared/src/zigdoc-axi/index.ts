import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { assertSafeRelativePath, formatNextSteps, truncateText } from "../axi/index.js";

export type ZigdocStatus = "ok" | "not_found" | "tool_unavailable" | "error";

export interface ZigdocQueryParams { root: string; symbol: string; path?: string; maxChars?: number; full?: boolean; timeoutMs?: number }
export interface ZigdocImportsParams { root: string; path?: string; maxChars?: number; full?: boolean; timeoutMs?: number }
export interface ZigdocResult { kind: "zigdoc_query" | "zigdoc_imports"; status: ZigdocStatus; root: string; scope: string; symbol?: string; text: string; truncated: boolean; message?: string }

const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_TIMEOUT_MS = 10_000;

function scopedCwd(root: string, path?: string): { cwd: string; scope: string } {
  if (!path) return { cwd: root, scope: "." };
  assertSafeRelativePath(path);
  const cwd = resolve(root, path);
  const rel = relative(root, cwd);
  if (rel.startsWith("..")) throw new Error("path escapes root");
  return { cwd, scope: rel || "." };
}

function runZigdoc(root: string, scopePath: string | undefined, argv: string[], maxChars?: number, full?: boolean, timeoutMs?: number): ZigdocResult {
  const { cwd, scope } = scopedCwd(root, scopePath);
  if (!existsSync(cwd)) return { kind: argv.includes("--dump-imports") ? "zigdoc_imports" : "zigdoc_query", status: "not_found", root, scope, symbol: argv.find((a) => a !== "--dump-imports"), text: "", truncated: false, message: "Scope path not found." };
  const result = spawnSync("zigdoc", argv, { cwd, encoding: "utf8", timeout: timeoutMs ?? DEFAULT_TIMEOUT_MS, maxBuffer: 1024 * 1024 });
  const raw = [result.stdout, result.stderr].filter(Boolean).join(result.stdout && result.stderr ? "\n" : "");
  const clipped = truncateText(raw, maxChars ?? DEFAULT_MAX_CHARS, full);
  const kind = argv.includes("--dump-imports") ? "zigdoc_imports" : "zigdoc_query";
  if (result.error) {
    const unavailable = (result.error as NodeJS.ErrnoException).code === "ENOENT";
    return { kind, status: unavailable ? "tool_unavailable" : "error", root, scope, symbol: argv.find((a) => a !== "--dump-imports"), text: clipped.text, truncated: clipped.truncated, message: unavailable ? "zigdoc was not found on PATH." : result.error.message };
  }
  if (result.status && result.status !== 0) return { kind, status: "error", root, scope, symbol: argv.find((a) => a !== "--dump-imports"), text: clipped.text, truncated: clipped.truncated, message: `zigdoc exited with status ${result.status}.` };
  return { kind, status: "ok", root, scope, symbol: argv.find((a) => a !== "--dump-imports"), text: clipped.text, truncated: clipped.truncated };
}

export function runZigdocQuery(params: ZigdocQueryParams): ZigdocResult {
  if (!params.symbol || /\s/.test(params.symbol) || params.symbol.startsWith("-")) throw new Error("symbol must be a non-empty Zig symbol, not an option or shell string.");
  return runZigdoc(params.root, params.path, [params.symbol], params.maxChars, params.full, params.timeoutMs);
}

export function runZigdocImports(params: ZigdocImportsParams): ZigdocResult {
  return runZigdoc(params.root, params.path, ["--dump-imports"], params.maxChars, params.full, params.timeoutMs);
}

export function formatZigdocResult(result: ZigdocResult, next: string[] = []): string {
  const base = [`${result.kind}:`, `  status: ${result.status}`, `  scope: ${result.scope}`, ...(result.symbol ? [`  symbol: ${result.symbol}`] : []), `  truncated: ${result.truncated}`];
  if (result.message) base.push(`  message: ${result.message}`);
  base.push(result.text ? "text: |-" : "text: 0 results");
  if (result.text) base.push(...result.text.split("\n").map((line) => `  ${line}`));
  return base.join("\n") + formatNextSteps(next);
}
