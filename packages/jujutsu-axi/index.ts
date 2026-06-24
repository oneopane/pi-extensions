import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve as resolvePath } from "node:path";
import { Type } from "typebox";
import { appendTouch, appendWorkspaceSelection, changedFiles, classifyOwnership, DEFAULT_LIMIT, formatRows, isJjShellCommand, latestWorkspaceSelection, loadPlan, makePlanId, next, ok, parseConflictList, parseWorkspaceList, pathIsMissingOrEmpty, readTouches, requireJj, resolveRepo, runJj, savePlan, sessionId, shellQuote, splitChangeRange, truncate, tryJj, updatePlan, type RepoInfo, type RepoRef, type WorkspaceInfo } from "./src/core";

type DashboardParams = { repo?: RepoRef; view?: "current" | "status" | "diff_summary" | "stack" | "log" | "bookmarks" | "operations" | "workspaces" | "health" | "merge_survey" | "merge_status" | "cleanup"; targetBookmark?: string; planId?: string; revset?: string; revisions?: string[]; fileset?: string; includeStale?: boolean; limit?: number; full?: boolean };
type WorkspaceParams = { repo?: RepoRef; scope?: "summary" | "status" | "diff_summary" | "stack" | "log" | "bookmarks" | "operations" | "workspaces" | "health" | "merge_survey" | "merge_status" | "cleanup"; revset?: string; revisions?: string[]; fileset?: string; targetBookmark?: string; planId?: string; limit?: number; full?: boolean };
type ChangesParams = { repo?: RepoRef; mode?: "summary" | "diff" | "ownership" | "groups"; revset?: string; revisions?: string[]; fileset?: string; session?: "current" | string; limit?: number; full?: boolean };
type WorkspaceRange = { workspace: string; range: string; action?: "rebase-direct" | "duplicate-then-rebase" };
type PlanParams = { repo?: RepoRef; goal: "commit_current_session" | "commit_all" | "split_by_path" | "split_by_session" | "describe_current" | "handoff" | "workspace_merge"; session?: "current" | string; topic?: string; filesets?: string[]; workspaceOrder?: string[]; workspaceRanges?: WorkspaceRange[]; targetBookmark?: string; destination?: string; finalAction?: "none" | "move_bookmark" | "move_bookmark_and_new"; full?: boolean };
type CommitParams = { repo?: RepoRef; mode: "all" | "filesets" | "session" | "planned"; message: string; filesets?: string[]; session?: "current" | string; planId?: string; confirm?: boolean; dryRun?: boolean };
type ChangeParams = { repo?: RepoRef; action: "describe" | "new" | "split" | "squash"; message?: string; filesets?: string[]; from?: string; into?: string; confirm?: boolean; dryRun?: boolean };
type WorkspaceSelectParams = { repo?: RepoRef; workspace: string };
type WorkspaceCreateParams = { repo?: RepoRef; name?: string; path: string; base?: string; select?: boolean; confirm?: boolean; dryRun?: boolean };
type WorkspaceMergeParams = { repo?: RepoRef; planId: string; phase?: "next" | "duplicate" | "rebase" | "resolve_begin" | "resolve_squash" | "finalize" | "new_working_change"; conflictChange?: string; confirm?: boolean; dryRun?: boolean };
type ConflictsParams = { repo?: RepoRef; mode?: "list" | "context" | "ready"; fileset?: string; limit?: number; full?: boolean };

type MergeStep = { phase: "duplicate" | "rebase" | "resolve_begin" | "resolve_squash" | "finalize" | "new_working_change"; workspace?: string; range?: string; args: string[]; command: string; placeholder?: boolean };

const Repo = Type.Optional(Type.String({ description: "Repo alias such as current, code, docs, or a safe absolute repo path." }));
const Full = Type.Optional(Type.Boolean());
const Limit = Type.Optional(Type.Number());

