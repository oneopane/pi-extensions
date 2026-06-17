import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

interface VaultInfo { id: string; path: string }
interface RunResult { stdout: string; stderr: string; code: number }
interface Heading { level: number; title: string; line: number; endLine: number; slug: string }
interface MatchItem { path: string; line: number; preview: string }
type ReadParams = { path: string; mode?: "full" | "outline" | "sections" | "section" | "context"; heading?: string; includeSubsections?: boolean; beforeLines?: number; afterLines?: number; maxChars?: number; full?: boolean };
type QueryParams = { kind: "home" | "files" | "folders" | "search" | "markers" | "tasks" | "links" | "backlinks" | "unresolved" | "orphans" | "deadends" | "wordcount"; path?: string; folder?: string; query?: string; marker?: string; namespace?: string; limit?: number; full?: boolean };
type ReportParams = { kind: "page_context" | "impact" | "namespace_summary" | "marker_dashboard" | "status_report" | "divergence_report" | "reading_path" | "route_suggestion"; path?: string; topic?: string; namespace?: string; content?: string; limit?: number; full?: boolean };

const RUN_TIMEOUT_MS = 30_000;
const DEFAULT_LIMIT = 25;
const DEFAULT_SEARCH_LIMIT = 50;
const DEFAULT_MAX_CHARS = 12_000;
const MARKERS = ["QUESTION", "TODO", "DIVERGENCE", "RESOLVED", "STALE", "DEFERRED", "DEFFERED"];

function obsidianConfigPath(): string {
	const home = homedir();
	if (process.platform === "darwin") return join(home, "Library/Application Support/obsidian/obsidian.json");
	if (process.platform === "win32") return join(process.env.APPDATA ?? join(home, "AppData/Roaming"), "obsidian/obsidian.json");
	return join(home, ".config/obsidian/obsidian.json");
}

function findActiveVault(): VaultInfo | undefined {
	const override = process.env.PI_OBSIDIAN_VAULT_ID;
	if (override) {
		const overridePath = process.env.PI_OBSIDIAN_VAULT_PATH;
		if (overridePath) return { id: override, path: overridePath };
	}
	const cfg = obsidianConfigPath();
	if (!existsSync(cfg)) return undefined;
	try {
		const data = JSON.parse(readFileSync(cfg, "utf-8"));
		const vaults: Record<string, { path: string; ts?: number; open?: boolean }> = data.vaults ?? {};
		for (const [id, v] of Object.entries(vaults)) if (v.open) return { id, path: v.path };
		const entries = Object.entries(vaults).sort((a, b) => (b[1].ts ?? 0) - (a[1].ts ?? 0));
		if (entries.length > 0) return { id: entries[0][0], path: entries[0][1].path };
	} catch {}
	return undefined;
}

function obsidianBin(): string {
	if (process.env.PI_OBSIDIAN_BIN) return process.env.PI_OBSIDIAN_BIN;
	const macPath = "/Applications/Obsidian.app/Contents/MacOS/obsidian";
	if (process.platform === "darwin" && existsSync(macPath)) return macPath;
	return "obsidian";
}

function runObsidian(args: string[]): Promise<RunResult> {
	return new Promise((resolve, reject) => {
		const child = spawn(obsidianBin(), args, { stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (d) => { stdout += d.toString(); });
		child.stderr.on("data", (d) => { stderr += d.toString(); });
		const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error(`obsidian CLI timed out after ${RUN_TIMEOUT_MS}ms`)); }, RUN_TIMEOUT_MS);
		child.on("close", (code) => { clearTimeout(timer); resolve({ stdout, stderr, code: code ?? -1 }); });
		child.on("error", (err) => { clearTimeout(timer); reject(err); });
	});
}

async function obsCmd(args: string[]): Promise<string> {
	const vault = findActiveVault();
	if (!vault) throw new Error("No Obsidian vault found. Make sure Obsidian is running with a vault open, or set PI_OBSIDIAN_VAULT_ID.");
	const { stdout, stderr, code } = await runObsidian([`vault=${vault.id}`, ...args]);
	if (code !== 0) throw new Error(`obsidian CLI failed: ${stderr.trim() || stdout.trim() || `exit ${code}`}`);
	return (stdout.trim() || stderr.trim()).trim();
}

