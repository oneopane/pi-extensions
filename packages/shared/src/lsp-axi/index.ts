import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import { assertSafeRelativePath, formatNextSteps, quoteCell, truncateText } from "../axi/index.js";

export type LspServerId = "basedpyright";
export type LspSymbolView = "outline" | "classes" | "functions" | "methods" | "docstrings" | "imports";
export type LspSymbolKind = "file" | "module" | "namespace" | "package" | "class" | "method" | "property" | "field" | "constructor" | "enum" | "interface" | "function" | "variable" | "constant" | "string" | "number" | "boolean" | "array" | "object" | "key" | "null" | "enumMember" | "struct" | "event" | "operator" | "typeParameter" | "unknown";

export type LspResultStatus = "ok" | "server_unavailable" | "unsupported_file" | "not_found" | "timeout" | "error";
export interface LspSymbolsParams { root: string; path: string; server?: LspServerId; view?: LspSymbolView; query?: string; limit?: number; maxChars?: number; full?: boolean; timeoutMs?: number }
export interface LspHoverParams { root: string; path: string; line: number; character: number; server?: LspServerId; maxChars?: number; full?: boolean; timeoutMs?: number }
export interface LspSymbolItem { name: string; kind: LspSymbolKind; line: number; character: number; endLine?: number; endCharacter?: number; container?: string; detail?: string; preview?: string; children?: LspSymbolItem[] }
export interface LspSymbolsResult { kind: "lsp_symbols"; server: LspServerId; path: string; view: LspSymbolView; total: number; items: LspSymbolItem[]; truncated: boolean; status: LspResultStatus; message?: string }
export interface LspHoverResult { kind: "lsp_hover"; server: LspServerId; path: string; line: number; character: number; status: LspResultStatus; text?: string; truncated: boolean; message?: string }

const DEFAULT_LIMIT = 100;
const DEFAULT_TIMEOUT_MS = 8_000;
const SYMBOL_KIND: Record<number, LspSymbolKind> = { 1:"file",2:"module",3:"namespace",4:"package",5:"class",6:"method",7:"property",8:"field",9:"constructor",10:"enum",11:"interface",12:"function",13:"variable",14:"constant",15:"string",16:"number",17:"boolean",18:"array",19:"object",20:"key",21:"null",22:"enumMember",23:"struct",24:"event",25:"operator",26:"typeParameter" };

function limitOf(value: number | undefined): number { return Math.min(Math.max(Math.floor(value ?? DEFAULT_LIMIT), 0), 500); }
function languageId(path: string): string | undefined { return [".py", ".pyi"].includes(extname(path)) ? "python" : undefined; }
function normalizeKind(kind: unknown): LspSymbolKind { return typeof kind === "number" ? SYMBOL_KIND[kind] ?? "unknown" : "unknown"; }
function uriFromPath(path: string): string { return `file://${path.split("/").map(encodeURIComponent).join("/").replaceAll("%2F", "/")}`; }

function flatten(items: LspSymbolItem[], out: LspSymbolItem[] = []): LspSymbolItem[] { for (const item of items) { out.push(item); if (item.children) flatten(item.children, out); } return out; }
function viewItems(items: LspSymbolItem[], view: LspSymbolView): LspSymbolItem[] {
  const flat = flatten(items);
  if (view === "classes") return flat.filter((i) => i.kind === "class");
  if (view === "functions") return flat.filter((i) => i.kind === "function");
  if (view === "methods") return flat.filter((i) => i.kind === "method");
  if (view === "docstrings") return flat.filter((i) => i.preview && ["class", "function", "method"].includes(i.kind));
  if (view === "imports") return [];
  return flat;
}