export default function registerJujutsuAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input.command === "string" ? event.input.command : "";
    if (!isJjShellCommand(command)) return undefined;
    return { block: true, reason: "Direct `jj` shell commands are blocked. Use jj_dashboard, jj_changes, jj_plan, jj_commit, jj_change, or workspace-specific jj tools so Jujutsu operations stay non-interactive, attributed, and auditable." };
  });

  pi.registerTool({
    name: "jj_dashboard",
    label: "Jujutsu AXI: Dashboard",
    description: "Read-only Jujutsu dashboard: current status+diff, stack/revset diagnosis, logs, bookmarks, workspaces, health, merge survey/status, and cleanup views.",
    promptSnippet: "Use jj_dashboard for compact Jujutsu situational awareness before planning or mutating workspaces/changes.",
    promptGuidelines: ["Prefer view=current as the default status+diff dashboard.", "Use view=stack when the user pastes commit IDs or asks why a stack looks weird.", "Use view=merge_survey before workspace merge planning.", "This tool is read-only and returns bounded summaries with next steps."],
    parameters: Type.Object({ repo: Repo, view: Type.Optional(Type.Union([Type.Literal("current"), Type.Literal("status"), Type.Literal("diff_summary"), Type.Literal("stack"), Type.Literal("log"), Type.Literal("bookmarks"), Type.Literal("operations"), Type.Literal("workspaces"), Type.Literal("health"), Type.Literal("merge_survey"), Type.Literal("merge_status"), Type.Literal("cleanup")])), targetBookmark: Type.Optional(Type.String()), planId: Type.Optional(Type.String()), revset: Type.Optional(Type.String()), revisions: Type.Optional(Type.Array(Type.String())), fileset: Type.Optional(Type.String()), includeStale: Type.Optional(Type.Boolean()), limit: Limit, full: Full }),
    execute: async (_id: string, p: DashboardParams, _signal, _onUpdate, ctx) => dashboardResult(p, ctx),
  });

  pi.registerTool({
    name: "jj_workspace",
    label: "Jujutsu AXI: Workspace (compat)",
    description: "Compatibility alias for jj_dashboard. Inspect current status, logs, bookmarks, operations, workspaces, health, and merge views.",
    promptSnippet: "Prefer jj_dashboard for new work; jj_workspace remains as a compatibility alias.",
    promptGuidelines: ["Prefer jj_dashboard({view:\"current\"}) for a compact status+diff dashboard.", "This tool is read-only."],
    parameters: Type.Object({ repo: Repo, scope: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("status"), Type.Literal("diff_summary"), Type.Literal("stack"), Type.Literal("log"), Type.Literal("bookmarks"), Type.Literal("operations"), Type.Literal("workspaces"), Type.Literal("health"), Type.Literal("merge_survey"), Type.Literal("merge_status"), Type.Literal("cleanup")])), revset: Type.Optional(Type.String()), revisions: Type.Optional(Type.Array(Type.String())), fileset: Type.Optional(Type.String()), targetBookmark: Type.Optional(Type.String()), planId: Type.Optional(Type.String()), limit: Limit, full: Full }),
    execute: async (_id: string, p: WorkspaceParams, _signal, _onUpdate, ctx) => dashboardResult({ repo: p.repo, view: workspaceScopeToDashboardView(p.scope), revset: p.revset, revisions: p.revisions, fileset: p.fileset, targetBookmark: p.targetBookmark, planId: p.planId, limit: p.limit, full: p.full }, ctx),
  });

  pi.registerTool({
    name: "jj_changes",
    label: "Jujutsu AXI: Changes",
    description: "Analyze Jujutsu changed files, diffs, revset diffs, and path-level session/workspace ownership.",
    promptSnippet: "Use jj_changes to inventory changes, inspect a commit/revset diff, and check whether current-session commit is safe.",
    promptGuidelines: ["Use mode=ownership before session commits.", "Use mode=diff with revset or revisions when inspecting pasted commits.", "Path-level attribution cannot split shared-file hunks; shared paths require explicit review.", "This tool is read-only."],
    parameters: Type.Object({ repo: Repo, mode: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("diff"), Type.Literal("ownership"), Type.Literal("groups")])), revset: Type.Optional(Type.String()), revisions: Type.Optional(Type.Array(Type.String())), fileset: Type.Optional(Type.String()), session: Type.Optional(Type.String()), limit: Limit, full: Full }),
    execute: async (_id: string, p: ChangesParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const mode = p.mode ?? "summary";
      if (mode === "diff") return commandResult(repo, ["diff", ...diffRevsetArgs(p), ...(p.fileset ? [p.fileset] : [])], p.full);
      const files = changedFiles(repo);
      const current = p.session === "current" || !p.session ? sessionId(ctx) : p.session;
      const selected = latestWorkspaceSelection(repo, sessionId(ctx));
      const ownership = classifyOwnership(files, readTouches(repo), current, selected?.workspaceName);
      const rows = ownership.map((f) => `${f.status},${f.path},${f.ownership},${f.sessions.join("|") || "-"},${f.workspaces.join("|") || "-"}`);
      const body = [`changes:`, `  repo: ${repo.alias ?? repo.source}`, `  files_changed: ${files.length}`, `  attribution: path-level`, `  selected_workspace: ${selected?.workspaceName ?? "-"}`, formatRows("files", rows.slice(0, p.limit ?? DEFAULT_LIMIT), "status,path,ownership,sessions,workspaces")].join("\n");
      return ok(body + next([`jj_plan({repo:"${repo.alias ?? "current"}",goal:"commit_current_session"})`]), { repo, files, ownership });
    },
  });

  pi.registerTool({
    name: "jj_plan",
    label: "Jujutsu AXI: Plan",
    description: "Plan safe non-interactive Jujutsu commit/split/describe/handoff and workspace-merge workflows with exact commands where possible.",
    promptSnippet: "Use jj_plan before committing, reshaping, or merging Jujutsu workspaces.",
    promptGuidelines: ["Read-only planning tool.", "Use goal=commit_current_session for agent-owned changes.", "Use goal=workspace_merge after jj_dashboard({view:\"merge_survey\"}).", "If shared paths are reported, do not auto-commit them."],
    parameters: Type.Object({ repo: Repo, goal: Type.Union([Type.Literal("commit_current_session"), Type.Literal("commit_all"), Type.Literal("split_by_path"), Type.Literal("split_by_session"), Type.Literal("describe_current"), Type.Literal("handoff"), Type.Literal("workspace_merge")]), session: Type.Optional(Type.String()), topic: Type.Optional(Type.String()), filesets: Type.Optional(Type.Array(Type.String())), workspaceOrder: Type.Optional(Type.Array(Type.String())), workspaceRanges: Type.Optional(Type.Array(Type.Object({ workspace: Type.String(), range: Type.String(), action: Type.Optional(Type.Union([Type.Literal("rebase-direct"), Type.Literal("duplicate-then-rebase")])) }))), targetBookmark: Type.Optional(Type.String()), destination: Type.Optional(Type.String()), finalAction: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("move_bookmark"), Type.Literal("move_bookmark_and_new")])), full: Full }),
    execute: async (_id: string, p: PlanParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      if (p.goal === "workspace_merge") return workspaceMergePlan(repo, p);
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
      return ok([`commit:`, `  changed: true`, `  command: ${command}`, `output: |-`, ...indent((out.stdout || out.stderr).trim())].join("\n") + next([`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"current"})`]), { repo, args, command });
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

  pi.registerTool({
    name: "jj_workspace_select",
    label: "Jujutsu AXI: Workspace Select",
    description: "Bind the current Pi session to a Jujutsu workspace so later jj_* calls can warn and default ergonomically.",
    promptSnippet: "Use jj_workspace_select when the user chooses a workspace lane for this Pi session.",
    promptGuidelines: ["Selection writes Pi metadata outside the repo only.", "Refuses stale or unknown workspaces.", "Use jj_dashboard({view:\"workspaces\"}) first when unsure."],
    parameters: Type.Object({ repo: Repo, workspace: Type.String() }),
    execute: async (_id: string, p: WorkspaceSelectParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const workspaces = workspaceInfos(repo);
      const selected = workspaces.find((w) => w.name === p.workspace || w.path === p.workspace);
      if (!selected) throw new Error(`Unknown jj workspace: ${p.workspace}`);
      if (selected.stale) throw new Error(`Refusing to select stale/missing workspace: ${selected.name}`);
      appendWorkspaceSelection(repo, { sessionFile: sessionId(ctx), sessionName: stringOrUndefined(ctx?.sessionManager?.getSessionName?.()), workspaceName: selected.name, workspaceRoot: selected.path });
      const body = [`workspace_select:`, `  repo: ${repo.alias ?? repo.source}`, `  selected: ${selected.name}`, `  path: ${selected.path ?? "-"}`].join("\n");
      return ok(body + next([`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"current"})`, `jj_changes({repo:"${repo.alias ?? "current"}",mode:"ownership"})`]), { repo, selected });
    },
  });

  pi.registerTool({
    name: "jj_workspace_create",
    label: "Jujutsu AXI: Workspace Create",
    description: "Create a Jujutsu task workspace with dry-run/confirm safety and optional Pi session selection.",
    promptSnippet: "Use jj_workspace_create for confirmed task workspace creation after previewing the exact command.",
    promptGuidelines: ["Requires confirm:true unless dryRun:true.", "Refuses existing non-empty paths.", "Prefer explicit names and configured/sibling workspace paths."],
    parameters: Type.Object({ repo: Repo, name: Type.Optional(Type.String()), path: Type.String(), base: Type.Optional(Type.String()), select: Type.Optional(Type.Boolean()), confirm: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()) }),
    execute: async (id: string, p: WorkspaceCreateParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      if (!p.dryRun && !p.confirm) throw new Error("jj_workspace_create requires confirm:true unless dryRun:true.");
      const dest = resolvePath(repo.root, p.path);
      if (!pathIsMissingOrEmpty(dest)) throw new Error(`Workspace path already exists and is not empty: ${dest}`);
      const args = ["workspace", "add", ...(p.name ? ["--name", p.name] : []), ...(p.base ? ["--revision", p.base] : []), dest];
      const command = ["jj", "--repository", repo.root, "--no-pager", ...args].map(shellQuote).join(" ");
      if (p.dryRun) return ok([`dry_run:`, `  action: workspace_create`, `  repo: ${repo.root}`, `  path: ${dest}`, `  would_run: ${command}`].join("\n"), { repo, args, command, dryRun: true });
      const out = requireJj(repo, args);
      if (p.select && p.name) appendWorkspaceSelection(repo, { sessionFile: sessionId(ctx), sessionName: stringOrUndefined(ctx?.sessionManager?.getSessionName?.()), workspaceName: p.name, workspaceRoot: dest });
      appendTouch(repo, { sessionFile: sessionId(ctx), sessionName: stringOrUndefined(ctx?.sessionManager?.getSessionName?.()), leafEntryId: stringOrUndefined(ctx?.sessionManager?.getLeafId?.()), toolCallId: id, toolName: "jj_workspace_create", operation: "workspace_create", paths: [dest], workspaceName: p.name, workspaceRoot: dest });
      return ok([`workspace_create:`, `  changed: true`, `  command: ${command}`, `output: |-`, ...indent((out.stdout || out.stderr).trim())].join("\n") + next([`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"workspaces"})`]), { repo, args, command });
    },
  });

  pi.registerTool({
    name: "jj_workspace_merge",
    label: "Jujutsu AXI: Workspace Merge",
    description: "Apply one reviewed workspace-merge plan phase at a time: duplicate, rebase, resolve, finalize, or create a fresh working change.",
    promptSnippet: "Use jj_workspace_merge only after reviewing jj_plan({goal:\"workspace_merge\"}).",
    promptGuidelines: ["Requires a planId from jj_plan.", "Use dryRun:true before confirm:true.", "Stops on jj errors/conflicts and points back to dashboard/conflicts."],
    parameters: Type.Object({ repo: Repo, planId: Type.String(), phase: Type.Optional(Type.Union([Type.Literal("next"), Type.Literal("duplicate"), Type.Literal("rebase"), Type.Literal("resolve_begin"), Type.Literal("resolve_squash"), Type.Literal("finalize"), Type.Literal("new_working_change")])), conflictChange: Type.Optional(Type.String()), confirm: Type.Optional(Type.Boolean()), dryRun: Type.Optional(Type.Boolean()) }),
    execute: async (id: string, p: WorkspaceMergeParams, _signal, _onUpdate, ctx) => {
      const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
      const phase = p.phase ?? "next";
      if (!p.dryRun && !p.confirm) throw new Error("jj_workspace_merge requires confirm:true unless dryRun:true.");
      const plan = loadPlan(repo, p.planId);
      if (plan.kind !== "workspace_merge") throw new Error(`Plan ${p.planId} is not a workspace_merge plan.`);
      let selected = mergePhaseSteps(plan.data.steps, phase, completedPhases(plan.data));
      if (!selected.length && phase === "resolve_begin") {
        if (!p.conflictChange) throw new Error("jj_workspace_merge phase=resolve_begin requires conflictChange.");
        selected = [makeStep(repo, "resolve_begin", undefined, undefined, ["new", p.conflictChange])];
      }
      if (!selected.length && phase === "resolve_squash") {
        const conflicts = conflictInfos(repo);
        if (conflicts.length) throw new Error(`Refusing resolve_squash while ${conflicts.length} conflicts remain.`);
        selected = [makeStep(repo, "resolve_squash", undefined, undefined, ["squash"])];
      }
      if (!selected.length) throw new Error(`Plan ${p.planId} has no executable ${phase} steps.`);
      if (selected.some((s) => s.placeholder)) throw new Error(`Plan ${p.planId} phase ${phase} still contains placeholders; regenerate the plan with concrete workspaceRanges or continue manually.`);
      if (p.dryRun) return ok([`dry_run:`, `  action: workspace_merge`, `  plan_id: ${p.planId}`, `  phase: ${phase}`, formatRows("commands", selected.map((s) => s.command), "command")].join("\n"), { repo, plan, phase, steps: selected, dryRun: true });
      const outputs = selected.map((step) => requireJj(repo, step.args));
      const completedPhase = selected[0]?.phase ?? phase;
      const completedRows = Array.isArray(plan.data.completedPhases) ? plan.data.completedPhases as Record<string, unknown>[] : [];
      updatePlan(repo, { ...plan, data: { ...plan.data, completedPhases: [...completedRows, { phase: completedPhase, timestamp: Date.now(), commands: selected.map((s) => s.command), outputs: outputs.map((out) => (out.stdout || out.stderr).trim()) }] } });
      appendTouch(repo, { sessionFile: sessionId(ctx), sessionName: stringOrUndefined(ctx?.sessionManager?.getSessionName?.()), leafEntryId: stringOrUndefined(ctx?.sessionManager?.getLeafId?.()), toolCallId: id, toolName: "jj_workspace_merge", operation: `workspace_merge_${completedPhase}`, paths: [] });
      const body = [`workspace_merge:`, `  changed: true`, `  plan_id: ${p.planId}`, `  phase: ${completedPhase}`, formatRows("commands", selected.map((s) => s.command), "command"), `output: |-`, ...indent(outputs.map((out) => (out.stdout || out.stderr).trim()).filter(Boolean).join("\n") || "0 results")].join("\n");
      return ok(body + next([`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"merge_status",planId:"${p.planId}"})`, `jj_conflicts({repo:"${repo.alias ?? "current"}",mode:"list"})`]), { repo, plan, phase, steps: selected });
    },
  });

  pi.registerTool({
    name: "jj_conflicts",
    label: "Jujutsu AXI: Conflicts",
    description: "Inspect Jujutsu conflict state with bounded list/context/ready views.",
    promptSnippet: "Use jj_conflicts when workspace merge/rebase phases stop or before guarded conflict resolution.",
    promptGuidelines: ["This tool is read-only.", "Use mode=list first, then mode=context for selected files.", "Do not squash conflict resolutions until the user confirms the exact operation."],
    parameters: Type.Object({ repo: Repo, mode: Type.Optional(Type.Union([Type.Literal("list"), Type.Literal("context"), Type.Literal("ready")])), fileset: Type.Optional(Type.String()), limit: Limit, full: Full }),
    execute: async (_id: string, p: ConflictsParams, _signal, _onUpdate, ctx) => conflictsResult(resolveRepo(p.repo, ctx?.cwd ?? process.cwd()), p),
  });

  pi.registerCommand("jj", { description: "Show Jujutsu AXI extension status", handler: async (_args, ctx) => ctx.ui.notify("Jujutsu AXI loaded. Use jj_dashboard, jj_changes, jj_plan, jj_commit, jj_change, and workspace tools.", "info") });
}