function isVaultRelative(path: string): boolean {
	if (!path || path.startsWith("/") || path.startsWith("~") || path.includes("\0")) return false;
	if (/^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\")) return false;
	return !path.split(/[\\/]+/).some((part) => part === "..");
}
function guardVaultPath(tool: string, path: string | undefined): void {
	if (path === undefined) return;
	if (!isVaultRelative(path)) throw new Error(`${tool} only accepts safe vault-relative paths (no absolute paths, ~, or .. segments). Use generic file tools for files outside the Obsidian vault.`);
}
function trim(s: string | undefined): string | undefined { const t = s?.trim(); return t ? t : undefined; }
function ok(text: string, details: Record<string, unknown> = {}) { return { content: [{ type: "text" as const, text }], details }; }
function next(lines: string[]): string { return lines.length ? `\nnext[${lines.length}]:\n${lines.map((l) => `  ${l}`).join("\n")}` : ""; }
function truncate(s: string, max: number, full?: boolean): { text: string; truncated: boolean } {
	if (full || s.length <= max) return { text: s, truncated: false };
	return { text: `${s.slice(0, max)}\n... (truncated, ${s.length} chars total; request full=true or larger maxChars)`, truncated: true };
}
function vaultFile(vault: VaultInfo, rel: string): string {
	guardVaultPath("obsidian", rel);
	const root = resolve(vault.path);
	const abs = resolve(root, rel);
	if (abs !== root && !abs.startsWith(root + "/")) throw new Error("Resolved path escapes the active Obsidian vault.");
	return abs;
}
function namespaceOf(path: string): string { const ns = dirname(path); return ns === "." ? "(root)" : ns; }
function linkTargetName(path: string): string { return path.replace(/\.md$/i, "").split("/").at(-1) ?? path; }
function allNoteNames(vault: VaultInfo): Set<string> {
	const names = new Set<string>();
	for (const path of listMarkdown(vault)) { names.add(path.replace(/\.md$/i, "")); names.add(linkTargetName(path)); }
	return names;
}
function unresolvedFromPage(vault: VaultInfo, text: string): string[] {
	const names = allNoteNames(vault);
	return [...new Set(wikilinks(text).filter((target) => !names.has(target)))].sort();
}
function countWikilinks(vault: VaultInfo): number {
	let count = 0;
	for (const path of listMarkdown(vault)) count += wikilinks(readVaultMarkdown(vault, path)).length;
	return count;
}
function readVaultMarkdown(vault: VaultInfo, path: string): string {
	const abs = vaultFile(vault, path);
	if (!existsSync(abs)) throw new Error(`Note not found: ${path}`);
	return readFileSync(abs, "utf-8");
}
function listMarkdown(vault: VaultInfo): string[] {
	const out: string[] = [];
	function walk(dir: string) {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			if (ent.name === ".obsidian" || ent.name === ".git") continue;
			const abs = join(dir, ent.name);
			if (ent.isDirectory()) walk(abs);
			else if (ent.isFile() && ent.name.endsWith(".md")) out.push(relative(vault.path, abs));
		}
	}
	if (vault.path && existsSync(vault.path)) walk(vault.path);
	return out.sort();
}
function listFolders(vault: VaultInfo): string[] {
	const out: string[] = [];
	function walk(dir: string) {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			if (!ent.isDirectory() || ent.name === ".obsidian" || ent.name === ".git") continue;
			const abs = join(dir, ent.name); out.push(relative(vault.path, abs)); walk(abs);
		}
	}
	if (vault.path && existsSync(vault.path)) walk(vault.path);
	return out.sort();
}
function parseHeadings(text: string): Heading[] {
	const lines = text.split(/\r?\n/);
	const headings: Heading[] = [];
	for (let i = 0; i < lines.length; i++) {
		const m = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i] ?? "");
		if (m) headings.push({ level: m[1].length, title: m[2], line: i + 1, endLine: lines.length, slug: m[2].toLowerCase() });
	}
	for (let i = 0; i < headings.length; i++) {
		const h = headings[i];
		const nextH = headings.slice(i + 1).find((n) => n.level <= h.level);
		h.endLine = nextH ? nextH.line - 1 : lines.length;
	}
	return headings;
}
function findHeading(headings: Heading[], heading: string): Heading | undefined {
	const q = heading.toLowerCase();
	return headings.find((h) => h.title.toLowerCase() === q) ?? headings.find((h) => h.title.toLowerCase().includes(q));
}
function wordCount(text: string): number { return (text.match(/\b\S+\b/g) ?? []).length; }
function wikilinks(text: string): string[] { return [...text.matchAll(/(?<!!)\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => m[1]); }
function markerMatches(vault: VaultInfo, marker?: string, namespace?: string, limit = DEFAULT_LIMIT): { total: number; files: number; items: MatchItem[] } {
	const want = marker?.replace(/^\[\[|\]\]$/g, "");
	const items: MatchItem[] = [];
	let total = 0;
	const fileSet = new Set<string>();
	for (const path of listMarkdown(vault)) {
		if (namespace && namespaceOf(path) !== namespace) continue;
		const lines = readVaultMarkdown(vault, path).split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) {
			for (const m of lines[i].matchAll(/\[\[([A-Z][A-Z_-]+)\]\]/g)) {
				if (want && m[1] !== want) continue;
				total++; fileSet.add(path);
				if (items.length < limit) items.push({ path, line: i + 1, preview: lines[i].trim().slice(0, 180) });
			}
		}
	}
	return { total, files: fileSet.size, items };
}
function localSearch(vault: VaultInfo, query: string, folder?: string, limit = DEFAULT_SEARCH_LIMIT): { total: number; files: number; items: MatchItem[] } {
	const q = query.toLowerCase();
	const items: MatchItem[] = [];
	let total = 0; const fileSet = new Set<string>();
	for (const path of listMarkdown(vault)) {
		if (folder && !path.startsWith(folder.replace(/\/$/, "") + "/") && path !== folder) continue;
		const lines = readVaultMarkdown(vault, path).split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) if (lines[i].toLowerCase().includes(q)) {
			total++; fileSet.add(path); if (items.length < limit) items.push({ path, line: i + 1, preview: lines[i].trim().slice(0, 180) });
		}
	}
	return { total, files: fileSet.size, items };
}
async function cliOrEmpty(args: string[]): Promise<string> { try { return await obsCmd(args); } catch (e) { return `error: ${(e as Error).message}`; } }

