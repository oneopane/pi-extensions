import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export type RepoRef = "current" | "code" | "docs" | string;
export type ToolResult = { content: Array<{ type: "text"; text: string }>; details: Record<string, unknown> };
export type JjRun = { args: string[]; stdout: string; stderr: string; code: number; command: string };
export type RepoInfo = { root: string; alias?: string; source: string };
export type ChangeFile = { status: string; path: string };
export type TouchRecord = { version: 1; timestamp: number; repoRoot: string; sessionFile?: string; sessionName?: string; leafEntryId?: string; toolCallId?: string; toolName: string; operation: string; paths: string[] };

export const DEFAULT_LIMIT = 25;
export const MAX_OUTPUT = 12_000;

export function ok(text: string, details: Record<string, unknown> = {}): ToolResult {
  return { content: [{ type: "text", text }], details };
}

export function next(lines: string[]): string {
  return lines.length ? `\nnext[${lines.length}]:\n${lines.map((l) => `  ${l}`).join("\n")}` : "";
}

export function truncate(text: string, max = MAX_OUTPUT, full?: boolean): { text: string; truncated: boolean } {
  if (full || text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, max)}\n... (truncated, ${text.length} chars total; request full=true)`, truncated: true };
}

export function shellQuote(value: string): string {
  return /[^A-Za-z0-9_./:@%+=,-]/.test(value) ? `'${value.replaceAll("'", "'\\''")}'` : value;
}

export function commandString(args: string[]): string {
  return args.map(shellQuote).join(" ");
}

export function runJj(repo: RepoInfo, args: string[]): JjRun {
  const fullArgs = ["--repository", repo.root, "--no-pager", ...args];
  const res = spawnSync("jj", fullArgs, { encoding: "utf8", timeout: 30_000 });
  return { args: fullArgs, stdout: res.stdout ?? "", stderr: res.stderr ?? "", code: res.status ?? -1, command: commandString(["jj", ...fullArgs]) };
}

export function requireJj(repo: RepoInfo, args: string[]): JjRun {
  const out = runJj(repo, args);
  if (out.code !== 0) throw new Error(`jj failed (${out.code}): ${out.stderr.trim() || out.stdout.trim() || out.command}`);
  return out;
}

export function resolveRepo(repo: RepoRef | undefined, cwd = process.cwd()): RepoInfo {
  const requested = repo ?? "current";
  if (requested === "current") return currentRepo(cwd);
  const alias = findRepoAlias(String(requested), cwd);
  if (alias) return alias;
  if (String(requested).startsWith("/") || String(requested).startsWith("~")) return repoFromPath(expandHome(String(requested)), String(requested));
  throw new Error(`Unknown jj repo alias: ${requested}. Use repo:"current" or define .agent/project.json repos.${requested}.`);
}

function currentRepo(cwd: string): RepoInfo {
  const res = spawnSync("jj", ["--no-pager", "workspace", "root"], { cwd, encoding: "utf8", timeout: 10_000 });
  if ((res.status ?? -1) !== 0) throw new Error(`No Jujutsu repo found from ${cwd}: ${res.stderr || res.stdout}`);
  return repoFromPath(res.stdout.trim(), "current");
}

function repoFromPath(path: string, source: string): RepoInfo {
  const abs = existsSync(path) ? realpathSync(path) : resolve(path);
  const res = spawnSync("jj", ["--repository", abs, "--no-pager", "workspace", "root"], { encoding: "utf8", timeout: 10_000 });
  if ((res.status ?? -1) !== 0) throw new Error(`Path is not a Jujutsu repo: ${abs}`);
  return { root: realpathSync(res.stdout.trim()), alias: source, source };
}

function findRepoAlias(name: string, cwd: string): RepoInfo | undefined {
  let dir = resolve(cwd);
  while (true) {
    const configPath = join(dir, ".agent", "project.json");
    if (existsSync(configPath)) {
      try {
        const data = JSON.parse(readFileSync(configPath, "utf8"));
        const repo = data?.repos?.[name] ?? (name === "docs" && data?.docs?.path ? data.docs : undefined);
        if (repo?.kind === "jj" || (name === "docs" && typeof repo?.path === "string")) {
          const raw = resolve(dir, expandHome(repo.path));
          const abs = repo.realPathPolicy === "follow-symlink" && existsSync(raw) ? realpathSync(raw) : raw;
          return { ...repoFromPath(abs, name), alias: name };
        }
      } catch {}
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

function expandHome(path: string): string { return path.replace(/^~(?=$|\/)/, homedir()); }

export function parseStatus(output: string): ChangeFile[] {
  const rows: ChangeFile[] = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^([A-Z?]{1,2})\s+(.+)$/.exec(line.trim());
    if (m) rows.push({ status: m[1], path: m[2] });
  }
  return rows;
}

export function changedFiles(repo: RepoInfo): ChangeFile[] {
  return parseStatus(requireJj(repo, ["status"]).stdout);
}

export function formatRows(name: string, rows: string[], columns = "value"): string {
  return `${name}[${rows.length}]{${columns}}:\n${rows.length ? rows.map((r) => `  ${r}`).join("\n") : "  0 results"}`;
}

export function repoLogDir(repo: RepoInfo): string {
  const key = createHash("sha256").update(repo.root).digest("hex").slice(0, 12);
  return join(homedir(), ".pi", "jujutsu-axi", "repos", key);
}

export function touchLogPath(repo: RepoInfo): string { return join(repoLogDir(repo), "path-touches.jsonl"); }

export function appendTouch(repo: RepoInfo, record: Omit<TouchRecord, "version" | "timestamp" | "repoRoot">): void {
  const path = touchLogPath(repo);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ version: 1, timestamp: Date.now(), repoRoot: repo.root, ...record })}\n`, "utf8");
}

export function readTouches(repo: RepoInfo): TouchRecord[] {
  const path = touchLogPath(repo);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try { const v = JSON.parse(line); return v?.repoRoot === repo.root ? [v as TouchRecord] : []; } catch { return []; }
  });
}

export function classifyOwnership(files: ChangeFile[], touches: TouchRecord[], currentSession?: string): Array<ChangeFile & { sessions: string[]; ownership: string }> {
  return files.map((file) => {
    const sessions = [...new Set(touches.filter((t) => t.paths.includes(file.path)).map((t) => t.sessionFile || t.sessionName || "unknown"))];
    let ownership = "unattributed";
    if (sessions.length === 1 && (!currentSession || sessions[0] === currentSession)) ownership = "current_session";
    else if (sessions.length === 1) ownership = "other_session";
    else if (sessions.length > 1) ownership = "shared_path";
    return { ...file, sessions, ownership };
  });
}

export function sessionId(ctx: any): string | undefined {
  const value = ctx?.sessionManager?.getSessionFile?.() ?? ctx?.sessionManager?.getSessionName?.();
  return typeof value === "string" ? value : undefined;
}

export function relativePath(repo: RepoInfo, path: string): string {
  const abs = resolve(path);
  if (abs === repo.root) return ".";
  if (!abs.startsWith(repo.root + "/")) throw new Error(`Path is outside repo: ${path}`);
  return relative(repo.root, abs);
}

export function isJjShellCommand(command: string): boolean {
  const stripped = command
    .replace(/(^|\s)(?:env\s+)?[A-Za-z_][A-Za-z0-9_]*=[^\s;&|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return false;
  return /(^|[;&|()])\s*(?:command\s+)?(?:\S+\/)?jj(?:\s|$)/.test(stripped);
}