function workspaceScopeToDashboardView(scope?: WorkspaceParams["scope"]): DashboardParams["view"] {
  if (!scope || scope === "summary") return "current";
  return scope;
}

function dashboardResult(p: DashboardParams, ctx: any) {
  const repo = resolveRepo(p.repo, ctx?.cwd ?? process.cwd());
  const view = p.view ?? "current";
  const limit = p.limit ?? DEFAULT_LIMIT;
  if (view === "status") return commandResult(repo, ["status", ...(p.fileset ? [p.fileset] : [])], p.full);
  if (view === "log") return commandResult(repo, ["log", "-r", p.revset ?? "::@", "--limit", String(limit)], p.full);
  if (view === "bookmarks") return commandResult(repo, ["bookmark", "list"], p.full);
  if (view === "operations") return commandResult(repo, ["op", "log", "--limit", String(limit)], p.full);
  if (view === "diff_summary") return diffSummaryResult(repo, p);
  if (view === "stack") return stackDashboard(repo, p);
  if (view === "workspaces") return workspacesDashboard(repo, p);
  if (view === "health") return healthDashboard(repo, p, ctx);
  if (view === "merge_survey") return mergeSurveyDashboard(repo, p);
  if (view === "merge_status") return mergeStatusDashboard(repo, p);
  if (view === "cleanup") return cleanupDashboard(repo, p);
  return currentDashboard(repo, p, ctx);
}

