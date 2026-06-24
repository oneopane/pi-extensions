import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { appendTouch, changedFiles, classifyOwnership, DEFAULT_LIMIT, formatRows, isJjShellCommand, next, ok, readTouches, requireJj, resolveRepo, runJj, sessionId, shellQuote, truncate, type RepoRef } from "./src/core";

type WorkspaceParams = { repo?: RepoRef; scope?: "summary" | "status" | "log" | "bookmarks" | "operations"; revset?: string; fileset?: string; limit?: number; full?: boolean };
type ChangesParams = { repo?: RepoRef; mode?: "summary" | "diff" | "ownership" | "groups"; fileset?: string; session?: "current" | string; limit?: number; full?: boolean };
type PlanParams = { repo?: RepoRef; goal: "commit_current_session" | "commit_all" | "split_by_path" | "split_by_session" | "describe_current" | "handoff"; session?: "current" | string; topic?: string; filesets?: string[]; full?: boolean };
type CommitParams = { repo?: RepoRef; mode: "all" | "filesets" | "session" | "planned"; message: string; filesets?: string[]; session?: "current" | string; planId?: string; confirm?: boolean; dryRun?: boolean };
type ChangeParams = { repo?: RepoRef; action: "describe" | "new" | "split" | "squash"; message?: string; filesets?: string[]; from?: string; into?: string; confirm?: boolean; dryRun?: boolean };

const Repo = Type.Optional(Type.String({ description: "Repo alias such as current, code, docs, or a safe absolute repo path." }));
const Full = Type.Optional(Type.Boolean());
const Limit = Type.Optional(Type.Number());