function formatItems(items: MatchItem[]): string { return items.map((it) => `  ${it.path},${it.line},"${it.preview.replaceAll('"', "'")}"`).join("\n"); }
function formatRawBlock(raw: string, limit: number, full?: boolean): string[] {
	const lines = raw.split("\n");
	const shown = full ? lines : lines.slice(0, limit);
	return [...shown.map((l) => `  ${l}`), ...(!full && lines.length > limit ? [`  ... (${lines.length} lines total; request full=true for all)`] : [])];
}

export default function obsidianAxiExtension(pi: ExtensionAPI) {
	const vault = findActiveVault();
	pi.on("session_start", () => {
		if (!vault) return;
		let dashboard = "";
		try {
			const files = listMarkdown(vault).length;
			const folders = listFolders(vault).length;
			const links = countWikilinks(vault);
			const markerLine = MARKERS.map((m) => `${m}=${markerMatches(vault, m, undefined, 0).total}`).join(", ");
			dashboard = ` Vault dashboard: ${files} md files, ${folders} folders, ${links} wikilinks. Markers: ${markerLine}.`;
		} catch {}
		pi.sendMessage({ customType: "vault_info", content: `Obsidian vault active: ${vault.path} (id=${vault.id}). All obsidian_* tools require vault-relative paths. Prefer compact AXI-style tools: obsidian_read for content/outline/sections, obsidian_query for factual vault queries, and obsidian_report for combined context before edits/refactors.${dashboard} Examples: obsidian_read({path:"Overview.md",mode:"sections"}); obsidian_query({kind:"markers",marker:"DIVERGENCE"}); obsidian_report({kind:"page_context",path:"Overview.md"}).`, display: false, details: {} }, { deliverAs: "steer" });
	});

	pi.registerTool({
		name: "obsidian_read",
		label: "Obsidian AXI: Read",
		description: "Read Obsidian note content or structure by vault-relative path: full, outline, sections, one section, or heading context.",
		promptSnippet: "Read Obsidian notes compactly by full content, outline, section list, one section, or heading context.",
		promptGuidelines: ["Use obsidian_read for note content, outlines, section lists, specific sections, or heading context inside the active Obsidian vault.", "Use vault-relative paths only; use generic file tools for absolute paths or files outside the vault.", "Prefer mode=sections or mode=section before reading an entire long note."],
		parameters: Type.Object({ path: Type.String(), mode: Type.Optional(Type.Union([Type.Literal("full"), Type.Literal("outline"), Type.Literal("sections"), Type.Literal("section"), Type.Literal("context")])), heading: Type.Optional(Type.String()), includeSubsections: Type.Optional(Type.Boolean()), beforeLines: Type.Optional(Type.Number()), afterLines: Type.Optional(Type.Number()), maxChars: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		async execute(_id: string, p: ReadParams) {
			const v = findActiveVault(); if (!v) throw new Error("No active Obsidian vault found."); guardVaultPath("obsidian_read", p.path);
			const mode = p.mode ?? "full"; const text = readVaultMarkdown(v, p.path); const lines = text.split(/\r?\n/); const headings = parseHeadings(text);
			if (mode === "outline") {
				const body = [`note:`, `  path: ${p.path}`, `  headings: ${headings.length}`, `outline[${headings.length}]{line,level,title}:`, ...headings.map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n");
				return ok(body + next([`obsidian_read({path:"${p.path}",mode:"sections"})`]), { path: p.path, mode, headings });
			}
			if (mode === "sections") {
				const body = [`note:`, `  path: ${p.path}`, `  sections: ${headings.length}`, `sections[${headings.length}]{line,endLine,level,title,chars}:`, ...headings.map((h) => `  ${h.line},${h.endLine},${h.level},${h.title},${lines.slice(h.line - 1, h.endLine).join("\n").length}`)].join("\n");
				return ok(body + next([`obsidian_read({path:"${p.path}",mode:"section",heading:"<heading>"})`]), { path: p.path, mode, headings });
			}
			if (mode === "section" || mode === "context") {
				if (!p.heading) throw new Error(`obsidian_read mode=${mode} requires heading.`);
				const h = findHeading(headings, p.heading);
				if (!h) return ok(`section: 0 found\npath: ${p.path}\nheading: ${p.heading}` + next([`obsidian_read({path:"${p.path}",mode:"sections"})`]), { path: p.path, mode, found: false });
				const start = mode === "context" ? Math.max(1, h.line - (p.beforeLines ?? 5)) : h.line;
				let end = mode === "context" ? Math.min(lines.length, h.line + (p.afterLines ?? 20)) : h.endLine;
				if (mode === "section" && !p.includeSubsections) end = (headings.find((n) => n.line > h.line && n.level <= h.level)?.line ?? (h.endLine + 1)) - 1;
				const raw = lines.slice(start - 1, end).join("\n"); const tr = truncate(raw, p.maxChars ?? DEFAULT_MAX_CHARS, p.full);
				return ok([`section:`, `  path: ${p.path}`, `  heading: ${h.title}`, `  lines: ${start}-${end}`, `  chars: ${raw.length}`, `  truncated: ${tr.truncated}`, `content: |-`, ...tr.text.split("\n").map((l) => `  ${l}`)].join("\n") + next([`obsidian_read({path:"${p.path}",mode:"sections"})`, `obsidian_report({kind:"page_context",path:"${p.path}"})`]), { path: p.path, mode, heading: h, start, end, truncated: tr.truncated });
			}
			const tr = truncate(text, p.maxChars ?? DEFAULT_MAX_CHARS, p.full);
			return ok([`note:`, `  path: ${p.path}`, `  lines: ${lines.length}`, `  chars: ${text.length}`, `  headings: ${headings.length}`, `  truncated: ${tr.truncated}`, `content: |-`, ...tr.text.split("\n").map((l) => `  ${l}`)].join("\n") + next([`obsidian_read({path:"${p.path}",mode:"sections"})`, `obsidian_report({kind:"page_context",path:"${p.path}"})`]), { path: p.path, mode, lines: lines.length, chars: text.length, headings, truncated: tr.truncated });
		},
	});

	pi.registerTool({
		name: "obsidian_query",
		label: "Obsidian AXI: Query",
		description: "Compact read-only Obsidian vault queries: home, files, folders, search, markers, tasks, backlinks, unresolved, orphans, deadends, wordcount.",
		promptSnippet: "Ask factual read-only questions about the active Obsidian vault.",
		promptGuidelines: ["Use obsidian_query for read-only vault facts, searches, markers, tasks, backlinks, and graph hygiene.", "Use obsidian_report when you need combined context from several query kinds.", "Use vault-relative paths only."],
		parameters: Type.Object({ kind: Type.Union([Type.Literal("home"), Type.Literal("files"), Type.Literal("folders"), Type.Literal("search"), Type.Literal("markers"), Type.Literal("tasks"), Type.Literal("links"), Type.Literal("backlinks"), Type.Literal("unresolved"), Type.Literal("orphans"), Type.Literal("deadends"), Type.Literal("wordcount")]), path: Type.Optional(Type.String()), folder: Type.Optional(Type.String()), query: Type.Optional(Type.String()), marker: Type.Optional(Type.String()), namespace: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		async execute(_id: string, p: QueryParams) {
			const v = findActiveVault(); if (!v) throw new Error("No active Obsidian vault found."); if (p.path) guardVaultPath("obsidian_query", p.path); if (p.folder) guardVaultPath("obsidian_query", p.folder);
			const limit = p.limit ?? (p.kind === "search" ? DEFAULT_SEARCH_LIMIT : DEFAULT_LIMIT);
			if (p.kind === "home") {
				const files = listMarkdown(v); const folders = listFolders(v); const mm = MARKERS.map((m) => ({ name: m, count: markerMatches(v, m, undefined, 0).total }));
				return ok([`vault:`, `  path: ${v.path}`, `  files: ${files.length}`, `  folders: ${folders.length}`, `markers[${mm.length}]{name,count}:`, ...mm.map((m) => `  ${m.name},${m.count}`)].join("\n") + next([`obsidian_report({kind:"status_report"})`, `obsidian_report({kind:"marker_dashboard"})`]), { kind: p.kind, files: files.length, folders: folders.length, markers: mm });
			}
			if (p.kind === "files") { const files = listMarkdown(v).filter((f) => !p.folder || f.startsWith(p.folder)); return ok(`files: ${files.length}\nitems[${Math.min(limit, files.length)}]{path}:\n${files.slice(0, limit).map((f) => `  ${f}`).join("\n") || "  0 results"}`, { kind: p.kind, total: files.length, items: files.slice(0, limit) }); }
			if (p.kind === "folders") { const folders = listFolders(v).filter((f) => !p.folder || dirname(f) === p.folder); return ok(`folders: ${folders.length}\nitems[${Math.min(limit, folders.length)}]{path}:\n${folders.slice(0, limit).map((f) => `  ${f}`).join("\n") || "  0 results"}`, { kind: p.kind, total: folders.length, items: folders.slice(0, limit) }); }
			if (p.kind === "search") { if (!p.query) throw new Error("obsidian_query kind=search requires query."); const r = localSearch(v, p.query, p.folder, limit); return ok(`search:\n  query: ${p.query}\n  total: ${r.total}\n  files: ${r.files}\nitems[${r.items.length}]{path,line,preview}:\n${formatItems(r.items) || "  0 results"}` + next([`obsidian_report({kind:"reading_path",topic:"${p.query}"})`]), { kind: p.kind, ...r }); }
			if (p.kind === "markers") { const r = markerMatches(v, p.marker, p.namespace, limit); return ok(`markers:\n  marker: ${p.marker ?? "*"}\n  total: ${r.total}\n  files: ${r.files}\nitems[${r.items.length}]{path,line,preview}:\n${formatItems(r.items) || "  0 results"}` + next([p.marker === "DIVERGENCE" ? `obsidian_report({kind:"divergence_report"})` : `obsidian_report({kind:"marker_dashboard"})`]), { kind: p.kind, ...r }); }
			if (p.kind === "wordcount") { if (p.path) { const t = readVaultMarkdown(v, p.path); return ok(`wordcount:\n  path: ${p.path}\n  words: ${wordCount(t)}\n  chars: ${t.length}`, { kind: p.kind, path: p.path, words: wordCount(t), chars: t.length }); } const files = listMarkdown(v); let words = 0; for (const f of files) words += wordCount(readVaultMarkdown(v, f)); return ok(`wordcount:\n  files: ${files.length}\n  words: ${words}`, { kind: p.kind, files: files.length, words }); }
			if (p.kind === "links") { if (!p.path) throw new Error("obsidian_query kind=links requires path."); const links = wikilinks(readVaultMarkdown(v, p.path)); return ok(`links:\n  path: ${p.path}\n  total: ${links.length}\nitems[${Math.min(limit, links.length)}]{target}:\n${links.slice(0, limit).map((l) => `  ${l}`).join("\n") || "  0 results"}`, { kind: p.kind, total: links.length, items: links.slice(0, limit) }); }
			const map: Record<string, string[]> = { tasks: ["tasks", "verbose"], backlinks: ["backlinks", ...(p.path ? [`path=${p.path}`] : [])], unresolved: ["unresolved", "counts", "verbose"], orphans: ["orphans"], deadends: ["deadends"] };
			const out = await cliOrEmpty(map[p.kind]);
			return ok([`${p.kind}: |-`, ...(out ? formatRawBlock(out, limit, p.full) : ["  0 results"])].join("\n"), { kind: p.kind, raw: out });
		},
	});

	pi.registerTool({
		name: "obsidian_report",
		label: "Obsidian AXI: Report",
		description: "Combined Obsidian vault reports: page_context, impact, marker_dashboard, status_report, namespace_summary, divergence_report, reading_path, route_suggestion.",
		promptSnippet: "Get combined compact Obsidian context before editing, refactoring, or planning.",
		promptGuidelines: ["Use obsidian_report when multiple read-only facts are needed together, especially before editing or reorganizing notes.", "Use page_context before substantial edits to a page and impact before rename/move/extract operations.", "Reports are read-only."],
		parameters: Type.Object({ kind: Type.Union([Type.Literal("page_context"), Type.Literal("impact"), Type.Literal("namespace_summary"), Type.Literal("marker_dashboard"), Type.Literal("divergence_report"), Type.Literal("status_report"), Type.Literal("reading_path"), Type.Literal("route_suggestion")]), path: Type.Optional(Type.String()), topic: Type.Optional(Type.String()), namespace: Type.Optional(Type.String()), content: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		async execute(_id: string, p: ReportParams) {
			const v = findActiveVault(); if (!v) throw new Error("No active Obsidian vault found."); if (p.path) guardVaultPath("obsidian_report", p.path); const limit = p.limit ?? DEFAULT_LIMIT;
			if (p.kind === "page_context" || p.kind === "impact") {
				if (!p.path) throw new Error(`obsidian_report kind=${p.kind} requires path.`);
				const t = readVaultMarkdown(v, p.path); const heads = parseHeadings(t); const links = wikilinks(t); const unresolved = unresolvedFromPage(v, t); const markerCounts = MARKERS.map((m) => ({ name: m, count: (t.match(new RegExp(`\\[\\[${m}\\]\\]`, "g")) ?? []).length })).filter((m) => m.count > 0);
				const backlinks = await cliOrEmpty(["backlinks", `path=${p.path}`, "counts"]);
				return ok([`page:`, `  path: ${p.path}`, `  namespace: ${namespaceOf(p.path)}`, `  words: ${wordCount(t)}`, `  headings: ${heads.length}`, `links:`, `  outgoing: ${links.length}`, `backlinks: |-`, ...formatRawBlock(backlinks, limit, p.full), `markers[${markerCounts.length}]{name,count}:`, ...(markerCounts.length ? markerCounts.map((m) => `  ${m.name},${m.count}`) : ["  0 results"]), `hygiene:`, `  unresolved_from_page: ${unresolved.length}`, ...(unresolved.length ? [`unresolved[${Math.min(limit, unresolved.length)}]{target}:`, ...unresolved.slice(0, limit).map((u) => `  ${u}`)] : []), `outline[${Math.min(limit, heads.length)}]{line,level,title}:`, ...heads.slice(0, limit).map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n") + next([`obsidian_read({path:"${p.path}",mode:"sections"})`, `obsidian_query({kind:"backlinks",path:"${p.path}"})`]), { kind: p.kind, path: p.path, headings: heads, outgoing: links, unresolved, markerCounts, backlinks });
			}
			if (p.kind === "marker_dashboard" || p.kind === "divergence_report") {
				const markers = (p.kind === "divergence_report" ? ["DIVERGENCE"] : MARKERS).map((m) => ({ marker: m, ...markerMatches(v, m, p.namespace, p.kind === "divergence_report" ? limit : 5) }));
				return ok([`marker_dashboard:`, `  namespace: ${p.namespace ?? "*"}`, `markers[${markers.length}]{name,total,files}:`, ...markers.map((m) => `  ${m.marker},${m.total},${m.files}`), ...markers.flatMap((m) => m.items.length ? [`${m.marker}_items[${m.items.length}]{path,line,preview}:`, formatItems(m.items)] : [])].join("\n"), { kind: p.kind, markers });
			}
			if (p.kind === "namespace_summary") {
				const files = listMarkdown(v); const counts = new Map<string, number>(); for (const f of files) counts.set(namespaceOf(f), (counts.get(namespaceOf(f)) ?? 0) + 1);
				return ok(`namespaces[${counts.size}]{namespace,files}:\n${[...counts.entries()].sort().map(([n, c]) => `  ${n},${c}`).join("\n")}`, { kind: p.kind, namespaces: Object.fromEntries(counts) });
			}
			if (p.kind === "status_report") {
				const tasks = await cliOrEmpty(["tasks", "verbose"]); const unresolved = await cliOrEmpty(["unresolved", "counts", "verbose"]); const mm = ["QUESTION", "TODO", "DIVERGENCE", "RESOLVED"].map((m) => ({ name: m, ...markerMatches(v, m, undefined, 0) }));
				return ok([`status:`, `markers[${mm.length}]{name,total,files}:`, ...mm.map((m) => `  ${m.name},${m.total},${m.files}`), `tasks: |-`, ...formatRawBlock(tasks || "0 results", limit, p.full), `unresolved: |-`, ...formatRawBlock(unresolved || "0 results", limit, p.full)].join("\n"), { kind: p.kind, markers: mm, tasks, unresolved });
			}
			if (p.kind === "reading_path") {
				if (!p.topic) throw new Error("obsidian_report kind=reading_path requires topic."); const r = localSearch(v, p.topic, undefined, limit); return ok(`reading_path:\n  topic: ${p.topic}\n  candidates: ${r.total}\nitems[${r.items.length}]{path,line,preview}:\n${formatItems(r.items) || "  0 results"}`, { kind: p.kind, ...r });
			}
			if (!p.content) throw new Error("obsidian_report kind=route_suggestion requires content.");
			const c = p.content.toLowerCase(); const suggestion = c.includes("must") || c.includes("shall") ? "Specs" : c.includes("steps") || c.includes("acceptance") ? "Plans" : c.includes("decided") ? "Decisions" : c.includes("current code") ? "Docs" : c.includes("why") || c.includes("tradeoff") ? "Design" : "Concepts";
			return ok(`route_suggestion:\n  suggested_namespace: ${suggestion}\n  basis: Organization.md namespace routing heuristics`, { kind: p.kind, suggestion });
		},
	});
}