function currentDashboard(repo: RepoInfo, p: DashboardParams, ctx: any) {
  const limit = p.limit ?? DEFAULT_LIMIT;
  const status = requireJj(repo, ["status", ...(p.fileset ? [p.fileset] : [])]);
  const files = changedFiles(repo);
  const diff = tryJj(repo, ["diff", "--stat", ...(p.fileset ? [p.fileset] : [])]);
  const log = tryJj(repo, ["log", "-r", p.revset ?? "::@", "--limit", String(Math.min(5, limit))]);
  const selected = latestWorkspaceSelection(repo, sessionId(ctx));
  const conflicts = conflictInfos(repo);
  const rows = files.slice(0, limit).map((f) => `${f.status},${f.path}`);
  const body = [`dashboard:`, `  repo: ${repo.alias ?? repo.source}`, `  root: ${repo.root}`, `  view: current`, `  selected_workspace: ${selected?.workspaceName ?? "-"}`, `  changed_files: ${files.length}`, `  conflicts: ${conflicts.length}`, `status: |-`, ...indent(status.stdout.trim() || "0 results"), formatRows("files", rows, "status,path"), `diff_summary: |-`, ...indent(commandText(diff, p.full) || "0 results"), `recent_log: |-`, ...indent(commandText(log, p.full) || "0 results")].join("\n");
  const suggestions = [`jj_changes({repo:"${repo.alias ?? "current"}",mode:"ownership"})`, `jj_plan({repo:"${repo.alias ?? "current"}",goal:"commit_current_session"})`];
  if (workspaceInfos(repo).length > 1) suggestions.push(`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"merge_survey"})`);
  return ok(body + next(suggestions), { repo, files, conflicts, selectedWorkspace: selected });
}