export default function registerJujutsuAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input.command === "string" ? event.input.command : "";
    if (!isJjShellCommand(command)) return undefined;
    return { block: true, reason: "Direct `jj` shell commands are blocked. Use jj_workspace, jj_changes, jj_plan, jj_commit, or jj_change so Jujutsu operations stay non-interactive, attributed, and auditable." };
  });

  pi.registerTool({
    name: "jj_workspace",
    label: "Jujutsu AXI: Workspace",
    description: "Inspect Jujutsu workspace state: compact status, changed files, log, bookmarks, or operation history.",
    promptSnippet: "Use jj_workspace to inspect the current Jujutsu repo/workspace before planning or committing.",
    promptGuidelines: ["Use jj_workspace before Jujutsu mutations.", "Prefer scope=summary for a compact dashboard.", "This tool is read-only."],
    parameters: Type.Object({ repo: Repo, scope: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("status"), Type.Literal("log"), Type.Literal("bookmarks"), Type.Literal("operations")])), revset: Type.Optional(Type.String()), fileset: Type.Optional(Type.String()), limit: Limit, full: Full }),
    execute: async (_id: string, p: WorkspaceParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const scope = p.scope ?? "summary";
      const limit = p.limit ?? DEFAULT_LIMIT;
      if (scope === "status") return commandResult(repo, ["status", ...(p.fileset ? [p.fileset] : [])], p.full);
      if (scope === "log") return commandResult(repo, ["log", "-r", p.revset ?? "::@", "--limit", String(limit)], p.full);
      if (scope === "bookmarks") return commandResult(repo, ["bookmark", "list"], p.full);
      if (scope === "operations") return commandResult(repo, ["op", "log", "--limit", String(limit)], p.full);
      const status = requireJj(repo, ["status"]);
      const files = changedFiles(repo);
      const log = requireJj(repo, ["log", "-r", "::@", "--limit", String(Math.min(5, limit))]);
      const body = [`workspace:`, `  repo: ${repo.alias ?? repo.source}`, `  root: ${repo.root}`, `  changed_files: ${files.length}`, `status: |-`, ...indent(status.stdout.trim() || "0 results"), formatRows("files", files.slice(0, limit).map((f) => `${f.status},${f.path}`), "status,path"), `recent_log: |-`, ...indent(log.stdout.trim())].join("\n");
      return ok(body + next([`jj_changes({repo:"${repo.alias ?? "current"}",mode:"ownership"})`, `jj_plan({repo:"${repo.alias ?? "current"}",goal:"commit_current_session"})`]), { repo, files });
    },
  });

  pi.registerTool({
    name: "jj_changes",
    label: "Jujutsu AXI: Changes",
    description: "Analyze Jujutsu changed files, diffs, and path-level session ownership.",
    promptSnippet: "Use jj_changes to inventory changes and check whether current-session commit is safe.",
    promptGuidelines: ["Use mode=ownership before session commits.", "Path-level attribution cannot split shared-file hunks; shared paths require explicit review.", "This tool is read-only."],
    parameters: Type.Object({ repo: Repo, mode: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("diff"), Type.Literal("ownership"), Type.Literal("groups")])), fileset: Type.Optional(Type.String()), session: Type.Optional(Type.String()), limit: Limit, full: Full }),
    execute: async (_id: string, p: ChangesParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const mode = p.mode ?? "summary";
      if (mode === "diff") return commandResult(repo, ["diff", ...(p.fileset ? [p.fileset] : [])], p.full);
      const files = changedFiles(repo);
      const current = p.session === "current" || !p.session ? sessionId(ctx) : p.session;
      const ownership = classifyOwnership(files, readTouches(repo), current);
      const rows = ownership.map((f) => `${f.status},${f.path},${f.ownership},${f.sessions.join("|") || "-"}`);
      const body = [`changes:`, `  repo: ${repo.alias ?? repo.source}`, `  files_changed: ${files.length}`, `  attribution: path-level`, formatRows("files", rows.slice(0, p.limit ?? DEFAULT_LIMIT), "status,path,ownership,sessions")].join("\n");
      return ok(body + next([`jj_plan({repo:"${repo.alias ?? "current"}",goal:"commit_current_session"})`]), { repo, files, ownership });
    },
  });

  pi.registerTool({
    name: "jj_plan",
    label: "Jujutsu AXI: Plan",
    description: "Plan safe non-interactive Jujutsu commit/split/describe/handoff workflows with exact commands.",
    promptSnippet: "Use jj_plan before committing or reshaping Jujutsu changes.",
    promptGuidelines: ["Read-only planning tool.", "Use goal=commit_current_session for agent-owned changes.", "If shared paths are reported, do not auto-commit them."],
    parameters: Type.Object({ repo: Repo, goal: Type.Union([Type.Literal("commit_current_session"), Type.Literal("commit_all"), Type.Literal("split_by_path"), Type.Literal("split_by_session"), Type.Literal("describe_current"), Type.Literal("handoff")]), session: Type.Optional(Type.String()), topic: Type.Optional(Type.String()), filesets: Type.Optional(Type.Array(Type.String())), full: Full }),
    execute: async (_id: string, p: PlanParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const files = changedFiles(repo);
      const msg = suggestMessage(files.map((f) => f.path), p.topic);
      const filesets = p.filesets?.length ? p.filesets : files.map((f) => f.path);
      const command = ["jj", "--repository", repo.root, "--no-pager", "commit", "-m", msg, ...filesets].map(shellQuote).join(" ");
      const warnings = files.length === 0 ? ["no changed files"] : [];
      const body = [`plan:`, `  goal: ${p.goal}`, `  repo: ${repo.alias ?? repo.source}`, `  root: ${repo.root}`, `  changed_files: ${files.length}`, `  suggested_message: ${msg}`, `  safe_to_apply: ${warnings.length === 0}`, formatRows("filesets", filesets, "fileset"), formatRows("warnings", warnings, "warning"), `commands[1]{command}:`, `  ${command}`].join("\n");
      return ok(body + next([`jj_commit({repo:"${repo.alias ?? "current"}",mode:"filesets",message:"${msg.replaceAll('"', '\\"')}",filesets:${JSON.stringify(filesets)},confirm:true,dryRun:true})`]), { repo, files, filesets, message: msg, warnings });
    },
  });

  pi.registerTool({
    name: "jj_commit",
    label: "Jujutsu AXI: Commit",
    description: "Safely run non-interactive `jj commit -m ... [FILESETS]...` for all, explicit filesets, or current-session paths.",
    promptSnippet: "Use jj_commit for explicit confirmed Jujutsu commits. Requires confirm:true unless dryRun:true.",
    promptGuidelines: ["Prefer mode=filesets with explicit paths when attribution is ambiguous.", "Never use for push.", "Run jj_plan first for non-trivial commits."],
    parameters: Type.Object({ repo: Repo, mode: Type.Union([Type.Literal("all"), Type.Literal("filesets"), Type.Literal("session"), Type.Literal("planned")]), message: Type.String(), filesets: Type.Optional(Type.Array(Type.String())), session: Type.Optional(Type.String()), planId: Type.Optional(Type.String()), confirm: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()) }),
    execute: async (id: string, p: CommitParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      if (!p.dryRun && !p.confirm) throw new Error("jj_commit requires confirm:true unless dryRun:true.");
      const files = changedFiles(repo);
      const filesets = p.mode === "all" ? [] : (p.filesets ?? files.map((f) => f.path));
      if ((p.mode === "filesets" || p.mode === "planned") && filesets.length === 0) throw new Error("jj_commit mode=filesets/planned requires non-empty filesets.");
      if (p.mode === "session") throw new Error("jj_commit mode=session needs path-touch attribution wiring; use mode=filesets for MVP.");
      const args = ["commit", "-m", p.message, ...filesets];
      const command = ["jj", "--repository", repo.root, "--no-pager", ...args].map(shellQuote).join(" ");
      if (p.dryRun) return ok([`dry_run:`, `  action: commit`, `  repo: ${repo.root}`, `  would_run: ${command}`, formatRows("filesets", filesets, "fileset")].join("\n"), { repo, args, command, dryRun: true });
      const out = requireJj(repo, args);
      appendTouch(repo, { sessionFile: sessionId(ctx), sessionName: stringOrUndefined(ctx?.sessionManager?.getSessionName?.()), leafEntryId: stringOrUndefined(ctx?.sessionManager?.getLeafId?.()), toolCallId: id, toolName: "jj_commit", operation: "jj_commit", paths: filesets.length ? filesets : files.map((f) => f.path) });
      return ok([`commit:`, `  changed: true`, `  command: ${command}`, `output: |-`, ...indent((out.stdout || out.stderr).trim())].join("\n") + next([`jj_workspace({repo:"${repo.alias ?? "current"}"})`]), { repo, args, command });
    },
  });

  pi.registerTool({
    name: "jj_change",
    label: "Jujutsu AXI: Change",
    description: "Lower-level safe Jujutsu change operations: describe, new, and non-interactive split/squash planning.",
    promptSnippet: "Use jj_change for confirmed describe/new operations; commit most work with jj_commit.",
    promptGuidelines: ["Only describe and new are MVP-safe.", "split/squash require explicit filesets and are guarded.", "Mutations require confirm:true unless dryRun:true."],
    parameters: Type.Object({ repo: Repo, action: Type.Union([Type.Literal("describe"), Type.Literal("new"), Type.Literal("split"), Type.Literal("squash")]), message: Type.Optional(Type.String()), filesets: Type.Optional(Type.Array(Type.String())), from: Type.Optional(Type.String()), into: Type.Optional(Type.String()), confirm: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()) }),
    execute: async (_id: string, p: ChangeParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      if (!p.dryRun && !p.confirm) throw new Error("jj_change requires confirm:true unless dryRun:true.");
      let args: string[];
      if (p.action === "describe") { if (!p.message) throw new Error("jj_change action=describe requires message."); args = ["describe", "-m", p.message]; }
      else if (p.action === "new") args = ["new", ...(p.message ? ["-m", p.message] : [])];
      else if (p.action === "split") { if (!p.filesets?.length || !p.message) throw new Error("jj_change action=split requires message and filesets; interactive split is forbidden."); args = ["split", "-m", p.message, ...p.filesets]; }
      else throw new Error("jj_change action=squash is deferred; use explicit jj skill guidance/manual command for now.");
      const command = ["jj", "--repository", repo.root, "--no-pager", ...args].map(shellQuote).join(" ");
      if (p.dryRun) return ok(`dry_run:\n  action: ${p.action}\n  would_run: ${command}`, { repo, args, command, dryRun: true });
      const out = requireJj(repo, args);
      return ok([`change:`, `  action: ${p.action}`, `  command: ${command}`, `output: |-`, ...indent((out.stdout || out.stderr).trim())].join("\n"), { repo, args, command });
    },
  });

  pi.registerCommand("jj", { description: "Show Jujutsu AXI extension status", handler: async (_args, ctx) => ctx.ui.notify("Jujutsu AXI loaded. Use jj_workspace, jj_changes, jj_plan, jj_commit, and jj_change.", "info") });
}

function commandResult(repo: ReturnType<typeof resolveRepo>, args: string[], full?: boolean) {
  const out = runJj(repo, args);
  const raw = (out.stdout || out.stderr).trim();
  const tr = truncate(raw, undefined, full);
  if (out.code !== 0) throw new Error(`jj failed (${out.code}): ${raw}`);
  return ok([`command: ${out.command}`, `truncated: ${tr.truncated}`, `output: |-`, ...indent(tr.text || "0 results")].join("\n"), { repo, args, command: out.command, truncated: tr.truncated });
}

function indent(text: string): string[] { return (text || "0 results").split(/\r?\n/).map((line) => `  ${line}`); }

function stringOrUndefined(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }

function suggestMessage(paths: string[], topic?: string): string {
  if (topic?.trim()) return topic.trim();
  if (!paths.length) return "chore: update workspace";
  if (paths.every((p) => p.startsWith("docs/") || p.endsWith(".md"))) return "docs: update documentation";
  if (paths.some((p) => p.includes("workflow"))) return "workflow: update orchestration";
  if (paths.some((p) => p.includes("obsidian"))) return "obsidian: update vault tooling";
  return "chore: update implementation";
}

export const __testing = { suggestMessage };
