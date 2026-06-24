import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { keyHint, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";

interface VaultInfo { id: string; path: string }
interface RunResult { stdout: string; stderr: string; code: number }
interface Heading { level: number; title: string; line: number; endLine: number; slug: string }
interface MatchItem { path: string; line: number; preview: string }
interface NoteRef { path: string; heading?: string; headingPath: string[]; headingSearch?: boolean }
interface HeadingLinkIssue { path: string; line: number; target: string; heading?: string; headingPath?: string[]; issue: "missing_page" | "missing_heading" | "heading_search" }
type ReadParams = { path: string; mode?: "full" | "outline" | "sections" | "section" | "context"; heading?: string; includeSubsections?: boolean; beforeLines?: number; afterLines?: number; maxChars?: number; full?: boolean };
type QueryParams = { kind: "home" | "files" | "folders" | "search" | "markers" | "tasks" | "links" | "backlinks" | "unresolved" | "orphans" | "deadends" | "wordcount"; path?: string; folder?: string; query?: string; marker?: string; namespace?: string; limit?: number; full?: boolean };
type ReportParams = { kind: "page_context" | "impact" | "namespace_summary" | "marker_dashboard" | "status_report" | "divergence_report" | "reading_path" | "route_suggestion" | "post_write_summary" | "docs_contract_check" | "spec_implementation_map" | "marker_lifecycle_check" | "vault_protocol_check" | "usage_stats" | "suggestion_stats" | "safety_stats" | "path_trajectory_stats" | "docs_vcs_status" | "docs_commit_plan" | "heading_resolver" | "format_heading_links"; path?: string; topic?: string; namespace?: string; content?: string; limit?: number; full?: boolean };
type WriteParams = { action: "create" | "append" | "prepend" | "rename" | "move" | "set_property" | "remove_property" | "task_update" | "insert_section" | "replace_section" | "extract_section"; path: string; to?: string; content?: string; heading?: string; property?: string; value?: string; line?: number; status?: string; confirm?: boolean; createIfMissing?: boolean; dryRun?: boolean; full?: boolean };

const RUN_TIMEOUT_MS = 30_000;
const DEFAULT_LIMIT = 25;
const DEFAULT_SEARCH_LIMIT = 50;
const DEFAULT_MAX_CHARS = 12_000;
const MARKERS = ["QUESTION", "TODO", "DIVERGENCE", "RESOLVED", "STALE", "DEFERRED", "DEFFERED"];
const LOG_LOCATION = process.env.PI_OBSIDIAN_AXI_LOG_LOCATION === "vault" ? "vault" : "user";
const AUDIT_REL_PATH = ".obsidian/pi-mutations.jsonl";
const USAGE_REL_PATH = ".obsidian/pi-usage.jsonl";
const USER_LOG_DIR = join(homedir(), ".pi", "obsidian-axi", "vaults");
const USAGE_ROTATE_BYTES = 5 * 1024 * 1024;
const USAGE_MAX_PENDING_SUGGESTIONS = 100;
const USAGE_SUGGESTION_EXPIRE_CALLS = 20;
const USAGE_SUGGESTION_EXPIRE_MS = 30 * 60 * 1000;
const USAGE_MAX_RECENT_CALLS = 80;

function obsidianConfigPath(): string {
	const home = homedir();
	if (process.platform === "darwin") return join(home, "Library/Application Support/obsidian/obsidian.json");
	if (process.platform === "win32") return join(process.env.APPDATA ?? join(home, "AppData/Roaming"), "obsidian/obsidian.json");
	return join(home, ".config/obsidian/obsidian.json");
}

function expandHome(path: string): string {
	return path.replace(/^~(?=$|\/)/, homedir());
}

function normalizeVaultInfo(vault: VaultInfo, baseDir = process.cwd()): VaultInfo {
	const expanded = expandHome(vault.path);
	const abs = resolve(baseDir, expanded);
	return { ...vault, path: existsSync(abs) ? realpathSync(abs) : abs };
}

function findRepoLocalVault(cwd = process.cwd()): VaultInfo | undefined {
	let dir = resolve(cwd);
	while (true) {
		const configPath = join(dir, ".agent", "project.json");
		if (existsSync(configPath)) {
			try {
				const data = JSON.parse(readFileSync(configPath, "utf-8"));
				const docs = data?.docs;
				const obsidian = data?.obsidian?.vault ?? data?.obsidian;
				const candidate = docs?.kind === "obsidian-vault" ? docs : obsidian;
				const vaultPath = candidate?.path ?? candidate?.vaultPath;
				if (typeof vaultPath === "string") {
					return normalizeVaultInfo({ id: String(candidate?.vaultId ?? data?.project ?? "repo-vault"), path: vaultPath }, dir);
				}
			} catch {}
		}
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return undefined;
}

function findActiveVault(cwd = process.cwd()): VaultInfo | undefined {
	const repoVault = findRepoLocalVault(cwd);
	if (repoVault) return repoVault;
	const override = process.env.PI_OBSIDIAN_VAULT_ID;
	if (override) {
		const overridePath = process.env.PI_OBSIDIAN_VAULT_PATH;
		if (overridePath) return normalizeVaultInfo({ id: override, path: overridePath });
	}
	const cfg = obsidianConfigPath();
	if (!existsSync(cfg)) return undefined;
	try {
		const data = JSON.parse(readFileSync(cfg, "utf-8"));
		const vaults: Record<string, { path: string; ts?: number; open?: boolean }> = data.vaults ?? {};
		for (const [id, v] of Object.entries(vaults)) if (v.open) return normalizeVaultInfo({ id, path: v.path });
		const entries = Object.entries(vaults).sort((a, b) => (b[1].ts ?? 0) - (a[1].ts ?? 0));
		if (entries.length > 0) return normalizeVaultInfo({ id: entries[0][0], path: entries[0][1].path });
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

function splitHeadingPath(raw: string): string[] {
	return raw.split("#").map((part) => decodeURIComponent(part).trim()).filter(Boolean);
}
function parseNoteRef(path: string): NoteRef {
	const [notePath, ...headingParts] = path.split("#");
	const headingRaw = headingParts.join("#");
	const headingSearch = notePath === "" && headingRaw.startsWith("#");
	const headingPath = headingSearch ? [] : splitHeadingPath(headingRaw);
	return { path: notePath, heading: headingPath.at(-1), headingPath, headingSearch };
}
function isVaultRelative(path: string): boolean {
	const ref = parseNoteRef(path);
	if (!ref.path || ref.path.startsWith("/") || ref.path.startsWith("~") || path.includes("\0")) return false;
	if (/^[A-Za-z]:[\\/]/.test(ref.path) || ref.path.startsWith("\\\\")) return false;
	return !ref.path.split(/[\\/]+/).some((part) => part === "..");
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
	const abs = existsSync(resolve(cwd, expandHome(path))) ? realpathSync(resolve(cwd, expandHome(path))) : resolve(cwd, expandHome(path));
	return abs === root || abs.startsWith(root + "/");
}
function isMutatingBash(command: string): boolean {
	const withoutStderrRedirect = command.replace(/\s+\d+>&?\d+\s*/g, " ").replace(/\s+2>\S+/g, " ");
	return /\b(rm|mv|cp|touch|mkdir|rmdir|chmod|chown|truncate|tee|sed|perl|python|python3|node|bun|deno|ruby|ed|ex|vim|nvim|nano|echo|printf|cat)\b/i.test(withoutStderrRedirect) && /(^|\s)(>|>>|\|\s*tee\b|-i\b|--in-place\b|rm\b|mv\b|cp\b|touch\b|mkdir\b|rmdir\b|chmod\b|chown\b|truncate\b)/i.test(withoutStderrRedirect);
}
function shellCdVaultCwd(vault: VaultInfo, command: string, cwd = process.cwd()): string | undefined {
	const m = /(?:^|[;&|]{2}|;)\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/.exec(command);
	if (!m) return undefined;
	const target = m[1] ?? m[2] ?? m[3];
	if (!target || !isInsideVault(vault, target, cwd)) return undefined;
	return existsSync(resolve(cwd, expandHome(target))) ? realpathSync(resolve(cwd, expandHome(target))) : resolve(cwd, expandHome(target));
}
function commandTouchesVault(vault: VaultInfo, command: string, cwd = process.cwd()): boolean {
	const root = resolve(vault.path);
	if (command.includes(root) || command.includes(vault.path)) return true;
	const shellCwd = shellCdVaultCwd(vault, command, cwd);
	const quoted = [...command.matchAll(/(?:^|\s)(?:["'])([^"']+)(?:["'])/g)].map((m) => m[1]);
	const redirections = [...command.matchAll(/(?:>|>>)\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g)].map((m) => m[1] ?? m[2] ?? m[3]);
	const candidates = [...quoted, ...redirections];
	if (candidates.some((p) => isInsideVault(vault, p, cwd))) return true;
	return Boolean(shellCwd && candidates.some((p) => isVaultRelative(p) && isInsideVault(vault, p, shellCwd)));
}
function vaultLogKey(vault: VaultInfo): string {
	return `${vault.id}-${createHash("sha256").update(resolve(vault.path)).digest("hex").slice(0, 12)}`.replace(/[^A-Za-z0-9._-]/g, "_");
}
function logPath(vault: VaultInfo, fileName: "pi-mutations.jsonl" | "pi-usage.jsonl"): string {
	if (LOG_LOCATION === "vault") {
		const root = resolve(vault.path);
		const rel = fileName === "pi-mutations.jsonl" ? AUDIT_REL_PATH : USAGE_REL_PATH;
		const abs = resolve(root, rel);
		if (!abs.startsWith(root + "/")) throw new Error("Log path escapes vault.");
		return abs;
	}
	return join(USER_LOG_DIR, vaultLogKey(vault), fileName);
}
function displayLogPath(vault: VaultInfo, fileName: "pi-mutations.jsonl" | "pi-usage.jsonl"): string {
	return LOG_LOCATION === "vault"
		? (fileName === "pi-mutations.jsonl" ? AUDIT_REL_PATH : USAGE_REL_PATH)
		: `~/.pi/obsidian-axi/vaults/${vaultLogKey(vault)}/${fileName}`;
}
function auditPath(vault: VaultInfo): string {
	return logPath(vault, "pi-mutations.jsonl");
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
		logLocation: LOG_LOCATION,
		action: p.action,
		paths,
		outputPath: outPath,
		summary,
		dryRun: false,
	};
	appendFileSync(abs, `${JSON.stringify(record)}\n`, "utf-8");
}

type ToolResult = { content?: Array<{ type: string; text?: string }>; details?: unknown };
type UsageRecord = Record<string, any>;
type UsageCallState = { vault?: VaultInfo; startMs: number; sequence: number; followedSuggestionIds: string[] };
type PendingSuggestion = {
	suggestionId: string;
	suggestionKey: string;
	sourceTool: string;
	sourceToolCallId: string;
	rank: number;
	text: string;
	suggestedTool?: string;
	suggestedKind?: string;
	suggestedAction?: string;
	suggestedMode?: string;
	suggestedPath?: string;
	suggestedTopic?: string;
	suggestedQuery?: string;
	suggestedMarker?: string;
	emittedAt: number;
	emittedSequence: number;
	followed?: boolean;
};
type RecentCall = {
	toolName: string;
	toolCallId: string;
	sequence: number;
	timestamp: number;
	success: boolean;
	kind?: string;
	action?: string;
	mode?: string;
	path?: string;
	to?: string;
	heading?: string;
	dryRun?: boolean;
	changed?: boolean;
};
type PathTouch = { operation: string; path: string; role: string; namespace: string; pathKind: "note" | "folder" | "other" };

let usageToolSequence = 0;
let pathTouchSequence = 0;
let pendingSuggestions: PendingSuggestion[] = [];
let recentObsidianCalls: RecentCall[] = [];

function usagePath(vault: VaultInfo): string { return logPath(vault, "pi-usage.jsonl"); }
function shortHash(text: string): string { return createHash("sha256").update(text).digest("hex").slice(0, 12); }
function lineCount(text: string): number { return text ? text.split(/\r?\n/).length : 0; }
function stringStats(text: string, previewChars = 240): Record<string, unknown> {
	return { chars: text.length, lines: lineCount(text), words: wordCount(text), sha256: shortHash(text), preview: text.slice(0, previewChars) };
}
function rotateJsonlIfNeeded(abs: string): void {
	if (!existsSync(abs)) return;
	if (statSync(abs).size < USAGE_ROTATE_BYTES) return;
	const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
	renameSync(abs, abs.replace(/\.jsonl$/i, `-${stamp}.jsonl`));
}
function callValue(fn: unknown, thisArg: unknown): unknown {
	if (typeof fn !== "function") return undefined;
	try { return fn.call(thisArg); } catch { return undefined; }
}
function sessionTurnInfo(ctx: any): { turnIndex?: number; turnKey?: string } {
	const branch = callValue(ctx?.sessionManager?.getBranch, ctx?.sessionManager);
	if (!Array.isArray(branch)) return {};
	let turnIndex = 0;
	let turnKey: string | undefined;
	for (const entry of branch) {
		if (!isRecord(entry)) continue;
		const message = entry.message;
		if (!isRecord(message) || message.role !== "user") continue;
		turnIndex++;
		const id = entry.id ?? entry.entryId ?? message.id ?? message.entryId;
		turnKey = typeof id === "string" || typeof id === "number" ? String(id) : `turn-${turnIndex}`;
	}
	return turnIndex > 0 ? { turnIndex, turnKey } : {};
}
function appendUsageRecord(vault: VaultInfo | undefined, ctx: any, type: string, body: Record<string, unknown>): void {
	if (!vault) return;
	try {
		const abs = usagePath(vault);
		mkdirSync(dirname(abs), { recursive: true });
		rotateJsonlIfNeeded(abs);
		const now = Date.now();
		const turn = sessionTurnInfo(ctx);
		const record = {
			version: 1,
			type,
			timestamp: now,
			timestampIso: new Date(now).toISOString(),
			vaultId: vault.id,
			vaultRoot: vault.path,
			logLocation: LOG_LOCATION,
			sessionFile: callString(ctx?.sessionManager?.getSessionFile, ctx?.sessionManager),
			sessionName: callString(ctx?.getSessionName, ctx) ?? callString(ctx?.sessionManager?.getSessionName, ctx?.sessionManager),
			leafEntryId: callString(ctx?.sessionManager?.getLeafId, ctx?.sessionManager),
			turnIndex: turn.turnIndex,
			turnKey: turn.turnKey,
			...body,
		};
		appendFileSync(abs, `${JSON.stringify(record)}\n`, "utf-8");
	} catch {}
}
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function compactValue(value: unknown): unknown {
	if (typeof value === "string") return value.length > 240 ? stringStats(value) : value;
	if (Array.isArray(value)) return { count: value.length };
	if (isRecord(value)) return { keys: Object.keys(value).slice(0, 20) };
	return value;
}
function summarizeParams(toolName: string, params: unknown): Record<string, unknown> {
	if (!isRecord(params)) return {};
	const summary: Record<string, unknown> = { toolName };
	for (const key of ["kind", "action", "mode", "path", "to", "heading", "marker", "namespace", "folder", "query", "topic", "property", "line", "status", "limit", "maxChars", "full", "dryRun", "confirm", "createIfMissing", "includeSubsections", "beforeLines", "afterLines"] as const) {
		const value = params[key];
		if (value !== undefined) summary[key] = compactValue(value);
	}
	for (const key of ["content", "command"] as const) {
		const value = params[key];
		if (typeof value === "string") summary[`${key}Stats`] = stringStats(value, key === "command" ? 500 : 300);
	}
	return summary;
}
function cleanPathCandidate(candidate: string): string {
	return candidate.trim().replace(/^path=/, "").replace(/^file=/, "").replace(/^['\"]|['\"]$/g, "").replace(/[,:;)]$/g, "").replace(/^[(]/g, "");
}
function vaultRelativeFromAny(vault: VaultInfo, candidate: string, cwd: string, assumeVaultRelative = false): string | undefined {
	const cleaned = cleanPathCandidate(candidate);
	if (!cleaned || cleaned === "." || cleaned === "-") return undefined;
	if (assumeVaultRelative && isVaultRelative(cleaned)) return parseNoteRef(cleaned).path;
	const root = resolve(vault.path);
	const expanded = cleaned.replace(/^~(?=$|\/)/, homedir());
	const abs = resolve(cwd, expanded);
	if (abs === root) return ".";
	if (abs.startsWith(root + "/")) return relative(root, abs);
	if (isVaultRelative(cleaned)) {
		const vaultAbs = resolve(root, cleaned);
		if (vaultAbs === root || vaultAbs.startsWith(root + "/")) return cleaned;
	}
	return undefined;
}
function classifyVaultPath(vault: VaultInfo, path: string): PathTouch["pathKind"] {
	if (/\.md$/i.test(path)) return "note";
	try {
		const abs = vaultFile(vault, path);
		if (existsSync(abs) && statSync(abs).isDirectory()) return "folder";
	} catch {}
	return "other";
}
function commandPathCandidates(command: string): string[] {
	const redirections = [...command.matchAll(/(?:>|>>)\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g)].map((m) => m[1] ?? m[2] ?? m[3]);
	const tokens = command.split(/\s+/).map(cleanPathCandidate).filter(Boolean).filter((token) => !token.startsWith("-") && !/[|&;<>{}]/.test(token) && (token.startsWith("/") || token.startsWith("~") || token.includes("/") || /\.md$/i.test(token)));
	return [...new Set([...redirections, ...tokens])];
}
function addTouch(touches: PathTouch[], vault: VaultInfo, path: string | undefined, operation: string, role: string): void {
	if (!path || path === ".") return;
	touches.push({ operation, path, role, namespace: namespaceOf(path), pathKind: classifyVaultPath(vault, path) });
}
function pathTouchesForToolCall(vault: VaultInfo, toolName: string, input: unknown, cwd: string): PathTouch[] {
	if (!isRecord(input)) return [];
	const touches: PathTouch[] = [];
	const path = typeof input.path === "string" ? input.path : undefined;
	const to = typeof input.to === "string" ? input.to : undefined;
	const folder = typeof input.folder === "string" ? input.folder : undefined;
	const action = typeof input.action === "string" ? input.action : undefined;
	const dryRun = input.dryRun === true;
	if (toolName.startsWith("obsidian_")) {
		if (toolName === "obsidian_read") addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd, true), "read", "source");
		else if (toolName === "obsidian_write") {
			const op = dryRun ? "dry_run_write" : "write";
			addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd, true), op, action === "rename" || action === "move" || action === "extract_section" ? "source" : "target");
			addTouch(touches, vault, vaultRelativeFromAny(vault, to ?? "", cwd, true), op, "destination");
		} else if (toolName === "obsidian_report") addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd, true), "report_read", "source");
		else if (toolName === "obsidian_query") {
			addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd, true), "query_read", "source");
			addTouch(touches, vault, vaultRelativeFromAny(vault, folder ?? "", cwd, true), "query_read", "folder");
		}
		return touches;
	}
	if (toolName === "read") addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd), "read", "source");
	else if (toolName === "write" || toolName === "edit") addTouch(touches, vault, vaultRelativeFromAny(vault, path ?? "", cwd), "write", "target");
	else if (toolName === "bash") {
		const command = typeof input.command === "string" ? input.command : "";
		const op = isMutatingBash(command) ? "shell_write" : "shell_read";
		for (const candidate of commandPathCandidates(command)) addTouch(touches, vault, vaultRelativeFromAny(vault, candidate, cwd), op, "command_arg");
	}
	return touches;
}
function recordPathTouchesForToolCall(vault: VaultInfo, ctx: any, toolName: string, input: unknown, cwd: string, toolCallId?: string): void {
	const touches = pathTouchesForToolCall(vault, toolName, input, cwd);
	if (!touches.length) return;
	const sequence = ++pathTouchSequence;
	const inputSummary = summarizeParams(toolName, input);
	touches.forEach((touch, index) => appendUsageRecord(vault, ctx, "path_touch", { toolName, toolCallId, pathSequence: sequence, pathIndex: index + 1, pathTouchCount: touches.length, ...touch, input: inputSummary }));
}
function summarizeDetails(details: unknown): Record<string, unknown> {
	if (!isRecord(details)) return {};
	const out: Record<string, unknown> = { keys: Object.keys(details).sort() };
	for (const [key, value] of Object.entries(details)) {
		if (key === "mutationPreview" && isRecord(value)) {
			out[key] = { title: typeof value.title === "string" ? value.title : undefined, content: typeof value.content === "string" ? stringStats(value.content, 300) : undefined };
		} else if (typeof value === "string" && ["raw", "backlinks", "tasks", "unresolved", "preview"].includes(key)) {
			out[key] = stringStats(value, 300);
		} else if (Array.isArray(value)) {
			out[key] = { count: value.length };
		} else if (isRecord(value)) {
			out[key] = { keys: Object.keys(value).slice(0, 20) };
		} else if (["string", "number", "boolean"].includes(typeof value) || value === null) {
			out[key] = value;
		}
	}
	return out;
}
function extractNextSuggestionTexts(output: string): string[] {
	const lines = output.split(/\r?\n/);
	const suggestions: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		if (!/^next\[\d+\]:\s*$/.test(lines[i].trim())) continue;
		for (let j = i + 1; j < lines.length; j++) {
			const line = lines[j];
			if (/^\s{2,}\S/.test(line)) suggestions.push(line.trim());
			else if (line.trim()) break;
		}
	}
	return suggestions;
}
function fieldFromSuggestion(body: string, key: string): string | undefined {
	return new RegExp(`${key}\\s*:\\s*"([^"]*)"`).exec(body)?.[1];
}
function parseSuggestion(text: string): Omit<PendingSuggestion, "suggestionId" | "suggestionKey" | "sourceTool" | "sourceToolCallId" | "rank" | "emittedAt" | "emittedSequence"> {
	const m = /^([A-Za-z_]\w*)\(\{([\s\S]*)\}\)$/.exec(text.trim());
	if (!m) return { text };
	const body = m[2];
	return {
		text,
		suggestedTool: m[1],
		suggestedKind: fieldFromSuggestion(body, "kind"),
		suggestedAction: fieldFromSuggestion(body, "action"),
		suggestedMode: fieldFromSuggestion(body, "mode"),
		suggestedPath: fieldFromSuggestion(body, "path"),
		suggestedTopic: fieldFromSuggestion(body, "topic"),
		suggestedQuery: fieldFromSuggestion(body, "query"),
		suggestedMarker: fieldFromSuggestion(body, "marker"),
	};
}
function suggestionKey(s: Pick<PendingSuggestion, "suggestedTool" | "suggestedKind" | "suggestedAction" | "suggestedMode" | "suggestedPath" | "suggestedTopic" | "suggestedQuery" | "suggestedMarker" | "text">): string {
	return [s.suggestedTool ?? "unknown", s.suggestedKind ?? s.suggestedAction ?? s.suggestedMode ?? "call", s.suggestedPath ?? s.suggestedTopic ?? s.suggestedQuery ?? s.suggestedMarker ?? shortHash(s.text)].join(":");
}
function suggestedValueMatches(expected: string | undefined, actual: unknown): boolean {
	if (expected === undefined || expected.includes("<")) return true;
	return String(actual ?? "") === expected;
}
function suggestionMatchesCall(s: PendingSuggestion, toolName: string, params: unknown): boolean {
	if (s.suggestedTool !== toolName || !isRecord(params)) return false;
	return suggestedValueMatches(s.suggestedKind, params.kind) && suggestedValueMatches(s.suggestedAction, params.action) && suggestedValueMatches(s.suggestedMode, params.mode) && suggestedValueMatches(s.suggestedPath, params.path) && suggestedValueMatches(s.suggestedTopic, params.topic) && suggestedValueMatches(s.suggestedQuery, params.query) && suggestedValueMatches(s.suggestedMarker, params.marker);
}
function expirePendingSuggestions(vault: VaultInfo | undefined, ctx: any, sequence: number, now: number): void {
	const kept: PendingSuggestion[] = [];
	for (const s of pendingSuggestions) {
		if (s.followed) continue;
		const expired = sequence - s.emittedSequence > USAGE_SUGGESTION_EXPIRE_CALLS || now - s.emittedAt > USAGE_SUGGESTION_EXPIRE_MS;
		if (expired) appendUsageRecord(vault, ctx, "suggestion_expired", { suggestionId: s.suggestionId, suggestionKey: s.suggestionKey, sourceTool: s.sourceTool, sourceToolCallId: s.sourceToolCallId, rank: s.rank, suggestedTool: s.suggestedTool, suggestedKind: s.suggestedKind, suggestedAction: s.suggestedAction, suggestedMode: s.suggestedMode, suggestedPath: s.suggestedPath, ageMs: now - s.emittedAt, callDistance: sequence - s.emittedSequence });
		else kept.push(s);
	}
	pendingSuggestions = kept;
}
function beginUsageToolCall(toolName: string, toolCallId: string, params: unknown, ctx: any): UsageCallState {
	const now = Date.now();
	const sequence = ++usageToolSequence;
	const vault = findActiveVault(ctx?.cwd ?? process.cwd());
	expirePendingSuggestions(vault, ctx, sequence, now);
	const match = pendingSuggestions.filter((s) => !s.followed && suggestionMatchesCall(s, toolName, params)).at(-1);
	const followedSuggestionIds: string[] = [];
	if (match) {
		match.followed = true;
		followedSuggestionIds.push(match.suggestionId);
		appendUsageRecord(vault, ctx, "suggestion_followed", { suggestionId: match.suggestionId, suggestionKey: match.suggestionKey, sourceTool: match.sourceTool, sourceToolCallId: match.sourceToolCallId, followTool: toolName, followToolCallId: toolCallId, rank: match.rank, latencyMs: now - match.emittedAt, callDistance: sequence - match.emittedSequence, input: summarizeParams(toolName, params) });
		pendingSuggestions = pendingSuggestions.filter((s) => s !== match);
	}
	return { vault, startMs: now, sequence, followedSuggestionIds };
}
function errorCategory(message: string): string {
	if (/safe vault-relative|escapes/i.test(message)) return "unsafe_path";
	if (/requires confirm/i.test(message)) return "confirmation_required";
	if (/not found/i.test(message)) return "not_found";
	if (/Destination already exists/i.test(message)) return "destination_exists";
	if (/requires /i.test(message)) return "missing_required_parameter";
	return "other";
}
function resultUsageSummary(result: ToolResult): Record<string, unknown> {
	const output = textPart(result);
	return { output: stringStats(output, 500), nextCount: extractNextSuggestionTexts(output).length, details: summarizeDetails(result.details) };
}
function currentCallFromResult(toolName: string, toolCallId: string, sequence: number, params: unknown, result: ToolResult): RecentCall {
	const p = isRecord(params) ? params : {};
	const d = isRecord(result.details) ? result.details : {};
	const stringField = (key: string, source: Record<string, unknown>) => typeof source[key] === "string" ? source[key] : undefined;
	const boolField = (key: string, source: Record<string, unknown>) => typeof source[key] === "boolean" ? source[key] : undefined;
	return { toolName, toolCallId, sequence, timestamp: Date.now(), success: true, kind: stringField("kind", p), action: stringField("action", p), mode: stringField("mode", p), path: stringField("path", d) ?? stringField("path", p), to: stringField("to", p), heading: stringField("heading", p), dryRun: boolField("dryRun", p) ?? boolField("dryRun", d), changed: boolField("changed", d) };
}
function sameMutationShape(a: RecentCall, b: RecentCall): boolean {
	return a.action === b.action && a.path === b.path && (a.to ?? "") === (b.to ?? "") && (a.heading ?? "") === (b.heading ?? "");
}
function findRecent(predicate: (call: RecentCall) => boolean): RecentCall | undefined {
	for (let i = recentObsidianCalls.length - 1; i >= 0; i--) if (predicate(recentObsidianCalls[i])) return recentObsidianCalls[i];
	return undefined;
}
function recordWorkflowTransitions(vault: VaultInfo | undefined, ctx: any, current: RecentCall): void {
	const emit = (transition: string, previous: RecentCall) => appendUsageRecord(vault, ctx, "workflow_transition", { transition, previousTool: previous.toolName, previousToolCallId: previous.toolCallId, currentTool: current.toolName, currentToolCallId: current.toolCallId, path: current.path, action: current.action, kind: current.kind, latencyMs: current.timestamp - previous.timestamp, callDistance: current.sequence - previous.sequence });
	if (current.toolName === "obsidian_write" && !current.dryRun) {
		const dryRun = findRecent((c) => c.toolName === "obsidian_write" && c.dryRun === true && sameMutationShape(c, current));
		if (dryRun) emit("dry_run_to_write", dryRun);
		const impact = findRecent((c) => c.toolName === "obsidian_report" && c.kind === "impact" && c.path === current.path);
		if (impact) emit("impact_report_to_write", impact);
		const context = findRecent((c) => c.toolName === "obsidian_report" && c.kind === "page_context" && c.path === current.path);
		if (context) emit("page_context_to_write", context);
	}
	if (current.toolName === "obsidian_report" && (current.kind === "post_write_summary" || current.kind === "page_context")) {
		const write = findRecent((c) => c.toolName === "obsidian_write" && c.path === current.path && c.dryRun !== true);
		if (write) emit(`write_to_${current.kind}`, write);
	}
	if (current.toolName === "obsidian_read" && current.mode === "section") {
		const sections = findRecent((c) => c.toolName === "obsidian_read" && c.mode === "sections" && c.path === current.path);
		if (sections) emit("sections_to_section_read", sections);
	}
}
function recordToolCompletion(toolName: string, toolCallId: string, params: unknown, ctx: any, state: UsageCallState, result: ToolResult): void {
	const now = Date.now();
	const output = textPart(result);
	const suggestions = extractNextSuggestionTexts(output);
	appendUsageRecord(state.vault, ctx, "tool_call", { toolName, toolCallId, sequence: state.sequence, durationMs: now - state.startMs, success: true, input: summarizeParams(toolName, params), result: resultUsageSummary(result), followedSuggestionIds: state.followedSuggestionIds });
	suggestions.forEach((text, index) => {
		const parsed = parseSuggestion(text);
		const id = `${toolCallId}:${index + 1}:${shortHash(text)}`;
		const pending: PendingSuggestion = { ...parsed, suggestionId: id, suggestionKey: suggestionKey(parsed), sourceTool: toolName, sourceToolCallId: toolCallId, rank: index + 1, emittedAt: now, emittedSequence: state.sequence };
		pendingSuggestions.push(pending);
		appendUsageRecord(state.vault, ctx, "suggestion_emitted", { suggestionId: pending.suggestionId, suggestionKey: pending.suggestionKey, sourceTool: toolName, sourceToolCallId: toolCallId, rank: pending.rank, text: pending.text, suggestedTool: pending.suggestedTool, suggestedKind: pending.suggestedKind, suggestedAction: pending.suggestedAction, suggestedMode: pending.suggestedMode, suggestedPath: pending.suggestedPath, suggestedTopic: pending.suggestedTopic, suggestedQuery: pending.suggestedQuery, suggestedMarker: pending.suggestedMarker });
	});
	if (pendingSuggestions.length > USAGE_MAX_PENDING_SUGGESTIONS) pendingSuggestions = pendingSuggestions.slice(-USAGE_MAX_PENDING_SUGGESTIONS);
	const current = currentCallFromResult(toolName, toolCallId, state.sequence, params, result);
	recordWorkflowTransitions(state.vault, ctx, current);
	recentObsidianCalls.push(current);
	if (recentObsidianCalls.length > USAGE_MAX_RECENT_CALLS) recentObsidianCalls = recentObsidianCalls.slice(-USAGE_MAX_RECENT_CALLS);
}
function recordToolError(toolName: string, toolCallId: string, params: unknown, ctx: any, state: UsageCallState, error: unknown): void {
	const message = error instanceof Error ? error.message : String(error);
	appendUsageRecord(state.vault, ctx, "tool_call_error", { toolName, toolCallId, sequence: state.sequence, durationMs: Date.now() - state.startMs, success: false, input: summarizeParams(toolName, params), error: { message, category: errorCategory(message) }, followedSuggestionIds: state.followedSuggestionIds });
}
function instrumentTool<P>(toolName: string, execute: (toolCallId: string, params: P, signal: unknown, onUpdate: unknown, ctx: any) => Promise<any> | any) {
	return async (toolCallId: string, params: P, signal: unknown, onUpdate: unknown, ctx: any) => {
		const state = beginUsageToolCall(toolName, toolCallId, params, ctx);
		try {
			const result = await execute(toolCallId, params, signal, onUpdate, ctx);
			recordToolCompletion(toolName, toolCallId, params, ctx, state, result as ToolResult);
			return result;
		} catch (error) {
			recordToolError(toolName, toolCallId, params, ctx, state, error);
			throw error;
		}
	};
}
function readUsageRecords(vault: VaultInfo, maxRecords = 20_000): UsageRecord[] {
	const abs = usagePath(vault);
	if (!existsSync(abs)) return [];
	const lines = readFileSync(abs, "utf-8").split(/\r?\n/).filter(Boolean).slice(-maxRecords);
	const records: UsageRecord[] = [];
	for (const line of lines) {
		try {
			const parsed = JSON.parse(line);
			if (isRecord(parsed)) records.push(parsed);
		} catch {}
	}
	return records;
}
function inputString(record: UsageRecord, key: string): string | undefined {
	const input = record.input;
	return isRecord(input) && typeof input[key] === "string" ? input[key] : undefined;
}
function countBy(records: UsageRecord[], keyFn: (record: UsageRecord) => string | undefined): Map<string, number> {
	const counts = new Map<string, number>();
	for (const record of records) {
		const key = keyFn(record);
		if (!key) continue;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}
function formatCounts(name: string, counts: Map<string, number>, limit: number): string[] {
	const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
	return [`${name}[${rows.length}]{name,count}:`, ...(rows.length ? rows.map(([key, count]) => `  ${key},${count}`) : ["  0 results"])];
}
function numericValues(records: UsageRecord[], key: string): number[] {
	return records.map((r) => Number(r[key])).filter((n) => Number.isFinite(n));
}
function average(nums: number[]): number { return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 0; }
function percentile(nums: number[], p: number): number {
	if (!nums.length) return 0;
	const sorted = [...nums].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}
function formatUsageStats(vault: VaultInfo, limit: number): { text: string; details: Record<string, unknown> } {
	const records = readUsageRecords(vault);
	const calls = records.filter((r) => r.type === "tool_call");
	const errors = records.filter((r) => r.type === "tool_call_error");
	const emitted = records.filter((r) => r.type === "suggestion_emitted");
	const followed = records.filter((r) => r.type === "suggestion_followed");
	const blocked = records.filter((r) => r.type === "protected_tool_blocked");
	const transitions = records.filter((r) => r.type === "workflow_transition");
	const pathTouches = records.filter((r) => r.type === "path_touch");
	const durations = numericValues(calls, "durationMs");
	const text = [`usage_stats:`, `  usage_log: ${displayLogPath(vault, "pi-usage.jsonl")}`, `  records_loaded: ${records.length}`, `  completed_tool_calls: ${calls.length}`, `  tool_errors: ${errors.length}`, `  avg_duration_ms: ${average(durations)}`, `  p95_duration_ms: ${percentile(durations, 0.95)}`, `  suggestions_emitted: ${emitted.length}`, `  suggestions_followed: ${followed.length}`, `  suggestion_follow_rate: ${emitted.length ? (followed.length / emitted.length).toFixed(2) : "0.00"}`, `  protected_blocks: ${blocked.length}`, `  workflow_transitions: ${transitions.length}`, `  path_touches: ${pathTouches.length}`, ...formatCounts("tools", countBy(calls, (r) => typeof r.toolName === "string" ? r.toolName : undefined), limit), ...formatCounts("write_actions", countBy(calls, (r) => r.toolName === "obsidian_write" ? inputString(r, "action") : undefined), limit), ...formatCounts("report_kinds", countBy(calls, (r) => r.toolName === "obsidian_report" ? inputString(r, "kind") : undefined), limit), ...formatCounts("query_kinds", countBy(calls, (r) => r.toolName === "obsidian_query" ? inputString(r, "kind") : undefined), limit), ...formatCounts("read_modes", countBy(calls, (r) => r.toolName === "obsidian_read" ? inputString(r, "mode") ?? "full" : undefined), limit), ...formatCounts("workflow_transition_counts", countBy(transitions, (r) => typeof r.transition === "string" ? r.transition : undefined), limit)].join("\n");
	return { text, details: { records: records.length, calls: calls.length, errors: errors.length, suggestionsEmitted: emitted.length, suggestionsFollowed: followed.length, blocked: blocked.length, transitions: transitions.length, pathTouches: pathTouches.length } };
}
function formatSuggestionStats(vault: VaultInfo, limit: number): { text: string; details: Record<string, unknown> } {
	const records = readUsageRecords(vault);
	const emitted = records.filter((r) => r.type === "suggestion_emitted");
	const followed = records.filter((r) => r.type === "suggestion_followed");
	const expired = records.filter((r) => r.type === "suggestion_expired");
	const keys = new Set<string>([...emitted, ...followed, ...expired].map((r) => typeof r.suggestionKey === "string" ? r.suggestionKey : "unknown"));
	const rows = [...keys].map((key) => {
		const e = emitted.filter((r) => r.suggestionKey === key).length;
		const f = followed.filter((r) => r.suggestionKey === key).length;
		const x = expired.filter((r) => r.suggestionKey === key).length;
		const latencies = numericValues(followed.filter((r) => r.suggestionKey === key), "latencyMs");
		return { key, emitted: e, followed: f, expired: x, followRate: e ? f / e : 0, avgLatency: average(latencies) };
	}).sort((a, b) => b.emitted - a.emitted || b.followRate - a.followRate || a.key.localeCompare(b.key)).slice(0, limit);
	const text = [`suggestion_stats:`, `  usage_log: ${displayLogPath(vault, "pi-usage.jsonl")}`, `  emitted: ${emitted.length}`, `  followed: ${followed.length}`, `  expired: ${expired.length}`, `suggestions[${rows.length}]{key,emitted,followed,expired,follow_rate,avg_latency_ms}:`, ...(rows.length ? rows.map((r) => `  ${r.key},${r.emitted},${r.followed},${r.expired},${r.followRate.toFixed(2)},${r.avgLatency}`) : ["  0 results"]), ...formatCounts("source_tools", countBy(emitted, (r) => typeof r.sourceTool === "string" ? r.sourceTool : undefined), limit), ...formatCounts("follow_tools", countBy(followed, (r) => typeof r.followTool === "string" ? r.followTool : undefined), limit)].join("\n");
	return { text, details: { emitted: emitted.length, followed: followed.length, expired: expired.length, rows } };
}
function formatSafetyStats(vault: VaultInfo, limit: number): { text: string; details: Record<string, unknown> } {
	const records = readUsageRecords(vault);
	const blocked = records.filter((r) => r.type === "protected_tool_blocked");
	const errors = records.filter((r) => r.type === "tool_call_error");
	const writeErrors = errors.filter((r) => r.toolName === "obsidian_write");
	const recentBlocks = blocked.slice(-limit);
	const text = [`safety_stats:`, `  usage_log: ${displayLogPath(vault, "pi-usage.jsonl")}`, `  protected_blocks: ${blocked.length}`, `  obsidian_write_errors: ${writeErrors.length}`, `  total_tool_errors: ${errors.length}`, ...formatCounts("blocked_tools", countBy(blocked, (r) => typeof r.toolName === "string" ? r.toolName : undefined), limit), ...formatCounts("error_categories", countBy(errors, (r) => isRecord(r.error) && typeof r.error.category === "string" ? r.error.category : undefined), limit), `recent_blocks[${recentBlocks.length}]{tool,reason}:`, ...(recentBlocks.length ? recentBlocks.map((r) => `  ${r.toolName ?? "?"},${String(r.reason ?? "").replaceAll("\n", " ").slice(0, 160)}`) : ["  0 results"])].join("\n");
	return { text, details: { blocked: blocked.length, writeErrors: writeErrors.length, errors: errors.length } };
}
function recordString(record: UsageRecord, key: string): string | undefined { return typeof record[key] === "string" ? record[key] : undefined; }
function recordNumber(record: UsageRecord, key: string): number | undefined { const n = Number(record[key]); return Number.isFinite(n) ? n : undefined; }
function turnKeyForRecord(record: UsageRecord): string { return recordString(record, "turnKey") ?? (recordNumber(record, "turnIndex") !== undefined ? `turn-${recordNumber(record, "turnIndex")}` : "session"); }
function isReadLikeOperation(operation: string): boolean { return operation.includes("read") || operation === "report_read" || operation === "query_read"; }
function isWriteLikeOperation(operation: string): boolean { return operation.includes("write"); }
function formatPathTrajectoryStats(vault: VaultInfo, limit: number): { text: string; details: Record<string, unknown> } {
	const records = readUsageRecords(vault).filter((r) => r.type === "path_touch" && typeof r.path === "string");
	const touches = records.sort((a, b) => (recordNumber(a, "timestamp") ?? 0) - (recordNumber(b, "timestamp") ?? 0) || (recordNumber(a, "pathSequence") ?? 0) - (recordNumber(b, "pathSequence") ?? 0) || (recordNumber(a, "pathIndex") ?? 0) - (recordNumber(b, "pathIndex") ?? 0));
	const uniquePaths = new Set(touches.map((r) => recordString(r, "path") ?? ""));
	const turnMap = new Map<string, UsageRecord[]>();
	for (const r of touches) {
		const key = `${recordString(r, "sessionFile") ?? "session"}:${turnKeyForRecord(r)}`;
		turnMap.set(key, [...(turnMap.get(key) ?? []), r]);
	}
	let writeLike = 0;
	let readLike = 0;
	let writesAfterPriorRead = 0;
	let coldWrites = 0;
	const seenRead = new Set<string>();
	for (const r of touches) {
		const operation = recordString(r, "operation") ?? "unknown";
		const path = recordString(r, "path") ?? "";
		const turn = `${recordString(r, "sessionFile") ?? "session"}:${turnKeyForRecord(r)}`;
		const key = `${turn}:${path}`;
		if (isReadLikeOperation(operation)) { readLike++; seenRead.add(key); }
		if (isWriteLikeOperation(operation)) { writeLike++; if (seenRead.has(key)) writesAfterPriorRead++; else coldWrites++; }
	}
	const transitionCounts = new Map<string, number>();
	for (const turnTouches of turnMap.values()) {
		for (let i = 1; i < turnTouches.length; i++) {
			const prev = recordString(turnTouches[i - 1], "path");
			const cur = recordString(turnTouches[i], "path");
			if (!prev || !cur) continue;
			const key = `${prev} -> ${cur}`;
			transitionCounts.set(key, (transitionCounts.get(key) ?? 0) + 1);
		}
	}
	const turnRows = [...turnMap.entries()].map(([key, rows]) => {
		const paths = rows.map((r) => recordString(r, "path") ?? "").filter(Boolean);
		const namespaces = new Set(rows.map((r) => recordString(r, "namespace") ?? "").filter(Boolean));
		const writes = rows.filter((r) => isWriteLikeOperation(recordString(r, "operation") ?? "")).length;
		return { key, touches: rows.length, uniquePaths: new Set(paths).size, namespaces: namespaces.size, writes, first: paths[0] ?? "-", last: paths.at(-1) ?? "-" };
	}).sort((a, b) => b.touches - a.touches || b.uniquePaths - a.uniquePaths).slice(0, limit);
	const revisitRate = touches.length ? ((touches.length - uniquePaths.size) / touches.length).toFixed(2) : "0.00";
	const avgPathsPerTurn = turnMap.size ? (touches.length / turnMap.size).toFixed(1) : "0.0";
	const text = [`path_trajectory_stats:`, `  usage_log: ${displayLogPath(vault, "pi-usage.jsonl")}`, `  path_touches: ${touches.length}`, `  unique_paths: ${uniquePaths.size}`, `  turns: ${turnMap.size}`, `  avg_touches_per_turn: ${avgPathsPerTurn}`, `  revisit_rate: ${revisitRate}`, `  read_like_touches: ${readLike}`, `  write_like_touches: ${writeLike}`, `  writes_after_prior_read_same_turn: ${writesAfterPriorRead}`, `  cold_writes_same_turn: ${coldWrites}`, ...formatCounts("operations", countBy(touches, (r) => recordString(r, "operation")), limit), ...formatCounts("top_paths", countBy(touches, (r) => recordString(r, "path")), limit), ...formatCounts("namespaces", countBy(touches, (r) => recordString(r, "namespace")), limit), ...formatCounts("path_transitions", transitionCounts, limit), `turns[${turnRows.length}]{turn,touches,unique_paths,namespaces,writes,first,last}:`, ...(turnRows.length ? turnRows.map((r) => `  ${r.key},${r.touches},${r.uniquePaths},${r.namespaces},${r.writes},${r.first},${r.last}`) : ["  0 results"])].join("\n");
	return { text, details: { touches: touches.length, uniquePaths: uniquePaths.size, turns: turnMap.size, readLike, writeLike, writesAfterPriorRead, coldWrites, turnRows } };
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
function headingPathFor(headings: Heading[], heading: Heading): string[] {
	const ancestors: Heading[] = [];
	for (let i = headings.findIndex((h) => h.line === heading.line) - 1; i >= 0; i--) {
		const h = headings[i];
		if (h.level < heading.level && !ancestors.some((a) => a.level <= h.level)) ancestors.unshift(h);
	}
	return [...ancestors.map((h) => h.title), heading.title];
}
function findHeadingPath(headings: Heading[], headingPath: string[]): Heading | undefined {
	if (headingPath.length === 0) return undefined;
	const norm = (s: string) => s.toLowerCase();
	const candidates = headings.filter((h) => norm(h.title) === norm(headingPath.at(-1) ?? ""));
	for (const candidate of candidates) {
		const actual = headingPathFor(headings, candidate).slice(-headingPath.length).map(norm);
		if (actual.join("#") === headingPath.map(norm).join("#")) return candidate;
	}
	return headingPath.length === 1 ? findHeading(headings, headingPath[0]) : undefined;
}
function wordCount(text: string): number { return (text.match(/\b\S+\b/g) ?? []).length; }
function wikilinks(text: string): string[] { return [...text.matchAll(/(?<!!)\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => m[1]); }
function wikilinkRefs(text: string): Array<{ target?: string; heading?: string; headingPath: string[]; headingSearch?: boolean; line: number }> {
	const refs: Array<{ target?: string; heading?: string; headingPath: string[]; headingSearch?: boolean; line: number }> = [];
	const lines = text.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		for (const m of lines[i].matchAll(/(?<!!)\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g)) {
			const ref = parseNoteRef(m[1]);
			refs.push({ target: ref.path || undefined, heading: ref.heading, headingPath: ref.headingPath, headingSearch: ref.headingSearch, line: i + 1 });
		}
	}
	return refs;
}
function resolveLinkPath(vault: VaultInfo, target: string): string | undefined {
	const normalized = target.endsWith(".md") ? target : `${target}.md`;
	if (isVaultRelative(normalized) && existsSync(vaultFile(vault, normalized))) return normalized;
	return listMarkdown(vault).find((path) => path.replace(/\.md$/i, "") === target || linkTargetName(path) === target);
}
function headingLinkIssuesFromPage(vault: VaultInfo, path: string, text: string): HeadingLinkIssue[] {
	const issues: HeadingLinkIssue[] = [];
	for (const ref of wikilinkRefs(text)) {
		if (ref.headingSearch) { issues.push({ path, line: ref.line, target: ref.target ?? "", heading: ref.heading, headingPath: ref.headingPath, issue: "heading_search" }); continue; }
		const linkPath = ref.target ? resolveLinkPath(vault, ref.target) : path;
		if (!linkPath) { issues.push({ path, line: ref.line, target: ref.target ?? "", heading: ref.heading, headingPath: ref.headingPath, issue: "missing_page" }); continue; }
		if (ref.headingPath.length && !findHeadingPath(parseHeadings(readVaultMarkdown(vault, linkPath)), ref.headingPath)) issues.push({ path, line: ref.line, target: ref.target ?? path, heading: ref.heading, headingPath: ref.headingPath, issue: "missing_heading" });
	}
	return issues;
}
function canonicalNoteLinkPath(path: string): string { return path.replace(/\.md$/i, ""); }
function canonicalHeadingLink(path: string, headings: Heading[], heading: Heading): string {
	let hp = headingPathFor(headings, heading);
	if (hp.length > 1 && hp[0].toLowerCase() === linkTargetName(path).toLowerCase()) hp = hp.slice(1);
	return `[[${canonicalNoteLinkPath(path)}#${hp.join("#")}]]`;
}
function headingCandidates(vault: VaultInfo, path: string, query?: string, limit = DEFAULT_LIMIT): Array<{ path: string; line: number; level: number; title: string; headingPath: string[]; link: string; score: number }> {
	const text = readVaultMarkdown(vault, path);
	const headings = parseHeadings(text);
	const q = query?.toLowerCase().trim();
	return headings.map((h) => {
		const hp = headingPathFor(headings, h);
		const haystack = `${hp.join(" ")} ${hp.join("#")}`.toLowerCase();
		const score = !q ? 0 : h.title.toLowerCase() === q ? 100 : hp.join("#").toLowerCase() === q ? 100 : haystack.includes(q) ? 80 : q.split(/[\s#]+/).filter((part) => haystack.includes(part)).length;
		return { path, line: h.line, level: h.level, title: h.title, headingPath: hp, link: canonicalHeadingLink(path, headings, h), score };
	}).filter((c) => !q || c.score > 0).sort((a, b) => b.score - a.score || a.line - b.line).slice(0, limit);
}
function resolveHeadingLink(vault: VaultInfo, targetPath: string, query: string): { link: string; candidate: ReturnType<typeof headingCandidates>[number] } {
	const path = resolveLinkPath(vault, targetPath.replace(/\.md$/i, "")) ?? targetPath;
	guardVaultPath("heading-link", path);
	if (!existsSync(vaultFile(vault, path))) throw new Error(`Heading link target not found: ${targetPath}`);
	const candidates = headingCandidates(vault, path, query, 10);
	const exact = candidates.filter((c) => c.title.toLowerCase() === query.toLowerCase() || c.headingPath.join("#").toLowerCase() === query.toLowerCase());
	const usable = exact.length ? exact : candidates;
	if (usable.length === 0) throw new Error(`Heading not found for ${targetPath}: ${query}`);
	if (usable.length > 1 && usable[0].score === usable[1].score) throw new Error(`Ambiguous heading for ${targetPath}: ${query}. Candidates: ${usable.map((c) => c.link).join(", ")}`);
	return { link: usable[0].link, candidate: usable[0] };
}
function expandHeadingLinkPlaceholders(vault: VaultInfo, content: string): { text: string; expansions: Array<{ placeholder: string; link: string; path: string; headingPath: string[] }> } {
	const expansions: Array<{ placeholder: string; link: string; path: string; headingPath: string[] }> = [];
	const text = content.replace(/\{\{heading-link:\s*([^|}]+?)\s*\|\s*([^}]+?)\s*\}\}/g, (placeholder, rawPath, rawHeading) => {
		const resolved = resolveHeadingLink(vault, rawPath.trim(), rawHeading.trim());
		expansions.push({ placeholder, link: resolved.link, path: resolved.candidate.path, headingPath: resolved.candidate.headingPath });
		return resolved.link;
	});
	return { text, expansions };
}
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
function textPart(result: { content?: Array<{ type: string; text?: string }> }): string {
	return result.content?.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n") ?? "";
}
function runJj(vault: VaultInfo, args: string[]): { ok: boolean; text: string } {
	const result = spawnSync("jj", ["--repository", vault.path, ...args], { encoding: "utf-8" });
	const text = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
	return { ok: result.status === 0, text: text || (result.error ? result.error.message : "") };
}
function docsVcsInfo(vault: VaultInfo): { vcs: "jj" | "git" | "none"; repo: string } {
	if (existsSync(join(vault.path, ".jj"))) return { vcs: "jj", repo: vault.path };
	if (existsSync(join(vault.path, ".git"))) return { vcs: "git", repo: vault.path };
	return { vcs: "none", repo: vault.path };
}
function parseJjChangedFiles(status: string): string[] {
	return status.split(/\r?\n/).map((line) => line.match(/^\s*[AMDRC?!~]{1,2}\s+(.+)$/)?.[1]?.trim()).filter((x): x is string => Boolean(x));
}
function suggestDocsCommitMessage(files: string[], topic?: string): string {
	if (topic?.trim()) return `docs: ${topic.trim()}`;
	if (!files.length) return "docs: update notes";
	const namespaces = [...new Set(files.map((f) => f.split("/")[0]).filter((part) => part && part.endsWith(".md") === false))];
	if (namespaces.length === 1) return `docs: update ${namespaces[0].toLowerCase()}`;
	if (files.length === 1) return `docs: update ${files[0].replace(/\.md$/i, "").split("/").at(-1)?.toLowerCase() ?? "note"}`;
	return "docs: update vault notes";
}
function formatDocsVcsReport(vault: VaultInfo, kind: "docs_vcs_status" | "docs_commit_plan", topic?: string, limit = DEFAULT_LIMIT): { text: string; details: Record<string, unknown> } {
	const info = docsVcsInfo(vault);
	if (info.vcs !== "jj") return { text: [`docs_vcs:`, `  repo: ${info.repo}`, `  vcs: ${info.vcs}`, `  supported: false`, `  note: docs commit planning currently supports jj vault repos`].join("\n"), details: { ...info, supported: false } };
	const status = runJj(vault, ["status", "--no-pager"]);
	const log = runJj(vault, ["log", "--no-pager", "-r", "@", "-n", "1", "--template", "change_id.short() ++ \" \" ++ commit_id.short() ++ \" \" ++ description.first_line() ++ \"\\n\""]);
	const files = parseJjChangedFiles(status.text);
	const message = suggestDocsCommitMessage(files, topic);
	const base = [`docs_vcs:`, `  repo: ${info.repo}`, `  vcs: jj`, `  status_ok: ${status.ok}`, `  current: ${log.text || "unknown"}`, `  changed_files: ${files.length}`, `files[${Math.min(limit, files.length)}]{path}:`, ...(files.length ? files.slice(0, limit).map((f) => `  ${f}`) : ["  0 results"]), `status: |-`, ...formatRawBlock(status.text || "The working copy has no changes.", limit, false)];
	if (kind === "docs_vcs_status") return { text: base.join("\n") + next([`obsidian_report({kind:"docs_commit_plan"})`]), details: { ...info, supported: true, statusOk: status.ok, current: log.text, changedFiles: files } };
	return { text: [...base, `commit_plan:`, `  suggested_message: ${message}`, `commands:`, `  jj --repository ${JSON.stringify(info.repo)} diff`, `  jj --repository ${JSON.stringify(info.repo)} describe -m ${JSON.stringify(message)}`, `  jj --repository ${JSON.stringify(info.repo)} new`].join("\n"), details: { ...info, supported: true, statusOk: status.ok, current: log.text, changedFiles: files, suggestedMessage: message } };
}

export const __testing = { isVaultRelative, parseNoteRef, splitHeadingPath, findActiveVault, isInsideVault, isMutatingBash, commandTouchesVault, wikilinkRefs, headingLinkIssuesFromPage, headingPathFor, findHeadingPath, headingCandidates, resolveHeadingLink, expandHeadingLinkPlaceholders, pathTouchesForToolCall, formatPathTrajectoryStats, parseJjChangedFiles, suggestDocsCommitMessage, formatDocsVcsReport };

export default function obsidianAxiExtension(pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		const vault = findActiveVault(ctx?.cwd ?? process.cwd());
		if (!vault) return;
		let dashboard = "";
		let dashboardStats: Record<string, unknown> = {};
		try {
			const files = listMarkdown(vault).length;
			const folders = listFolders(vault).length;
			const links = countWikilinks(vault);
			const markerCounts = MARKERS.map((m) => ({ name: m, count: markerMatches(vault, m, undefined, 0).total }));
			const markerLine = markerCounts.map((m) => `${m.name}=${m.count}`).join(", ");
			dashboardStats = { files, folders, wikilinks: links, markers: Object.fromEntries(markerCounts.map((m) => [m.name, m.count])), logLocation: LOG_LOCATION, usageLog: displayLogPath(vault, "pi-usage.jsonl"), mutationLog: displayLogPath(vault, "pi-mutations.jsonl") };
			dashboard = ` Vault dashboard: ${files} md files, ${folders} folders, ${links} wikilinks. Markers: ${markerLine}.`;
		} catch {}
		appendUsageRecord(vault, ctx, "session_start", { dashboard: dashboardStats, toolSurface: ["obsidian_read", "obsidian_query", "obsidian_report", "obsidian_write"], usageLog: displayLogPath(vault, "pi-usage.jsonl"), mutationLog: displayLogPath(vault, "pi-mutations.jsonl") });
		pi.sendMessage({ customType: "vault_info", content: `Obsidian vault active: ${vault.path} (id=${vault.id}). All obsidian_* tools require vault-relative paths. Prefer compact AXI-style tools: obsidian_read for content/outline/sections, obsidian_query for factual vault queries, and obsidian_report for combined context before edits/refactors, and obsidian_write for explicit mutations only. Audit logs are generated outside the vault by default at ${displayLogPath(vault, "pi-mutations.jsonl")}; usage telemetry is logged at ${displayLogPath(vault, "pi-usage.jsonl")}.${dashboard} Examples: obsidian_read({path:"Overview.md",mode:"sections"}); obsidian_query({kind:"markers",marker:"DIVERGENCE"}); obsidian_report({kind:"page_context",path:"Overview.md"}).`, display: false, details: {} }, { deliverAs: "steer" });
	});

	pi.on("tool_call", async (event, ctx) => {
		const v = findActiveVault(ctx?.cwd ?? process.cwd());
		if (!v) return undefined;
		recordPathTouchesForToolCall(v, ctx, event.toolName, event.input, ctx.cwd ?? process.cwd(), (event as any).toolCallId ?? (event as any).id);
		if (event.toolName === "write" || event.toolName === "edit") {
			const target = typeof event.input.path === "string" ? event.input.path : undefined;
			if (target && isInsideVault(v, target, ctx.cwd)) {
				const reason = `Use obsidian_write for mutations inside the active Obsidian vault: ${v.path}`;
				appendUsageRecord(v, ctx, "protected_tool_blocked", { toolName: event.toolName, reason, input: summarizeParams(event.toolName, event.input), cwd: ctx.cwd });
				return { block: true, reason };
			}
		}
		if (event.toolName === "bash") {
			const command = typeof event.input.command === "string" ? event.input.command : "";
			if (isMutatingBash(command) && commandTouchesVault(v, command, ctx.cwd)) {
				const reason = `Mutating bash commands that touch the active Obsidian vault are blocked. Use obsidian_write for vault mutations: ${v.path}`;
				appendUsageRecord(v, ctx, "protected_tool_blocked", { toolName: event.toolName, reason, input: summarizeParams(event.toolName, event.input), cwd: ctx.cwd });
				return { block: true, reason };
			}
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
		execute: instrumentTool("obsidian_read", async (_id: string, p: ReadParams, _signal, _onUpdate, ctx) => {
			const v = findActiveVault(ctx?.cwd ?? process.cwd()); if (!v) throw new Error("No active Obsidian vault found."); guardVaultPath("obsidian_read", p.path);
			const ref = parseNoteRef(p.path); const path = ref.path; const requestedHeading = p.heading ?? ref.heading;
			const mode = p.mode ?? (requestedHeading ? "section" : "full"); const text = readVaultMarkdown(v, path); const lines = text.split(/\r?\n/); const headings = parseHeadings(text);
			if (mode === "outline") {
				const body = [`note:`, `  path: ${path}`, `  headings: ${headings.length}`, `outline[${headings.length}]{line,level,title}:`, ...headings.map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n");
				return ok(body + next([`obsidian_read({path:"${path}",mode:"sections"})`]), { path, mode, headings });
			}
			if (mode === "sections") {
				const body = [`note:`, `  path: ${path}`, `  sections: ${headings.length}`, `sections[${headings.length}]{line,endLine,level,title,chars}:`, ...headings.map((h) => `  ${h.line},${h.endLine},${h.level},${h.title},${lines.slice(h.line - 1, h.endLine).join("\n").length}`)].join("\n");
				return ok(body + next([`obsidian_read({path:"${path}",mode:"section",heading:"<heading>"})`]), { path, mode, headings });
			}
			if (mode === "section" || mode === "context") {
				if (!requestedHeading) throw new Error(`obsidian_read mode=${mode} requires heading.`);
				const h = findHeading(headings, requestedHeading);
				if (!h) return ok(`section: 0 found\npath: ${path}\nheading: ${requestedHeading}` + next([`obsidian_read({path:"${path}",mode:"sections"})`]), { path, mode, found: false });
				const start = mode === "context" ? Math.max(1, h.line - (p.beforeLines ?? 5)) : h.line;
				let end = mode === "context" ? Math.min(lines.length, h.line + (p.afterLines ?? 20)) : h.endLine;
				if (mode === "section" && !p.includeSubsections) end = (headings.find((n) => n.line > h.line && n.level <= h.level)?.line ?? (h.endLine + 1)) - 1;
				const raw = lines.slice(start - 1, end).join("\n"); const tr = truncate(raw, p.maxChars ?? DEFAULT_MAX_CHARS, p.full);
				return ok([`section:`, `  path: ${path}`, `  heading: ${h.title}`, `  lines: ${start}-${end}`, `  chars: ${raw.length}`, `  truncated: ${tr.truncated}`, `content: |-`, ...tr.text.split("\n").map((l) => `  ${l}`)].join("\n") + next([`obsidian_read({path:"${path}",mode:"sections"})`, `obsidian_report({kind:"page_context",path:"${path}"})`]), { path, mode, heading: h, start, end, truncated: tr.truncated });
			}
			const tr = truncate(text, p.maxChars ?? DEFAULT_MAX_CHARS, p.full);
			return ok([`note:`, `  path: ${path}`, `  lines: ${lines.length}`, `  chars: ${text.length}`, `  headings: ${headings.length}`, `  truncated: ${tr.truncated}`, `content: |-`, ...tr.text.split("\n").map((l) => `  ${l}`)].join("\n") + next([`obsidian_read({path:"${path}",mode:"sections"})`, `obsidian_report({kind:"page_context",path:"${path}"})`]), { path, mode, lines: lines.length, chars: text.length, headings, truncated: tr.truncated });
		}),
	});

	pi.registerTool({
		name: "obsidian_query",
		label: "Obsidian AXI: Query",
		description: "Compact read-only Obsidian vault queries: home, files, folders, search, markers, tasks, backlinks, unresolved, orphans, deadends, wordcount.",
		promptSnippet: "Ask factual read-only questions about the active Obsidian vault.",
		promptGuidelines: ["Use obsidian_query for read-only vault facts, searches, markers, tasks, backlinks, and graph hygiene.", "Use obsidian_report when you need combined context from several query kinds.", "Use vault-relative paths only."],
		parameters: Type.Object({ kind: Type.Union([Type.Literal("home"), Type.Literal("files"), Type.Literal("folders"), Type.Literal("search"), Type.Literal("markers"), Type.Literal("tasks"), Type.Literal("links"), Type.Literal("backlinks"), Type.Literal("unresolved"), Type.Literal("orphans"), Type.Literal("deadends"), Type.Literal("wordcount")]), path: Type.Optional(Type.String()), folder: Type.Optional(Type.String()), query: Type.Optional(Type.String()), marker: Type.Optional(Type.String()), namespace: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		execute: instrumentTool("obsidian_query", async (_id: string, p: QueryParams, _signal, _onUpdate, ctx) => {
			const v = findActiveVault(ctx?.cwd ?? process.cwd()); if (!v) throw new Error("No active Obsidian vault found."); if (p.path) guardVaultPath("obsidian_query", p.path); if (p.folder) guardVaultPath("obsidian_query", p.folder);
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
		}),
	});


	pi.registerTool({
		name: "obsidian_write",
		label: "Obsidian AXI: Write",
		description: "Consolidated safe Obsidian mutations by vault-relative path: create, append/prepend, section edits, frontmatter properties, task updates, rename/move, and extract section.",
		promptSnippet: "Use obsidian_write only for explicit user-requested mutations inside the active Obsidian vault.",
		promptGuidelines: ["Use safe vault-relative paths only.", "Prefer section-scoped writes with heading when editing an existing note.", "For rename/move/extract, inspect obsidian_report({kind:\"impact\"}) first.", "The tool preserves YAML frontmatter for prepend/property operations and returns post-write summaries."],
		parameters: Type.Object({ action: Type.Union([Type.Literal("create"), Type.Literal("append"), Type.Literal("prepend"), Type.Literal("rename"), Type.Literal("move"), Type.Literal("set_property"), Type.Literal("remove_property"), Type.Literal("task_update"), Type.Literal("insert_section"), Type.Literal("replace_section"), Type.Literal("extract_section")]), path: Type.String(), to: Type.Optional(Type.String()), content: Type.Optional(Type.String()), heading: Type.Optional(Type.String()), property: Type.Optional(Type.String()), value: Type.Optional(Type.String()), line: Type.Optional(Type.Number()), status: Type.Optional(Type.String()), confirm: Type.Optional(Type.Boolean()), createIfMissing: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()), full: Type.Optional(Type.Boolean()) }),
		renderResult(result, { expanded, isPartial }, theme) {
			if (isPartial) return new Text(theme.fg("warning", "Writing Obsidian note…"), 0, 0);
			const details = result.details as { action?: string; path?: string; changed?: boolean; mutationPreview?: { title?: string; content?: string }; unresolved?: unknown[]; auditPath?: string } | undefined;
			if (!details?.mutationPreview) return new Text(textPart(result), 0, 0);
			let output = theme.fg(details.changed ? "success" : "dim", `${details.changed ? "✓" : "○"} obsidian_write ${details.action ?? ""} ${details.path ?? ""}`.trim());
			output += `\n${theme.fg("muted", details.mutationPreview.title ?? "mutation preview")}`;
			if (expanded) {
				output += `\n${theme.fg("accent", "mutation_preview:")}`;
				output += `\n${details.mutationPreview.content ?? ""}`;
				if (details.unresolved?.length) output += `\n${theme.fg("warning", `${details.unresolved.length} unresolved link(s) from page`)}`;
				if (details.auditPath) output += `\n${theme.fg("dim", `audit: ${details.auditPath}`)}`;
			} else {
				output += `\n${theme.fg("dim", keyHint("app.tools.expand", "show full mutation"))}`;
			}
			return new Text(output, 0, 0);
		},
		execute: instrumentTool("obsidian_write", async (toolCallId: string, p: WriteParams, _signal, _onUpdate, ctx) => {
			const v = findActiveVault(ctx?.cwd ?? process.cwd()); if (!v) throw new Error("No active Obsidian vault found."); guardVaultPath("obsidian_write", p.path); if (p.to) guardVaultPath("obsidian_write", p.to);
			const pathRef = parseNoteRef(p.path); p = { ...p, path: pathRef.path, heading: p.heading ?? pathRef.heading };
			const abs = vaultFile(v, p.path); const existed = existsSync(abs); let changed = false; let summary = ""; let previewTitle = ""; let previewContent = ""; let headingLinkExpansions: ReturnType<typeof expandHeadingLinkPlaceholders>["expansions"] = [];
			if (["create", "append", "prepend", "insert_section", "replace_section"].includes(p.action) && p.content) { const expanded = expandHeadingLinkPlaceholders(v, p.content); p = { ...p, content: expanded.text }; headingLinkExpansions = expanded.expansions; }
			if ((p.action === "rename" || p.action === "move" || p.action === "extract_section") && !p.confirm) throw new Error(`obsidian_write action=${p.action} requires confirm=true after reviewing obsidian_report({kind:"impact",path:"${p.path}"}).`);
			if (p.dryRun) {
				if (p.action === "create") { if (existed) return ok(`dry_run: no-op\n  action: create\n  path: ${p.path}\n  reason: already exists`, { action: p.action, path: p.path, changed: false, dryRun: true }); summary = "would create note"; previewTitle = `would create ${p.path}`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "append" || p.action === "prepend") { if (!existed && !p.createIfMissing) throw new Error("Note not found; pass createIfMissing=true to create it."); summary = `would ${p.action} content`; previewTitle = `would ${p.action} ${p.content?.split(/\r?\n/).length ?? 0} line(s)`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "insert_section" || p.action === "replace_section") { if (!p.heading) throw new Error(`obsidian_write action=${p.action} requires heading.`); const r = findSectionRange(readVaultMarkdown(v, p.path), p.heading, p.action !== "replace_section"); summary = `would ${p.action.replace("_", " ")} ${p.heading}`; previewTitle = `would ${p.action.replace("_", " ")} at ${lineRangeLabel(r.start, r.end)}`; previewContent = ensureTrailingNewline(p.content ?? ""); }
				else if (p.action === "set_property" || p.action === "remove_property") { if (!p.property) throw new Error(`obsidian_write action=${p.action} requires property.`); readVaultMarkdown(v, p.path); summary = `would ${p.action === "set_property" ? "set" : "remove"} property ${p.property}`; previewTitle = summary; previewContent = p.action === "set_property" ? `${p.property}: ${p.value ?? ""}` : `${p.property}: <removed>`; }
				else if (p.action === "task_update") { if (!p.line || !p.status) throw new Error("obsidian_write action=task_update requires line and status."); const lines = readVaultMarkdown(v, p.path).split(/\r?\n/); if (!lines[p.line - 1]) throw new Error(`Line out of range: ${p.line}`); if (!/^\s*- \[[ xX-]\]/.test(lines[p.line - 1])) throw new Error(`Line ${p.line} is not a markdown task.`); summary = `would update task line ${p.line}`; previewTitle = summary; previewContent = `${lines[p.line - 1]}\n=> ${lines[p.line - 1].replace(/^(\s*- \[)[ xX-](\])/, `$1${p.status.slice(0,1)}$2`)}`; }
				else if (p.action === "rename" || p.action === "move") { if (!p.to) throw new Error(`obsidian_write action=${p.action} requires to.`); if (!existed) throw new Error(`Note not found: ${p.path}`); if (existsSync(vaultFile(v, p.to))) throw new Error(`Destination already exists: ${p.to}`); summary = `would ${p.action} ${p.path} to ${p.to}`; previewTitle = summary; previewContent = `${p.path}\n=> ${p.to}`; }
				else if (p.action === "extract_section") { if (!p.heading || !p.to) throw new Error("obsidian_write action=extract_section requires heading and to."); if (existsSync(vaultFile(v, p.to))) throw new Error(`Destination already exists: ${p.to}`); const r = findSectionRange(readVaultMarkdown(v, p.path), p.heading, false); summary = `would extract section ${p.heading} to ${p.to}`; previewTitle = `would extract lines ${lineRangeLabel(r.start, r.end)} to ${p.to}`; previewContent = r.lines.slice(r.start - 1, r.end).join("\n"); }
				return ok([`dry_run:`, `  changed: false`, `  would_change: true`, `  action: ${p.action}`, `  path: ${p.path}`, `  to: ${p.to ?? ""}`, `  summary: ${summary}`, ...formatMutationPreview(previewTitle, previewContent, p.full)].join("\n"), { action: p.action, path: p.path, to: p.to, changed: false, wouldChange: true, dryRun: true, preview: previewContent, headingLinkExpansions });
			}
			if (p.action === "create") { if (existed) return ok(`write: no-op\n  action: create\n  path: ${p.path}\n  reason: already exists`, { action: p.action, path: p.path, changed: false }); const c = ensureTrailingNewline(p.content ?? ""); writeVaultMarkdown(v, p.path, c); changed = true; summary = "created note"; previewTitle = `created ${p.path}`; previewContent = c; }
			else if (p.action === "append" || p.action === "prepend") { if (!existed && !p.createIfMissing) throw new Error("Note not found; pass createIfMissing=true to create it."); const old = existed ? readVaultMarkdown(v, p.path) : ""; const c = ensureTrailingNewline(p.content ?? ""); if (p.action === "append") writeVaultMarkdown(v, p.path, ensureTrailingNewline(old) + c); else { const sp = splitFrontmatter(old); writeVaultMarkdown(v, p.path, sp.frontmatter + c + (sp.body ? ensureTrailingNewline(sp.body) : "")); } changed = true; summary = `${p.action}ed content`; previewTitle = `${p.action}ed ${c.split(/\r?\n/).filter(Boolean).length} line(s) ${p.action === "append" ? "at end of file" : "after frontmatter"}`; previewContent = c; }
			else if (p.action === "insert_section" || p.action === "replace_section") { if (!p.heading) throw new Error(`obsidian_write action=${p.action} requires heading.`); const old = readVaultMarkdown(v, p.path); const c = ensureTrailingNewline(p.content ?? ""); if (p.action === "insert_section") { const r = findSectionRange(old, p.heading); const lines = r.lines; lines.splice(r.end, 0, c.trimEnd()); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); summary = `inserted after section ${r.heading.title}`; previewTitle = `inserted after lines ${lineRangeLabel(r.start, r.end)}`; } else { const r = findSectionRange(old, p.heading, false); const lines = r.lines; const before = lines.slice(r.start - 1, r.end).join("\n"); lines.splice(r.start - 1, r.end - r.start + 1, c.trimEnd()); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); summary = `replaced section ${r.heading.title}`; previewTitle = `replaced lines ${lineRangeLabel(r.start, r.end)} (${before.split(/\r?\n/).length} old line(s))`; } previewContent = c; changed = true; }
			else if (p.action === "set_property" || p.action === "remove_property") { if (!p.property) throw new Error(`obsidian_write action=${p.action} requires property.`); const old = readVaultMarkdown(v, p.path); const sp = splitFrontmatter(old); const fm = p.action === "set_property" ? yamlSet(sp.frontmatter, p.property, p.value) : yamlRemove(sp.frontmatter, p.property); writeVaultMarkdown(v, p.path, fm + sp.body); changed = true; summary = `${p.action === "set_property" ? "set" : "removed"} property ${p.property}`; previewTitle = summary; previewContent = p.action === "set_property" ? `${p.property}: ${p.value ?? ""}` : `${p.property}: <removed>`; }
			else if (p.action === "task_update") { if (!p.line || !p.status) throw new Error("obsidian_write action=task_update requires line and status."); const old = readVaultMarkdown(v, p.path); const lines = old.split(/\r?\n/); const idx = p.line - 1; if (!lines[idx]) throw new Error(`Line out of range: ${p.line}`); if (!/^\s*- \[[ xX-]\]/.test(lines[idx])) throw new Error(`Line ${p.line} is not a markdown task.`); const before = lines[idx]; lines[idx] = lines[idx].replace(/^(\s*- \[)[ xX-](\])/, `$1${p.status.slice(0,1)}$2`); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); changed = true; summary = `updated task line ${p.line}`; previewTitle = summary; previewContent = `${before}\n=> ${lines[idx]}`; }
			else if (p.action === "rename" || p.action === "move") { if (!p.to) throw new Error(`obsidian_write action=${p.action} requires to.`); const toAbs = vaultFile(v, p.to); if (existsSync(toAbs)) throw new Error(`Destination already exists: ${p.to}`); mkdirSync(dirname(toAbs), { recursive: true }); renameSync(abs, toAbs); changed = true; summary = `${p.action}d ${p.path} to ${p.to}`; previewTitle = summary; previewContent = `${p.path}\n=> ${p.to}`; }
			else if (p.action === "extract_section") { if (!p.heading || !p.to) throw new Error("obsidian_write action=extract_section requires heading and to."); const toAbs = vaultFile(v, p.to); if (existsSync(toAbs)) throw new Error(`Destination already exists: ${p.to}`); const old = readVaultMarkdown(v, p.path); const r = findSectionRange(old, p.heading, false); const lines = r.lines; const section = lines.slice(r.start - 1, r.end).join("\n"); lines.splice(r.start - 1, r.end - r.start + 1, `![[${p.to.replace(/\.md$/i, "")}]]`); writeVaultMarkdown(v, p.to, ensureTrailingNewline(section)); writeVaultMarkdown(v, p.path, ensureTrailingNewline(lines.join("\n"))); changed = true; summary = `extracted section ${r.heading.title} to ${p.to}`; previewTitle = `extracted lines ${lineRangeLabel(r.start, r.end)} to ${p.to}`; previewContent = section; }
			const outPath = (p.action === "rename" || p.action === "move") && p.to ? p.to : p.path; if (changed) appendAuditRecord(v, ctx, toolCallId, p, outPath, summary); const text = readVaultMarkdown(v, outPath); const unresolved = unresolvedFromPage(v, text); const heads = parseHeadings(text);
			return ok([`write:`, `  changed: ${changed}`, `  action: ${p.action}`, `  path: ${outPath}`, `  summary: ${summary}`, ...formatMutationPreview(previewTitle, previewContent, p.full), `post_write:`, `  words: ${wordCount(text)}`, `  headings: ${heads.length}`, `  unresolved_from_page: ${unresolved.length}`, ...(unresolved.length ? [`unresolved[${Math.min(DEFAULT_LIMIT, unresolved.length)}]{target}:`, ...unresolved.slice(0, DEFAULT_LIMIT).map((u) => `  ${u}`)] : []), `outline[${Math.min(10, heads.length)}]{line,level,title}:`, ...heads.slice(0, 10).map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n") + next([`obsidian_report({kind:"post_write_summary",path:"${outPath}"})`, `obsidian_report({kind:"page_context",path:"${outPath}"})`, `obsidian_report({kind:"docs_commit_plan"})`]), { action: p.action, path: outPath, sourcePath: p.path, destinationPath: p.to, changed, auditPath: changed ? displayLogPath(v, "pi-mutations.jsonl") : undefined, mutationPreview: { title: previewTitle, content: previewContent }, headingLinkExpansions, unresolved, headings: heads });
		}),
	});

	pi.registerTool({
		name: "obsidian_report",
		label: "Obsidian AXI: Report",
		description: "Combined Obsidian vault reports: page_context, impact, marker_dashboard, status_report, namespace_summary, divergence_report, reading_path, route_suggestion, post_write_summary, docs_contract_check, spec_implementation_map, marker_lifecycle_check, vault_protocol_check, usage_stats, suggestion_stats, safety_stats, path_trajectory_stats, docs_vcs_status, docs_commit_plan.",
		promptSnippet: "Get combined compact Obsidian context before editing, refactoring, or planning.",
		promptGuidelines: ["Use obsidian_report when multiple read-only facts are needed together, especially before editing or reorganizing notes.", "Use page_context before substantial edits to a page and impact before rename/move/extract operations.", "Reports are read-only."],
		parameters: Type.Object({ kind: Type.Union([Type.Literal("page_context"), Type.Literal("impact"), Type.Literal("namespace_summary"), Type.Literal("marker_dashboard"), Type.Literal("divergence_report"), Type.Literal("status_report"), Type.Literal("reading_path"), Type.Literal("route_suggestion"), Type.Literal("post_write_summary"), Type.Literal("docs_contract_check"), Type.Literal("spec_implementation_map"), Type.Literal("marker_lifecycle_check"), Type.Literal("vault_protocol_check"), Type.Literal("usage_stats"), Type.Literal("suggestion_stats"), Type.Literal("safety_stats"), Type.Literal("path_trajectory_stats"), Type.Literal("docs_vcs_status"), Type.Literal("docs_commit_plan"), Type.Literal("heading_resolver"), Type.Literal("format_heading_links")]), path: Type.Optional(Type.String()), topic: Type.Optional(Type.String()), namespace: Type.Optional(Type.String()), content: Type.Optional(Type.String()), limit: Type.Optional(Type.Number()), full: Type.Optional(Type.Boolean()) }),
		execute: instrumentTool("obsidian_report", async (_id: string, p: ReportParams, _signal, _onUpdate, ctx) => {
			const v = findActiveVault(ctx?.cwd ?? process.cwd()); if (!v) throw new Error("No active Obsidian vault found."); if (p.path) { guardVaultPath("obsidian_report", p.path); const ref = parseNoteRef(p.path); p = { ...p, path: ref.path, topic: p.topic ?? ref.heading }; } const limit = p.limit ?? DEFAULT_LIMIT;
			if (p.kind === "page_context" || p.kind === "impact" || p.kind === "post_write_summary") {
				if (!p.path) throw new Error(`obsidian_report kind=${p.kind} requires path.`);
				const t = readVaultMarkdown(v, p.path); const heads = parseHeadings(t); const links = wikilinks(t); const unresolved = unresolvedFromPage(v, t); const headingIssues = headingLinkIssuesFromPage(v, p.path, t); const markerCounts = MARKERS.map((m) => ({ name: m, count: (t.match(new RegExp(`\\[\\[${m}\\]\\]`, "g")) ?? []).length })).filter((m) => m.count > 0);
				const backlinks = await cliOrEmpty(["backlinks", `path=${p.path}`, "counts"]);
				return ok([`page:`, `  path: ${p.path}`, `  namespace: ${namespaceOf(p.path)}`, `  words: ${wordCount(t)}`, `  headings: ${heads.length}`, `links:`, `  outgoing: ${links.length}`, `backlinks: |-`, ...formatRawBlock(backlinks, limit, p.full), `markers[${markerCounts.length}]{name,count}:`, ...(markerCounts.length ? markerCounts.map((m) => `  ${m.name},${m.count}`) : ["  0 results"]), `hygiene:`, `  unresolved_from_page: ${unresolved.length}`, `  heading_link_issues: ${headingIssues.length}`, ...(unresolved.length ? [`unresolved[${Math.min(limit, unresolved.length)}]{target}:`, ...unresolved.slice(0, limit).map((u) => `  ${u}`)] : []), `outline[${Math.min(limit, heads.length)}]{line,level,title}:`, ...heads.slice(0, limit).map((h) => `  ${h.line},${h.level},${h.title}`)].join("\n") + next([`obsidian_read({path:"${p.path}",mode:"sections"})`, `obsidian_query({kind:"backlinks",path:"${p.path}"})`]), { kind: p.kind, path: p.path, headings: heads, outgoing: links, unresolved, headingIssues, markerCounts, backlinks });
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
				const docsMissingSpec = docsRows.filter((r) => r.specLinks === 0); const docsMissingCode = docsRows.filter((r) => r.codePaths === 0); const markerIssues = markerLifecycleIssues(v, undefined, limit); const headingIssues = files.flatMap((path) => headingLinkIssuesFromPage(v, path, readVaultMarkdown(v, path))).slice(0, limit); const unresolved = await cliOrEmpty(["unresolved", "counts", "verbose"]); const markerCounts = MARKERS.map((m) => ({ name: m, count: markerMatches(v, m, undefined, 0).total }));
				return ok([`vault_protocol_check:`, `  files: ${files.length}`, `  docs_pages: ${docs.length}`, `  docs_missing_spec_links: ${docsMissingSpec.length}`, `  docs_missing_code_paths: ${docsMissingCode.length}`, `  marker_lifecycle_issues_shown: ${markerIssues.length}`, `  heading_link_issues_shown: ${headingIssues.length}`, `markers[${markerCounts.length}]{name,count}:`, ...markerCounts.map((m) => `  ${m.name},${m.count}`), `docs_missing_spec_links[${Math.min(limit, docsMissingSpec.length)}]{path}:`, ...(docsMissingSpec.slice(0, limit).map((r) => `  ${r.path}`) || ["  0 results"]), `marker_issues[${markerIssues.length}]{path,line,issue}:`, ...(formatItems(markerIssues) ? [formatItems(markerIssues)] : ["  0 results"]), `heading_issues[${headingIssues.length}]{path,line,target,heading,issue}:`, ...(headingIssues.length ? headingIssues.map((i) => `  ${i.path},${i.line},${i.target},${i.heading ?? "-"},${i.issue}`) : ["  0 results"]), `unresolved: |-`, ...formatRawBlock(unresolved || "0 results", limit, p.full)].join("\n"), { kind: p.kind, docsMissingSpec, docsMissingCode, markerIssues, headingIssues, markerCounts, unresolved });
			}
			if (p.kind === "heading_resolver") {
				if (!p.path) throw new Error("obsidian_report kind=heading_resolver requires path.");
				const candidates = headingCandidates(v, p.path, p.topic, limit);
				return ok([`heading_resolver:`, `  path: ${p.path}`, `  query: ${p.topic ?? "*"}`, `candidates[${candidates.length}]{score,line,level,title,heading_path,link}:`, ...(candidates.length ? candidates.map((c) => `  ${c.score},${c.line},${c.level},${c.title},${c.headingPath.join("#")},${c.link}`) : ["  0 results"])].join("\n"), { kind: p.kind, path: p.path, candidates });
			}
			if (p.kind === "format_heading_links") {
				const rows = (p.content ? p.content.split(/\r?\n/) : [p.path && p.topic ? `${p.path} | ${p.topic}` : ""]).map((line) => line.trim()).filter(Boolean);
				if (!rows.length) throw new Error("obsidian_report kind=format_heading_links requires content lines like: Page.md | Heading");
				const formatted = rows.map((row) => { const [target, ...headingParts] = row.split("|"); if (!target || !headingParts.length) throw new Error(`Invalid heading link row: ${row}`); return resolveHeadingLink(v, target.trim(), headingParts.join("|").trim()).link; });
				return ok([`format_heading_links:`, `  rows: ${rows.length}`, `links[${formatted.length}]{link}:`, ...formatted.map((link) => `  ${link}`)].join("\n"), { kind: p.kind, rows, links: formatted });
			}
			if (p.kind === "usage_stats") {
				const report = formatUsageStats(v, limit);
				return ok(report.text + next([`obsidian_report({kind:"suggestion_stats"})`, `obsidian_report({kind:"safety_stats"})`, `obsidian_report({kind:"path_trajectory_stats"})`]), { kind: p.kind, ...report.details });
			}
			if (p.kind === "suggestion_stats") {
				const report = formatSuggestionStats(v, limit);
				return ok(report.text + next([`obsidian_report({kind:"usage_stats"})`]), { kind: p.kind, ...report.details });
			}
			if (p.kind === "safety_stats") {
				const report = formatSafetyStats(v, limit);
				return ok(report.text + next([`obsidian_report({kind:"usage_stats"})`]), { kind: p.kind, ...report.details });
			}
			if (p.kind === "path_trajectory_stats") {
				const report = formatPathTrajectoryStats(v, limit);
				return ok(report.text + next([`obsidian_report({kind:"usage_stats"})`]), { kind: p.kind, ...report.details });
			}
			if (p.kind === "docs_vcs_status" || p.kind === "docs_commit_plan") {
				const report = formatDocsVcsReport(v, p.kind, p.topic, limit);
				return ok(report.text, { kind: p.kind, ...report.details });
			}
			if (p.kind === "reading_path") {
				if (!p.topic) throw new Error("obsidian_report kind=reading_path requires topic."); const r = localSearch(v, p.topic, undefined, limit); return ok(`reading_path:\n  topic: ${p.topic}\n  candidates: ${r.total}\nitems[${r.items.length}]{path,line,preview}:\n${formatItems(r.items) || "  0 results"}`, { kind: p.kind, ...r });
			}
			if (!p.content) throw new Error("obsidian_report kind=route_suggestion requires content.");
			const c = p.content.toLowerCase(); const suggestion = c.includes("must") || c.includes("shall") ? "Specs" : c.includes("steps") || c.includes("acceptance") ? "Plans" : c.includes("decided") ? "Decisions" : c.includes("current code") ? "Docs" : c.includes("why") || c.includes("tradeoff") ? "Design" : "Concepts";
			return ok(`route_suggestion:\n  suggested_namespace: ${suggestion}\n  basis: Organization.md namespace routing heuristics`, { kind: p.kind, suggestion });
		}),
	});
}