function diffSummaryResult(repo: RepoInfo, p: DashboardParams) {
  const out = runJj(repo, ["diff", "--stat", ...diffRevsetArgs(p), ...(p.fileset ? [p.fileset] : [])]);
  const raw = commandText(out, p.full);
  if (out.code !== 0) throw new Error(`jj diff --stat failed (${out.code}): ${raw}`);
  return ok([`dashboard:`, `  repo: ${repo.alias ?? repo.source}`, `  view: diff_summary`, `  revset: ${revisionRevset(p) ?? "working-copy"}`, `command: ${out.command}`, `output: |-`, ...indent(raw || "0 results")].join("\n"), { repo, command: out.command });
}

function stackDashboard(repo: RepoInfo, p: DashboardParams) {
  const limit = p.limit ?? DEFAULT_LIMIT;
  const revisions = cleanRevisions(p.revisions).slice(0, Math.min(limit, 25));
  const revset = revisionRevset({ ...p, revisions }) ?? "::@";
  const log = runJj(repo, ["log", "-r", revset, "--limit", String(limit)]);
  const rawLog = commandText(log, p.full);
  if (log.code !== 0) throw new Error(`jj log failed (${log.code}): ${rawLog}`);
  const idTemplate = "change_id.short() ++ \"\\n\"";
  const heads = tryJj(repo, ["log", "-r", `heads(${revset})`, "--no-graph", "--template", idTemplate, "--limit", "10"]);
  const roots = tryJj(repo, ["log", "-r", `roots(${revset})`, "--no-graph", "--template", idTemplate, "--limit", "10"]);
  const topDown = revisions.length >= 2 ? tryJj(repo, ["log", "-r", `${revisions[revisions.length - 1]}::${revisions[0]}`, "--no-graph", "--template", idTemplate, "--limit", String(Math.max(limit, revisions.length + 2))]) : undefined;
  const signals = stackSignals(revisions, heads, roots, topDown);
  const statRows = revisions.slice(0, Math.min(10, limit)).map((rev) => {
    const stat = tryJj(repo, ["diff", "--stat", "-r", rev]);
    return `${rev},${stat.code === 0 ? oneLine(commandText(stat, false)) || "0 results" : `diff failed (${stat.code})`}`;
  });
  const body = [`stack:`, `  repo: ${repo.alias ?? repo.source}`, `  revset: ${revset}`, `  provided_revisions: ${revisions.length}`, `  log_command: ${log.command}`, formatRows("signals", signals, "signal"), `log: |-`, ...indent(rawLog || "0 results"), `heads: |-`, ...indent(heads.code === 0 ? commandText(heads, p.full) || "0 results" : `failed: ${commandText(heads, p.full)}`), `roots: |-`, ...indent(roots.code === 0 ? commandText(roots, p.full) || "0 results" : `failed: ${commandText(roots, p.full)}`), formatRows("diff_stats", statRows, "revision,stat")].join("\n");
  const nextCalls = revisions.length ? [`jj_changes({repo:"${repo.alias ?? "current"}",mode:"diff",revset:"${revisions[0]}",full:true})`] : [`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"stack",revset:"${revset}",full:true})`];
  return ok(body + next(nextCalls), { repo, revset, revisions, signals, commands: { log: log.command, heads: heads.command, roots: roots.command } });
}