function previewFor(lines: string[], item: LspSymbolItem, max = 160): string | undefined {
  const start = Math.max(0, item.line - 1);
  for (let i = start + 1; i < Math.min(lines.length, start + 8); i++) {
    const t = lines[i]?.trim() ?? "";
    if (t.startsWith('"""') || t.startsWith("'''")) return truncateText(t.replace(/^['\"]{3}/, "").replace(/['\"]{3}$/, ""), max).text;
  }
  return undefined;
}

function mapSymbol(raw: any, lines: string[], container?: string): LspSymbolItem {
  const range = raw.selectionRange ?? raw.range ?? {};
  const start = range.start ?? { line: 0, character: 0 };
  const end = (raw.range?.end ?? range.end) as { line?: number; character?: number } | undefined;
  const item: LspSymbolItem = { name: String(raw.name ?? "<anonymous>"), kind: normalizeKind(raw.kind), line: Number(start.line ?? 0) + 1, character: Number(start.character ?? 0), endLine: typeof end?.line === "number" ? end.line + 1 : undefined, endCharacter: end?.character, container, detail: raw.detail ? String(raw.detail) : undefined };
  item.preview = previewFor(lines, item);
  if (Array.isArray(raw.children)) item.children = raw.children.map((c: any) => mapSymbol(c, lines, item.name));
  return item;
}

async function withLspSession<T>(command: string, root: string, filePath: string, text: string, timeoutMs: number, action: (req: (method: string, params: any) => Promise<any>, send: (msg: any) => void, fileUri: string) => Promise<T>): Promise<T> {
  const child = spawn(command, ["--stdio"], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  let nextId = 1; let buffer = Buffer.alloc(0); const pending = new Map<number, (v: any) => void>();
  let settled = false;
  const failAll = (error: Error) => { for (const resolve of pending.values()) resolve({ error: { message: error.message } }); pending.clear(); };
  const timer = setTimeout(() => { settled = true; failAll(new Error("LSP request timed out.")); child.kill("SIGKILL"); }, timeoutMs);
  child.on("error", (error) => failAll(error));
  child.on("close", (code, signal) => { if (!settled) failAll(new Error(`LSP server exited before response (${signal ?? code ?? "unknown"}).`)); });
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf("\r\n\r\n"); if (headerEnd < 0) break;
      const header = buffer.subarray(0, headerEnd).toString();
      const len = Number(/Content-Length: (\d+)/i.exec(header)?.[1]); if (!len || buffer.length < headerEnd + 4 + len) break;
      const body = buffer.subarray(headerEnd + 4, headerEnd + 4 + len).toString(); buffer = buffer.subarray(headerEnd + 4 + len);
      const msg = JSON.parse(body); if (typeof msg.id === "number" && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); }
    }
  });
  function send(msg: any) { const body = JSON.stringify(msg); child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`); }
  async function req(method: string, params: any): Promise<any> { const id = nextId++; send({ jsonrpc: "2.0", id, method, params }); const msg = await new Promise<any>((resolve) => pending.set(id, resolve)); if (msg.error) throw new Error(msg.error.message ?? `${method} failed`); return msg; }
  try {
    const rootUri = uriFromPath(root); const fileUri = uriFromPath(filePath);
    await req("initialize", { processId: process.pid, rootUri, workspaceFolders: [{ uri: rootUri, name: "workspace" }], capabilities: { textDocument: { documentSymbol: { hierarchicalDocumentSymbolSupport: true }, hover: { contentFormat: ["markdown", "plaintext"] } } } });
    send({ jsonrpc: "2.0", method: "initialized", params: {} });
    send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: fileUri, languageId: "python", version: 1, text } } });
    const result = await action(req, send, fileUri);
    send({ jsonrpc: "2.0", method: "shutdown", id: nextId++ }); send({ jsonrpc: "2.0", method: "exit" });
    settled = true;
    return result;
  } finally { clearTimeout(timer); child.kill(); }
}

function preparePythonFile(root: string, path: string): { abs?: string; text?: string; status?: LspResultStatus; message?: string } {
  assertSafeRelativePath(path);
  const abs = resolve(root, path); const rel = relative(root, abs);
  if (rel.startsWith("..")) throw new Error("path escapes root");
  if (!existsSync(abs)) return { status: "not_found", message: "File not found." };
  if (!statSync(abs).isFile()) return { status: "unsupported_file", message: "Path is not a file." };
  if (languageId(abs) !== "python") return { status: "unsupported_file", message: "MVP supports .py and .pyi files via BasedPyright." };
  return { abs, text: readFileSync(abs, "utf8") };
}

function errorStatus(error: unknown): { status: LspResultStatus; message: string } {
  const msg = error instanceof Error ? error.message : String(error);
  const status = msg.includes("ENOENT") ? "server_unavailable" : msg.toLowerCase().includes("timed out") ? "timeout" : "error";
  return { status, message: status === "server_unavailable" ? "basedpyright-langserver was not found on PATH." : msg };
}

export async function runLspSymbols(params: LspSymbolsParams): Promise<LspSymbolsResult> {
  const server: LspServerId = params.server ?? "basedpyright"; const view = params.view ?? "outline"; const limit = limitOf(params.limit);
  const prepared = preparePythonFile(params.root, params.path);
  if (!prepared.abs || prepared.status) return { kind: "lsp_symbols", server, path: params.path, view, total: 0, items: [], truncated: false, status: prepared.status ?? "error", message: prepared.message };
  const command = process.env.PI_LSP_AXI_BASEDPYRIGHT_COMMAND ?? "basedpyright-langserver";
  try {
    const raw = await withLspSession(command, params.root, prepared.abs, prepared.text ?? "", params.timeoutMs ?? DEFAULT_TIMEOUT_MS, async (req, _send, fileUri) => {
      const symbols = await req("textDocument/documentSymbol", { textDocument: { uri: fileUri } });
      return Array.isArray(symbols.result) ? symbols.result : [];
    });
    const lines = (prepared.text ?? "").split(/\r?\n/); let items = viewItems(raw.map((s: any) => mapSymbol(s, lines)), view);
    if (params.query) { const q = params.query.toLowerCase(); items = items.filter((i) => i.name.toLowerCase().includes(q) || i.detail?.toLowerCase().includes(q)); }
    const total = items.length; const clipped = items.slice(0, limit);
    return { kind: "lsp_symbols", server, path: params.path, view, total, items: clipped, truncated: total > clipped.length, status: "ok" };
  } catch (error) {
    const { status, message } = errorStatus(error);
    return { kind: "lsp_symbols", server, path: params.path, view, total: 0, items: [], truncated: false, status, message };
  }
}

function hoverText(raw: any): string {
  const contents = raw?.contents;
  if (!contents) return "";
  if (typeof contents === "string") return contents;
  if (typeof contents.value === "string") return contents.value;
  if (Array.isArray(contents)) return contents.map((c) => typeof c === "string" ? c : c.value ?? "").filter(Boolean).join("\n\n");
  return "";
}

export async function runLspHover(params: LspHoverParams): Promise<LspHoverResult> {
  const server: LspServerId = params.server ?? "basedpyright";
  const prepared = preparePythonFile(params.root, params.path);
  if (!prepared.abs || prepared.status) return { kind: "lsp_hover", server, path: params.path, line: params.line, character: params.character, truncated: false, status: prepared.status ?? "error", message: prepared.message };
  const command = process.env.PI_LSP_AXI_BASEDPYRIGHT_COMMAND ?? "basedpyright-langserver";
  try {
    const raw = await withLspSession(command, params.root, prepared.abs, prepared.text ?? "", params.timeoutMs ?? DEFAULT_TIMEOUT_MS, async (req, _send, fileUri) => {
      const hover = await req("textDocument/hover", { textDocument: { uri: fileUri }, position: { line: Math.max(0, Math.floor(params.line) - 1), character: Math.max(0, Math.floor(params.character)) } });
      return hover.result;
    });
    const clipped = truncateText(hoverText(raw), params.maxChars ?? 4_000, params.full);
    return { kind: "lsp_hover", server, path: params.path, line: params.line, character: params.character, status: "ok", text: clipped.text, truncated: clipped.truncated };
  } catch (error) {
    const { status, message } = errorStatus(error);
    return { kind: "lsp_hover", server, path: params.path, line: params.line, character: params.character, truncated: false, status, message };
  }
}

export function formatLspSymbolsResult(result: LspSymbolsResult, next: string[] = []): string {
  const rows = result.items.map((i) => `${i.line},${i.kind},${quoteCell(i.container ?? "")},${quoteCell(i.name)},${quoteCell(i.detail ?? "")},${quoteCell(i.preview ?? "")}`);
  const base = [`lsp_symbols:`, `  server: ${result.server}`, `  path: ${result.path}`, `  view: ${result.view}`, `  status: ${result.status}`, `  total: ${result.total}`, `  truncated: ${result.truncated}`];
  if (result.message) base.push(`  message: ${result.message}`);
  base.push(rows.length ? `symbols[${rows.length}]{line,kind,container,name,detail,preview}:\n  ${rows.join("\n  ")}` : "symbols[0]: 0 results");
  return base.join("\n") + formatNextSteps(next);
}

export function formatLspHoverResult(result: LspHoverResult, next: string[] = []): string {
  const base = [`lsp_hover:`, `  server: ${result.server}`, `  path: ${result.path}`, `  position: ${result.line}:${result.character}`, `  status: ${result.status}`, `  truncated: ${result.truncated}`];
  if (result.message) base.push(`  message: ${result.message}`);
  if (result.text) base.push("text: |-", ...result.text.split("\n").map((line) => `  ${line}`));
  else base.push("text: 0 results");
  return base.join("\n") + formatNextSteps(next);
}
