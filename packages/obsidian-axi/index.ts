import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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
type ReportParams = { kind: "page_context" | "impact" | "namespace_summary" | "marker_dashboard" | "status_report" | "divergence_report" | "reading_path" | "route_suggestion" | "post_write_summary" | "docs_contract_check" | "spec_implementation_map" | "marker_lifecycle_check" | "vault_protocol_check"; path?: string; topic?: string; namespace?: string; content?: string; limit?: number; full?: boolean };
type WriteParams = { action: "create" | "append" | "prepend" | "rename" | "move" | "set_property" | "remove_property" | "task_update" | "insert_section" | "replace_section" | "extract_section"; path: string; to?: string; content?: string; heading?: string; property?: string; value?: string; line?: number; status?: string; confirm?: boolean; createIfMissing?: boolean; dryRun?: boolean; full?: boolean };

const RUN_TIMEOUT_MS = 30_000;
const DEFAULT_LIMIT = 25;
const DEFAULT_SEARCH_LIMIT = 50;
const DEFAULT_MAX_CHARS = 12_000;
const MARKERS = ["QUESTION", "TODO", "DIVERGENCE", "RESOLVED", "STALE", "DEFERRED", "DEFFERED"];
const AUDIT_REL_PATH = ".obsidian/pi-mutations.jsonl";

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
function isInsideVault(vault: VaultInfo, path: string, cwd = process.cwd()): boolean {
	const root = resolve(vault.path);
	const abs = resolve(cwd, path.replace(/^~(?=$|\/)/, homedir()));
	return abs === root || abs.startsWith(root + "/");
}
function isMutatingBash(command: string): boolean {
	const withoutStderrRedirect = command.replace(/\s+\d?>&?\d?\s*/g, " ").replace(/\s+2>\S+/g, " ");
	return /\b(rm|mv|cp|touch|mkdir|rmdir|chmod|chown|truncate|tee|sed|perl|python|python3|node|bun|deno|ruby|ed|ex|vim|nvim|nano)\b/i.test(withoutStderrRedirect) && /(^|\s)(>|>>|\|\s*tee\b|-i\b|--in-place\b|rm\b|mv\b|cp\b|touch\b|mkdir\b|rmdir\b|chmod\b|chown\b|truncate\b)/i.test(withoutStderrRedirect);
}
function commandTouchesVault(vault: VaultInfo, command: string): boolean {
	const root = resolve(vault.path);
	if (command.includes(root) || command.includes(vault.path)) return true;
	const quoted = [...command.matchAll(/(?:^|\s)(?:["'])([^"']+)(?:["'])/g)].map((m) => m[1]);
	return quoted.some((p) => isInsideVault(vault, p));
}
function auditPath(vault: VaultInfo): string {
	const root = resolve(vault.path);
	const abs = resolve(root, AUDIT_REL_PATH);
	if (!abs.startsWith(root + "/")) throw new Error("Audit path escapes vault.");
	return abs;
}
function appendAuditRecord(vault: VaultInfo, ctx: any, toolCallId: string, p: WriteParams, outPath: string, summary: string): void {
	const abs = auditPath(vault);
	mkdirSync(dirname(abs), { recursive: true });
	const paths = [p.path, p.to, outPath].filter((value, index, array): value is string => Boolean(value) && array.indexOf(value) === index);
	const record = {
		version: 1,
		timestamp: Date.now(),
		vaultId: vault.id,
		vaultRoot: vault.path,
		sessionFile: callString(ctx?.sessionManager?.getSessionFile, ctx?.sessionManager),
		sessionName: callString(ctx?.getSessionName, ctx) ?? callString(ctx?.sessionManager?.getSessionName, ctx?.sessionManager),
		leafEntryId: callString(ctx?.sessionManager?.getLeafId, ctx?.sessionManager),
		toolCallId,
		toolName: "obsidian_write",
		action: p.action,
		paths,
		outputPath: outPath,
		summary,
		dryRun: false,
	};
	appendFileSync(abs, `${JSON.stringify(record)}\n`, "utf-8");
}
function callString(fn: unknown, thisArg: unknown): string | undefined {
	if (typeof fn !== "function") return undefined;
	const value = fn.call(thisArg);
	return typeof value === "string" && value ? value : undefined;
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
function writeVaultMarkdown(vault: VaultInfo, path: string, text: string): void {
	const abs = vaultFile(vault, path);
	mkdirSync(dirname(abs), { recursive: true });
	writeFileSync(abs, text, "utf-8");
}
function splitFrontmatter(text: string): { frontmatter: string; body: string } {
	const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text);
	return m ? { frontmatter: m[0], body: text.slice(m[0].length) } : { frontmatter: "", body: text };
}
function ensureTrailingNewline(text: string): string { return text.endsWith("\n") ? text : `${text}\n`; }
function findSectionRange(text: string, heading: string, includeSubsections = true): { heading: Heading; start: number; end: number; lines: string[] } {
	const headings = parseHeadings(text); const h = findHeading(headings, heading);
	if (!h) throw new Error(`Heading not found: ${heading}`);
	const lines = text.split(/\r?\n/);
	let end = h.endLine;
	if (!includeSubsections) end = (headings.find((n) => n.line > h.line && n.level <= h.level)?.line ?? (h.endLine + 1)) - 1;
	return { heading: h, start: h.line, end, lines };
}
function yamlSet(frontmatter: string, key: string, value?: string): string {
	if (!key || /[:\n\r]/.test(key)) throw new Error("Property key must be a simple frontmatter key.");
	const body = frontmatter ? frontmatter.replace(/^---\r?\n/, "").replace(/\r?\n---\r?\n?$/, "") : "";
	const lines = body ? body.split(/\r?\n/) : [];
	const idx = lines.findIndex((l) => l.startsWith(`${key}:`));
	const nextLine = `${key}: ${value ?? ""}`;
	if (idx >= 0) lines[idx] = nextLine; else lines.push(nextLine);
	return `---\n${lines.join("\n")}\n---\n`;
}
function yamlRemove(frontmatter: string, key: string): string {
	if (!frontmatter) return "";
	const body = frontmatter.replace(/^---\r?\n/, "").replace(/\r?\n---\r?\n?$/, "");
	const lines = body.split(/\r?\n/).filter((l) => !l.startsWith(`${key}:`));
	return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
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
function codePaths(text: string): string[] { return [...new Set([...text.matchAll(/`([^`\n]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|test\.ts|test\.tsx))`/g)].map((m) => m[1]))].sort(); }
function linksWithPrefix(text: string, prefix: string): string[] { return [...new Set(wikilinks(text).filter((l) => l === prefix.replace(/\/$/, "") || l.startsWith(prefix.replace(/\/$/, "") + "/")))].sort(); }
function requiredHeadingMissing(headings: Heading[], required: string): boolean { return !headings.some((h) => h.title.toLowerCase() === required.toLowerCase()); }
function markerLifecycleIssues(vault: VaultInfo, path?: string, limit = DEFAULT_LIMIT): MatchItem[] {
	const files = path ? [path] : listMarkdown(vault);
	const issues: MatchItem[] = [];
	for (const file of files) {
		const lines = readVaultMarkdown(vault, file).split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			let reason: string | undefined;
			if (line.includes("[[DEFFERED]]")) reason = "typo marker DEFFERED; use DEFERRED";
			else if (line.includes("[[RESOLVED]]") && !/\bby=|\bdecision=|\[\[Decisions\//.test(line)) reason = "RESOLVED should be temporary or cite by=<decision/spec>";
			else if (line.includes("[[DIVERGENCE]]") && !/\bresolution=|\btarget=|\bcurrent=/.test(line)) reason = "DIVERGENCE should include current/target/resolution metadata";
			else if (line.includes("[[DEFERRED]]") && !/\bowner=|\buntil=|\bafter=/.test(line)) reason = "DEFERRED should include owner and deferral condition";
			else if (line.includes("[[STALE]]") && !/\breplacement=|\breason=|\[\[Archive\//.test(line)) reason = "STALE should include reason or replacement";
			if (reason) {
				issues.push({ path: file, line: i + 1, preview: `${reason}: ${line.trim().slice(0, 140)}` });
				if (issues.length >= limit) return issues;
			}
		}
	}
	return issues;
}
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
function formatMutationPreview(title: string, content: string, full?: boolean): string[] {
	const lines = content.split(/\r?\n/);
	const shown = full ? lines : lines.slice(0, 40);
	return [`mutation_preview:`, `  ${title}`, `  lines: ${lines.length}`, `content: |-`, ...shown.map((l) => `  ${l}`), ...(!full && lines.length > shown.length ? [`  ... (${lines.length} lines total; request full=true to show all)`] : [])];
}
function lineRangeLabel(start: number, end: number): string { return start === end ? `${start}` : `${start}-${end}`; }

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
		pi.sendMessage({ customType: "vault_info", content: `Obsidian vault active: ${vault.path} (id=${vault.id}). All obsidian_* tools require vault-relative paths. Prefer compact AXI-style tools: obsidian_read for content/outline/sections, obsidian_query for factual vault queries, and obsidian_report for combined context before edits/refactors, and obsidian_write for explicit mutations only.${dashboard} Examples: obsidian_read({path:"Overview.md",mode:"sections"}); obsidian_query({kind:"markers",marker:"DIVERGENCE"}); obsidian_report({kind:"page_context",path:"Overview.md"}).`, display: false, details: {} }, { deliverAs: "steer" });
	});

	pi.on("tool_call", async (event, ctx) => {
		const v = findActiveVault();
		if (!v) return undefined;
		if (event.toolName === "write" || event.toolName === "edit") {
			const target = typeof event.input.path === "string" ? event.input.path : undefined;
			if (target && isInsideVault(v, target, ctx.cwd)) return { block: true, reason: `Use obsidian_write for mutations inside the active Obsidian vault: ${v.path}` };
		}
		if (event.toolName === "bash") {
			const command = typeof event.input.command === "string" ? event.input.command : "";
			if (isMutatingBash(command) && commandTouchesVault(v, command)) return { block: true, reason: `Mutating bash commands that touch the active Obsidian vault are blocked. Use obsidian_write for vault mutations: ${v.path}` };
		}
		return undefined;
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
		name: "obsidian_write",
		label: "Obsidian AXI: Write",
		description: "Consolidated safe Obsidian mutations by vault-relative path: create, append/prepend, section edits, frontmatter properties, task updates, rename/move, and extract section.",
		promptSnippet: "Use obsidian_write only for explicit user-requested mutations inside the active Obsidian vault.",
		promptGuidelines: ["Use safe vault-relative paths only.", "Prefer section-scoped writes with heading when editing an existing note.", "For rename/move/extract, inspect obsidian_report({kind:\"impact\"}) first.", "The tool preserves YAML frontmatter for prepend/property operations and returns post-write summaries."],
		parameters: Type.Object({ action: Type.Union([Type.Literal("create"), Type.Literal("append"), Type.Literal("prepend"), Type.Literal("rename"), Type.Literal("move"), Type.Literal("set_property"), Type.Literal("remove_property"), Type.Literal("task_update"), Type.Literal("insert_section"), Type.Literal("replace_section"), Type.Literal("extract_section")]), path: Type.String(), to: Type.Optional(Type.String()), content: Type.Optional(Type.String()), heading: Type.Optional(Type.String()), property: Type.Optional(Type.String()), value: Type.Optional(Type.String()), line: Type.Optional(Type.Number()), status: Type.Optional(Type.String()), confirm: Type.Optional(Type.Boolean()), createIfMissing: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()), full: Type.Optional(Type.Boolean()) }),
		async execute(toolCallId: string, p: WriteParams, _signal, _onUpdate, ctx) {
			const v = findActiveVault(); if (!v) throw new Error("No active Obsidian vault found."); guardVaultPath("obsidian_write", p.path); if (p.to) guardVaultPath("obsidian_write", p.to);
			const abs = vaultFile(v, p.path); const existed = existsSync(abs); let changed = false; let summary = ""; let previewTitle = ""; let previewContent = "";
			if ((p.action === "rename" || p.action === "move" || p.action === "extract_section") && !p.confirm) throw new Error(`obsidian_write action=${p.action} requires confirm=true after reviewing obsidian_report({kind:"impact",path:"${p.path}"}).`);
			if (p.dryRun) {
				if (p.action === "create") { if (existed) return ok(`dry_run: no-op\n  action: create\n  path: ${p.path}\n  reason: already exists`, { action: p.action, path: p.path, changed: false, dryRun: true }); summary = "would create note"; previewTitle = `would create ${p.path}`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "append" || p.action === "prepend") { if (!existed && !p.createIfMissing) throw new Error("Note not found; pass createIfMissing=true to create it."); summary = `would ${p.action} content`; previewTitle = `would ${p.action} ${p.content?.split(/\r?\n/).length ?? 0} line(s)`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "insert_section" || p.action === "replace_section") { if (!p.heading) throw new Error(`obsidian_write action=${p.action} requires heading.`); const r = findSectionRange(readVaultMarkdown(v, p.path), p.heading, p.action !== "replace_section"); summary = `would ${p.action.replace("_", " ")} ${p.heading}`; previewTitle = `would ${p.action.replace("_", " ")} at ${lineRangeLabel(r.start, r.end)}`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "set_property" || p.action === "remove_property") { if (!p.property) throw new Error(`obsidian_write action=${p.action} requires property.`); readVaultMarkdown(v, p.path); summary = `would ${p.action === "set_property" ? "set" : "remove"} property ${p.property}`; previewTitle = summary; previewContent = p.action === "set_property" ? `${p.property}: ${p.value ?? ""}` : `${p.property}: <removed>`; }
				else if (p.action === "task_update") { if (!p.line || !p.status) throw new Error("obsidian_write action=task_update requires line and status."); const lines = readVaultMarkdown(v, p.path).split(/\r?\n/); if (!lines[p.line - 1]) throw new Error(`Line out of range: ${p.line}`); if (!/^\s*- \[[ xX-]\]/.test(lines[p.line - 1])) throw new Error(`Line ${p.line} is not a markdown task.`); summary = `would update task line ${p.line}`; previewTitle = summary; previewContent = `${lines[p.line - 1]}\n=> ${lines[p.line - 1].replace(/^(\s*- \[)[ xX-](\])/, `$1${p.status.slice(0,1)}$2`)}`; }
				else if (p.action === "rename" || p.action === "move") { if (!p.to) throw new Error(`obsidian_write action=${p.action} requires to.`); if (!existed) throw new Error(`Note not found: ${p.path}`); if (existsSync(vaultFile(v, p.to))) throw new Error(`Destination already exists: ${p.to}`); summary = `would ${p.action} ${p.path} to ${p.to}`; previewTitle = summary; previewContent = `${p.path}\n=> ${p.to}`; }
				else if (p.action === "extract_section") { if (!p.heading || !p.to) throw new Error("obsidian_write action=extract_section requires heading and to."); if (existsSync(vaultFile(v, p.to))) throw new Error(`Destination already exists: ${p.to}`); const r = findSectionRange(readVaultMarkdown(v, p.path), p.heading, false); summary = `would extract section ${p.heading} to ${p.to}`; previewTitle = `would extract lines ${lineRangeLabel(r.start, r.end)} to ${p.to}`; previewContent = r.lines.slice(r.start - 1, r.end).join("\n"); }
				return ok([`dry_run:`, `  changed: false`, `  would_change: true`, `  action: ${p.action}`, `  path: ${p.path}`, `  to: ${p.to ?? ""}`, `  summary: ${summary}`, ...formatMutationPreview(previewTitle, previewContent, p.full)].join("\n"), { action: p.action, path: p.path, to: p.to, changed: false, wouldChange: true, dryRun: true, preview: previewContent });
			}
			if (p.action === "create") { if (existed) return ok(`write: no-op\n  action: create\n  path: ${p.path}\n  reason: already exists`, { action: p.action, path: p.path, changed: false }); const c = ensureTrailingNewline(p.content ?? ""); writeVaultMarkdown(v, p.path, c); changed = true; summary = "created note"; previewTitle = `created ${p.path}`; previewContent = c; }
			else if (p.action === "append" || p.action === "prepend") { if (!existed && !p.createIfMissing) throw new Error("Note not found; pass createIfMissing=true to create it."); const old = existed ? readVaultMarkdown(v, p.path) : ""; const c = ensureTrailingNewline(p.content ?? ""); if (p.action === "append") writeVaultMarkdown(v, p.path, ensureTrailingNewline(old) + c); else { const sp = splitFrontmatter(old); writeVaultMarkdown(v, p.path, sp.frontmatter + c + (sp.body ? ensureTrailingNewline(sp.body) : "")); } changed = true; summary = `${p.action}ed content`; previewTitle = `${p.action}ed ${c.split(/\r?\n/).filter(Boolean).length} line(s) ${p.action === "append" ? "at end of file" : "after frontmatter"}`; previewContent = c; }
			else if (p.action === "insert_section" || p.action === "replace_section") { if (!p.heading) throw new Error(`obsidian_write action=${p.action} requires heading.`); const old = readVaultMarkdown(v, p.path); const c = ensureTrailingNewline(p.content ?? ""); if (p.action === "insert_section") { const r = findSectionRange(old, p.heading); const lines = r.lines; lines.splice(r.end, 0, c.trimEnd()); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); summary = `inserted after section ${r.heading.title}`; previewTitle = `inserted after lines ${lineRangeLabel(r.start, r.end)}`; } else { const r = findSectionRange(old, p.heading, false); const lines = r.lines; const before = lines.slice(r.start - 1, r.end).join("\n"); lines.splice(r.start - 1, r.end - r.start + 1, c.trimEnd()); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); summary = `replaced section ${r.heading.title}`; previewTitle = `replaced lines ${lineRangeLabel(r.start, r.end)} (${before.split(/\r?\n/).length} old line(s))`; } previewContent = c; changed = true; }
			else if (p.action === "set_property" || p.action === "remove_property") { if (!p.property) throw new Error(`obsidian_write action=${p.action} requires property.`); const old = readVaultMarkdown(v, p.path); const sp = splitFrontmatter(old); const fm = p.action === "set_property" ? yamlSet(sp.frontmatter, p.property, p.value) : yamlRemove(sp.frontmatter, p.property); writeVaultMarkdown(v, p.path, fm + sp.body); changed = true; summary = `${p.action === "set_property" ? "set" : "removed"} property ${p.property}`; previewTitle = summary; previewContent = p.action === "set_property" ? `${p.property}: ${p.value ?? ""}` : `${p.property}: <removed>`; }
			else if (p.action === "task_update") { if (!p.line || !p.status) throw new Error("obsidian_write action=task_update requires line and status."); const old = readVaultMarkdown(v, p.path); const lines = old.split(/\r?\n/); const idx = p.line - 1; if (!lines[idx]) throw new Error(`Line out of range: ${p.line}`); if (!/^\s*- \[[ xX-]\]/.test(lines[idx])) throw new Error(`Line ${p.line} is not a markdown task.`); const before = lines[idx]; lines[idx] = lines[idx].replace(/^(\s*- \[)[ xX-](\])/, `$1${p.status.slice(0,1)}$2`); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); changed = true; summary = `updated task line ${p.line}`; previewTitle = summary; previewContent = `${before}\n=> ${lines[idx]}`; }
			else if (p.action === "rename" || p.action === "move") { if (!p.to) throw new Error(`obsidian_write action=${p.action} requires to.`); const toAbs = vaultFile(v, p.to); if (existsSync(toAbs)) throw new Error(`Destination already exists: ${p.to}`); mkdirSync(dirname(toAbs), { recursive: true }); renameSync(abs, toAbs); changed = true; summary = `${p.action}d ${p.path} to ${p.to}`; previewTitle = summary; previewContent = `${p.path}\n=> ${p.to}`; }
			else if (p.action === "extract_section") { if (!p.heading || !p.to) throw new Error("obsidian_write action=extract_section requires heading and to."); const toAbs = vaultFile(v, p.to); if (existsSync(toAbs)) throw new Error(`Destination already exists: ${p.to}`); const old = readVaultMarkdown(v, p.path); const r = findSectionRange(old, p.heading, false); const lines = r.lines; const section = lines.slice(r.start - 1, r.end).join("\n"); lines.splice(r.start - 1, r.end - r.start + 1, `![[${p.to.replace(/\.md$/i, "")}]]`); writeVaultMarkdown(v, p.to, ensureTrailingNewline(section)); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); changed = true; summary = `extracted section ${r.heading.title} to ${p.to}`; previewTitle = `extracted lines ${lineRangeLabel(r.start, r.end)} to ${p.to}`; previewContent = section; }
			const outPath = (p.action === "rename" || p.action === "move") && p.to ? p.to : p.path; if (changed) appendAuditRecord(v, ctx, toolCallId, p, outPath, summary); const text = readVaultMarkdown(v, outPath); const unresolved = unresolvedFromPage(v, text); const heads = parseHeadings(text);
			return ok([`write:`, `  changed: ${changed}`, `  action: ${p.action}`, `  path: ${outPath}`, `  summary: ${summary}`, ...formatMutationPreview(previewTitle, previewContent, p.full), `post_write:`, `  words: ${wordCount(text)}`, `  headings: ${heads.length}`, `  unresolved_from_page: ${unresolved.length}`, ...(unresolved.length ? [`unresolved[${Math.min(DEFAULT_LIMIT, unresolved.length)}]{target}:`, ...unresolved.slice(0, DEFAULT_LIMIT).map((u) => `  ${u}`)] : []), `outline[${Math.min(10, heads.length)}]{line,level,title}:`, ...heads.slice(0, 10).map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n") + next([`obsidian_report({kind:"post_write_summary",path:"${outPath}"})`, `obsidian_report({kind:"page_context",path:"${outPath}"})`]), { action: p.action, path: outPath, sourcePath: p.path, destinationPath: p.to, changed, auditPath: changed ? AUDIT_REL_PATH : undefined, mutationPreview: { title: previewTitle, content: previewContent }, unresolved, headings: heads });
		},
	});

	pi.registerTool({
		name: "obsidian_report",
		label: "Obsidian AXI: Report",
		description: "Combined Obsidian vault reports: page_context, impact, marker_dashboard, status_report, namespace_summary, divergence_report, reading_path, route_suggestion, post_write_summary, docs_contract_check, spec_implementation_map, marker_lifecycle_check, vault_protocol_check.",
		promptSnippet: "Get combined compact Obsidian context before editing, refactoring, or planning.",
		promptGuidelines: ["Use obsidian_report when multiple read-only facts are needed together, especially before editing or reorganizing notes.", "Use page_context before substantial edits to a page and impact before rename/move/extract operations.", "Reports are read-only."],
		parameters: Type.Object({ kind: Type.Union([Type.Literal("page_context"), Type.Literal("impact"), Type.Literal("namespace_summary"), Type.Literal("marker_dashboard"), Type.Literal("divergence_report"), Type.Literal("status_report"), Type.Literal("reading_path"), Type.Literal("route_suggestion"), Type.Literal("post_write_summary"), Type.Literal("docs_contract_check"), Type.Literal("spec_implementation_map"), Type.Literal("marker_lifecycle_check"), Type.Literal("vault_protocol_check")]), path: Type.Optional(Type.String()), topic: Type.Optional(Type.String()), namespace: Type.Optional(Type.String()), content: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		async execute(_id: string, p: ReportParams) {
			const v = findActiveVault(); if (!v) throw new Error("No active Obsidian vault found."); if (p.path) guardVaultPath("obsidian_report", p.path); const limit = p.limit ?? DEFAULT_LIMIT;
			if (p.kind === "page_context" || p.kind === "impact" || p.kind === "post_write_summary") {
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
			if (p.kind === "docs_contract_check") {
				const paths = p.path ? [p.path] : listMarkdown(v).filter((f) => f.startsWith("Docs/"));
				const rows = paths.slice(0, limit).map((path) => {
					const t = readVaultMarkdown(v, path); const heads = parseHeadings(t); const specs = linksWithPrefix(t, "Specs"); const paths = codePaths(t); const markers = MARKERS.filter((m) => t.includes(`[[${m}]]`));
					const missing = ["Related Specs", "Implementation Surface", "Current Behavior", "Known Divergences", "Validation"].filter((h) => requiredHeadingMissing(heads, h));
					return { path, specs: specs.length, codePaths: paths.length, markers: markers.length, missing: missing.join("|") || "-" };
				});
				return ok([`docs_contract_check:`, `  checked: ${paths.length}`, `docs[${rows.length}]{path,spec_links,code_paths,markers,missing_sections}:`, ...rows.map((r) => `  ${r.path},${r.specs},${r.codePaths},${r.markers},${r.missing}`)].join("\n") + next([`obsidian_report({kind:"vault_protocol_check"})`]), { kind: p.kind, rows });
			}
			if (p.kind === "spec_implementation_map") {
				if (!p.path) throw new Error("obsidian_report kind=spec_implementation_map requires path.");
				const spec = readVaultMarkdown(v, p.path); const specBase = p.path.replace(/\.md$/i, ""); const docs: Array<{ path: string; codePaths: string[]; markers: string[] }> = [];
				for (const f of listMarkdown(v).filter((x) => x.startsWith("Docs/"))) { const t = readVaultMarkdown(v, f); if (wikilinks(t).includes(specBase) || t.includes(p.path) || t.includes(linkTargetName(p.path))) docs.push({ path: f, codePaths: codePaths(t), markers: MARKERS.filter((m) => t.includes(`[[${m}]]`)) }); }
				const specMarkers = MARKERS.filter((m) => spec.includes(`[[${m}]]`));
				return ok([`spec_implementation_map:`, `  spec: ${p.path}`, `  linked_docs: ${docs.length}`, `  spec_markers: ${specMarkers.join("|") || "-"}`, `docs[${Math.min(limit, docs.length)}]{path,code_paths,markers}:`, ...(docs.slice(0, limit).map((d) => `  ${d.path},${d.codePaths.length},${d.markers.join("|") || "-"}`) || ["  0 results"])].join("\n") + next([`obsidian_report({kind:"impact",path:"${p.path}"})`]), { kind: p.kind, docs, specMarkers });
			}
			if (p.kind === "marker_lifecycle_check") {
				const issues = markerLifecycleIssues(v, p.path, limit);
				return ok(`marker_lifecycle_check:\n  scope: ${p.path ?? "vault"}\n  issues_shown: ${issues.length}\nitems[${issues.length}]{path,line,issue}:\n${formatItems(issues) || "  0 results"}` + next([`obsidian_report({kind:"marker_dashboard"})`]), { kind: p.kind, issues });
			}
			if (p.kind === "vault_protocol_check") {
				const files = listMarkdown(v); const docs = files.filter((f) => f.startsWith("Docs/")); const docsRows = docs.map((path) => { const t = readVaultMarkdown(v, path); return { path, specLinks: linksWithPrefix(t, "Specs").length, codePaths: codePaths(t).length }; });
				const docsMissingSpec = docsRows.filter((r) => r.specLinks === 0); const docsMissingCode = docsRows.filter((r) => r.codePaths === 0); const markerIssues = markerLifecycleIssues(v, undefined, limit); const unresolved = await cliOrEmpty(["unresolved", "counts", "verbose"]); const markerCounts = MARKERS.map((m) => ({ name: m, count: markerMatches(v, m, undefined, 0).total }));
				return ok([`vault_protocol_check:`, `  files: ${files.length}`, `  docs_pages: ${docs.length}`, `  docs_missing_spec_links: ${docsMissingSpec.length}`, `  docs_missing_code_paths: ${docsMissingCode.length}`, `  marker_lifecycle_issues_shown: ${markerIssues.length}`, `markers[${markerCounts.length}]{name,count}:`, ...markerCounts.map((m) => `  ${m.name},${m.count}`), `docs_missing_spec_links[${Math.min(limit, docsMissingSpec.length)}]{path}:`, ...(docsMissingSpec.slice(0, limit).map((r) => `  ${r.path}`) || ["  0 results"]), `marker_issues[${markerIssues.length}]{path,line,issue}:`, ...(formatItems(markerIssues) ? [formatItems(markerIssues)] : ["  0 results"]), `unresolved: |-`, ...formatRawBlock(unresolved || "0 results", limit, p.full)].join("\n"), { kind: p.kind, docsMissingSpec, docsMissingCode, markerIssues, markerCounts, unresolved });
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