function workspaceInfos(repo: RepoInfo): WorkspaceInfo[] {
  const out = tryJj(repo, ["workspace", "list"]);
  if (out.code !== 0) return [];
  return parseWorkspaceList(out.stdout || out.stderr);
}

function workspacesDashboard(repo: RepoInfo, p: DashboardParams) {
  const limit = p.limit ?? DEFAULT_LIMIT;
  const workspaces = workspaceInfos(repo).filter((w) => p.includeStale || !w.stale);
  const rows = workspaces.slice(0, limit).map((w) => `${w.name},${w.path ?? "-"},${w.current},${w.stale ? "stale" : "ok"}`);
  const body = [`dashboard:`, `  repo: ${repo.alias ?? repo.source}`, `  view: workspaces`, `  workspaces: ${workspaces.length}`, formatRows("workspaces", rows, "name,path,current,health")].join("\n");
  return ok(body + next([`jj_dashboard({repo:"${repo.alias ?? "current"}",view:"health"})`, `jj_dashboard({repo:"${repo.alias ?? "current"}",view:"merge_survey"})`]), { repo, workspaces });
}

function healthDashboard(repo: RepoInfo, p: DashboardParams, ctx: any) {
  const files = changedFiles(repo);
  const workspaces = workspaceInfos(repo);
  const conflicts = conflictInfos(repo);
  const selected = latestWorkspaceSelection(repo, sessionId(ctx));
  const warnings = [
    ...workspaces.filter((w) => w.stale).map((w) => `stale workspace: ${w.name}`),
    ...(conflicts.length ? [`conflicts present: ${conflicts.length}`] : []),
    ...(selected && workspaces.length && !workspaces.some((w) => w.name === selected.workspaceName) ? [`selected workspace not found: ${selected.workspaceName}`] : []),
  ];
  const body = [`dashboard:`, `  repo: ${repo.alias ?? repo.source}`, `  view: health`, `  changed_files: ${files.length}`, `  workspaces: ${workspaces.length}`, `  conflicts: ${conflicts.length}`, `  selected_workspace: ${selected?.workspaceName ?? "-"}`, formatRows("warnings", warnings, "warning")].join("\n");
  return ok(body + next([`jj_conflicts({repo:"${repo.alias ?? "current"}",mode:"list"})`, `jj_dashboard({repo:"${repo.alias ?? "current"}",view:"current"})`]), { repo, files, workspaces, conflicts, warnings });
}

function mergeSurveyDashboard(repo: RepoInfo, p: DashboardParams) {
  const workspaces = workspaceInfos(repo);
  const current = workspaces.find((w) => w.current);
  const rows = workspaces.slice(0, p.limit ?? DEFAULT_LIMIT).map((w) => {
    const action = w.stale ? "blocked-stale" : w.current ? "rebase-direct" : "duplicate-then-rebase";
    const warning = w.current ? "current workspace" : w.stale ? "missing/stale path" : "foreign workspace; duplicate before rebase";
    return `${w.name},-,0,${action},${warning}`;
  });
  const body = [`merge_survey:`, `  repo: ${repo.alias ?? repo.source}`, `  target_bookmark: ${p.targetBookmark ?? "main"}`, `  current_workspace: ${current?.name ?? "-"}`, `  strategy: duplicate foreign workspace commits, then rebase linearly`, formatRows("candidates", rows, "workspace,range,commits,action,warnings")].join("\n");
  return ok(body + next([`jj_plan({repo:"${repo.alias ?? "current"}",goal:"workspace_merge",targetBookmark:"${p.targetBookmark ?? "main"}"})`, `jj_dashboard({repo:"${repo.alias ?? "current"}",view:"health"})`]), { repo, workspaces, currentWorkspace: current });
}

function cleanupDashboard(repo: RepoInfo, p: DashboardParams) {
  const workspaces = workspaceInfos(repo);
  const candidates = workspaces.filter((w) => w.stale);
  const rows = candidates.slice(0, p.limit ?? DEFAULT_LIMIT).map((w) => `${w.name},${w.path ?? "-"},stale`);
  const body = [`dashboard:`, `  repo: ${repo.alias ?? repo.source}`, `  view: cleanup`, formatRows("candidates", rows, "workspace,path,reason")].join("\n");
  return ok(body, { repo, candidates });
}

function mergeStatusDashboard(repo: RepoInfo, p: DashboardParams) {
  if (!p.planId) throw new Error("jj_dashboard view=merge_status requires planId.");
  const plan = loadPlan(repo, p.planId);
  const steps = Array.isArray(plan.data.steps) ? plan.data.steps as MergeStep[] : [];
  const completed = completedPhases(plan.data);
  const rows = steps.map((s) => `${s.phase},${s.workspace ?? "-"},${completed.has(s.phase) ? "complete" : s.placeholder ? "placeholder" : "ready"},${s.command}`);
  const body = [`merge_status:`, `  repo: ${repo.alias ?? repo.source}`, `  plan_id: ${p.planId}`, `  created_at: ${plan.createdAt}`, formatRows("completed_phases", [...completed], "phase"), formatRows("steps", rows, "phase,workspace,state,command")].join("\n");
  return ok(body + next([`jj_workspace_merge({repo:"${repo.alias ?? "current"}",planId:"${p.planId}",phase:"next",dryRun:true})`]), { repo, plan });
}

function conflictInfos(repo: RepoInfo) {
  const out = tryJj(repo, ["resolve", "--list"]);
  if (out.code !== 0) return [];
  return parseConflictList(out.stdout || out.stderr);
}

function conflictsResult(repo: RepoInfo, p: ConflictsParams) {
  const mode = p.mode ?? "list";
  const conflicts = conflictInfos(repo);
  if (mode === "context") {
    const out = runJj(repo, ["diff", ...(p.fileset ? [p.fileset] : [])]);
    const raw = commandText(out, p.full);
    if (out.code !== 0) throw new Error(`jj diff failed (${out.code}): ${raw}`);
    return ok([`conflicts:`, `  repo: ${repo.alias ?? repo.source}`, `  mode: context`, `  files: ${conflicts.length}`, `context: |-`, ...indent(raw || "0 results")].join("\n"), { repo, conflicts, command: out.command });
  }
  const rows = conflicts.slice(0, p.limit ?? DEFAULT_LIMIT).map((c) => `${c.path},${c.raw}`);
  const body = [`conflicts:`, `  repo: ${repo.alias ?? repo.source}`, `  mode: ${mode}`, `  files: ${conflicts.length}`, `  ready: ${conflicts.length === 0}`, formatRows("items", rows, "path,raw")].join("\n");
  return ok(body, { repo, conflicts, ready: conflicts.length === 0 });
}

function workspaceMergePlan(repo: RepoInfo, p: PlanParams) {
  const id = makePlanId("wm");
  const target = p.targetBookmark ?? "main";
  const destination = p.destination ?? target;
  const workspaces = workspaceInfos(repo);
  const current = workspaces.find((w) => w.current)?.name;
  const warnings: string[] = [];
  if (!p.workspaceOrder?.length && (p.workspaceRanges?.length ?? workspaces.length) > 1) warnings.push("explicit workspaceOrder recommended before merging multiple workspaces");
  if (!p.workspaceRanges?.length) warnings.push("workspaceRanges are required for executable duplicate/rebase commands; merge_survey only identifies workspace lanes");
  const ranges = orderWorkspaceRanges(p.workspaceRanges ?? [], p.workspaceOrder);
  const steps: MergeStep[] = [];
  let previous = destination;
  for (const item of ranges) {
    const action = item.action ?? (item.workspace === current ? "rebase-direct" : "duplicate-then-rebase");
    const span = splitChangeRange(item.range);
    if (action === "duplicate-then-rebase") {
      steps.push(makeStep(repo, "duplicate", item.workspace, item.range, ["duplicate", item.range]));
      steps.push(makeStep(repo, "rebase", item.workspace, item.range, [], `jj --repository ${shellQuote(repo.root)} --no-pager rebase -s <dup-${item.workspace}-first> -d ${shellQuote(previous)}`, true));
      previous = `<dup-${item.workspace}-last>`;
    } else {
      steps.push(makeStep(repo, "rebase", item.workspace, item.range, ["rebase", "-s", span.first, "-d", previous]));
      previous = span.last;
    }
  }
  if (p.finalAction === "move_bookmark" || p.finalAction === "move_bookmark_and_new") steps.push(makeStep(repo, "finalize", undefined, undefined, ["bookmark", "set", target, "-r", previous], undefined, previous.startsWith("<")));
  if (p.finalAction === "move_bookmark_and_new") steps.push(makeStep(repo, "new_working_change", undefined, undefined, ["new", target], undefined, false));
  const safe = warnings.length === 0 && !steps.some((s) => s.placeholder);
  const stored = savePlan(repo, { id, kind: "workspace_merge", data: { targetBookmark: target, destination, workspaceOrder: p.workspaceOrder ?? [], workspaceRanges: ranges, finalAction: p.finalAction ?? "none", warnings, steps } });
  const rows = steps.map((s) => `${s.phase},${s.workspace ?? "-"},${s.placeholder ? "placeholder" : "ready"},${s.command}`);
  const body = [`plan:`, `  id: ${id}`, `  goal: workspace_merge`, `  repo: ${repo.alias ?? repo.source}`, `  target_bookmark: ${target}`, `  destination: ${destination}`, `  safe_to_apply: ${safe}`, formatRows("warnings", warnings, "warning"), formatRows("steps", rows, "phase,workspace,state,command")].join("\n");
  return ok(body + next([`jj_workspace_merge({repo:"${repo.alias ?? "current"}",planId:"${id}",phase:"next",dryRun:true})`, `jj_dashboard({repo:"${repo.alias ?? "current"}",view:"merge_status",planId:"${id}"})`]), { repo, plan: stored, warnings, steps, safeToApply: safe });
}

function orderWorkspaceRanges(ranges: WorkspaceRange[], order?: string[]): WorkspaceRange[] {
  if (!order?.length) return ranges;
  const rank = new Map(order.map((name, index) => [name, index]));
  return [...ranges].sort((a, b) => (rank.get(a.workspace) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.workspace) ?? Number.MAX_SAFE_INTEGER));
}

function makeStep(repo: RepoInfo, phase: MergeStep["phase"], workspace: string | undefined, range: string | undefined, args: string[], command?: string, placeholder = false): MergeStep {
  const rendered = command ?? ["jj", "--repository", repo.root, "--no-pager", ...args].map(shellQuote).join(" ");
  return { phase, workspace, range, args, command: rendered, placeholder };
}

function mergePhaseSteps(value: unknown, requested: WorkspaceMergeParams["phase"], completed = new Set<string>()): MergeStep[] {
  const steps = Array.isArray(value) ? value as MergeStep[] : [];
  if (requested && requested !== "next") return steps.filter((s) => s.phase === requested && !completed.has(s.phase));
  const first = steps.find((s) => !completed.has(s.phase)) ?? steps[0];
  return first ? steps.filter((s) => s.phase === first.phase && !completed.has(s.phase)) : [];
}

function completedPhases(data: Record<string, unknown>): Set<string> {
  const rows = Array.isArray(data.completedPhases) ? data.completedPhases as Array<{ phase?: unknown }> : [];
  return new Set(rows.map((row) => row.phase).filter((phase): phase is string => typeof phase === "string"));
}

function cleanRevisions(revisions?: string[]): string[] {
  return [...new Set((revisions ?? []).map((r) => r.trim()).filter(Boolean))];
}

function revisionRevset(p: Pick<DashboardParams, "revset" | "revisions">): string | undefined {
  if (p.revset?.trim()) return p.revset.trim();
  const revisions = cleanRevisions(p.revisions);
  return revisions.length ? revisions.join(" | ") : undefined;
}

function diffRevsetArgs(p: Pick<DashboardParams, "revset" | "revisions">): string[] {
  const revset = revisionRevset(p);
  return revset ? ["-r", revset] : [];
}

function stackSignals(revisions: string[], heads: { code: number; stdout: string; stderr: string }, roots: { code: number; stdout: string; stderr: string }, topDown?: { code: number; stdout: string; stderr: string }): string[] {
  const signals: string[] = [];
  if (!revisions.length) signals.push("no explicit revisions supplied; using revset only");
  if (heads.code !== 0) signals.push("could not compute stack heads");
  else if (countNonEmptyLines(heads.stdout || heads.stderr) > 1) signals.push("revset has multiple heads; history may be branching or disconnected");
  if (roots.code !== 0) signals.push("could not compute stack roots");
  else if (countNonEmptyLines(roots.stdout || roots.stderr) > 1) signals.push("revset has multiple roots; supplied revisions may not be one linear stack");
  if (topDown && topDown.code !== 0) signals.push("provided revisions do not form a simple top-down ancestor range");
  if (!signals.length) signals.push("0 obvious stack-shape issues detected");
  return signals;
}

function countNonEmptyLines(text: string): number { return text.split(/\r?\n/).filter((line) => line.trim()).length; }

function oneLine(text: string): string { return text.replace(/\s+/g, " ").trim(); }

function commandText(out: { stdout: string; stderr: string }, full?: boolean): string {
  return truncate((out.stdout || out.stderr).trim(), undefined, full).text;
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

export const __testing = { suggestMessage, workspaceScopeToDashboardView, orderWorkspaceRanges, revisionRevset, diffRevsetArgs };
