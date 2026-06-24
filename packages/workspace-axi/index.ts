import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { classifyWorkspaceShellCommand, formatWorkspaceRows, queryWorkspace, quoteCell, workspaceCheck, workspacePackage, type WorkspaceCheckKind, type WorkspacePackageAction, type WorkspacePackageGroup, type WorkspaceProviderId, type WorkspaceQueryResult, type WorkspaceQueryView, type WorkspaceCheckResult, type WorkspacePackageResult } from "@oneopane/shared/workspace-axi";
import { okText, formatNextSteps } from "@oneopane/shared/axi";

type QueryParams = { path?: string; provider?: WorkspaceProviderId | "auto"; view?: WorkspaceQueryView; limit?: number; full?: boolean };
type CheckParams = { path?: string; provider?: WorkspaceProviderId | "auto"; kind?: WorkspaceCheckKind | "all"; recipeId?: string; dryRun?: boolean; confirm?: boolean; limit?: number; maxChars?: number; full?: boolean; timeoutMs?: number };
type PackageParams = { path?: string; provider?: WorkspaceProviderId | "auto"; action?: WorkspacePackageAction; packages?: string[]; group?: WorkspacePackageGroup; limit?: number; dryRun?: boolean; confirm?: boolean; planId?: string };

const Provider = Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("node"), Type.Literal("python"), Type.Literal("zig")]));
const Path = Type.Optional(Type.String({ description: "Safe relative path to a workspace directory or manifest." }));
const Limit = Type.Optional(Type.Number());
const Full = Type.Optional(Type.Boolean());
const View = Type.Optional(Type.Union([Type.Literal("overview"), Type.Literal("scripts"), Type.Literal("dependencies"), Type.Literal("checks"), Type.Literal("toolchain")]));
const CheckKind = Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("build"), Type.Literal("test"), Type.Literal("typecheck"), Type.Literal("lint"), Type.Literal("fmt"), Type.Literal("check")]));
const PackageAction = Type.Optional(Type.Union([Type.Literal("list"), Type.Literal("add"), Type.Literal("remove"), Type.Literal("update")]));
const PackageGroup = Type.Optional(Type.Union([Type.Literal("dependencies"), Type.Literal("dev"), Type.Literal("optional"), Type.Literal("peer")]));

function rootFrom(ctx: { cwd?: string } | undefined): string {
  return ctx?.cwd ?? process.cwd();
}

function displayPath(path: string): string {
  return path === "." ? "root" : path;
}

function formatQuery(result: WorkspaceQueryResult, limit: number): string {
  const base = [`workspace_query:`, `  scope: ${result.scope}`, `  view: ${result.view}`, `  manifests: ${result.totals.manifests}`, `  scripts: ${result.totals.scripts}`, `  dependencies: ${result.totals.dependencies}`, `  checks: ${result.totals.checks}`, `  truncated: ${result.truncated}`];
  if (result.view === "scripts") {
    const scripts = result.manifests.flatMap((m) => m.scripts.map((s) => `${s.provider},${s.manifestPath},${s.name},${quoteCell(s.command)}`)).slice(0, limit);
    return [...base, formatWorkspaceRows("scripts", ["provider", "manifest", "name", "command"], scripts)].join("\n") + formatNextSteps([`workspace_query({view:"checks"})`, `workspace_check({dryRun:true})`]);
  }
  if (result.view === "dependencies") {
    const deps = result.manifests.flatMap((m) => m.dependencies.map((d) => `${d.provider},${d.manifestPath},${d.group},${d.name},${quoteCell(d.version ?? "")}`)).slice(0, limit);
    return [...base, formatWorkspaceRows("dependencies", ["provider", "manifest", "group", "name", "version"], deps)].join("\n") + formatNextSteps([`workspace_package({action:"list"})`]);
  }
  if (result.view === "checks") {
    const checks = result.manifests.flatMap((m) => m.checks.map((c) => `${c.id},${c.kind},${displayPath(c.cwd)},${quoteCell(c.command)}`)).slice(0, limit);
    return [...base, formatWorkspaceRows("checks", ["id", "kind", "cwd", "argv"], checks)].join("\n") + formatNextSteps([`workspace_check({dryRun:true})`]);
  }
  if (result.view === "toolchain") {
    const toolchain = result.manifests.flatMap((m) => m.toolchain.map((t) => `${t.provider},${t.manifestPath},${t.key},${quoteCell(t.value)}`)).slice(0, limit);
    return [...base, formatWorkspaceRows("toolchain", ["provider", "manifest", "key", "value"], toolchain)].join("\n");
  }
  const overview = result.manifests.slice(0, limit).map((m) => `${m.provider},${m.path},${quoteCell(m.name ?? "-")},${m.manager ?? "-"},${m.scripts.length},${m.dependencies.length},${m.checks.length}`);
  return [...base, formatWorkspaceRows("manifests", ["provider", "path", "name", "manager", "scripts", "dependencies", "checks"], overview)].join("\n") + formatNextSteps([`workspace_query({view:"checks"})`, `workspace_query({view:"dependencies"})`]);
}

function formatCheck(result: WorkspaceCheckResult): string {
  const recipeRows = result.recipes.map((recipe) => `${recipe.id},${recipe.kind},${displayPath(recipe.cwd)},${quoteCell(recipe.command)}`);
  const base = [`workspace_check:`, `  scope: ${result.scope}`, `  mode: ${result.mode}`, `  recipes: ${result.recipes.length}`, `  runs: ${result.runs.length}`, `  truncated: ${result.truncated}`, formatWorkspaceRows("recipes", ["id", "kind", "cwd", "argv"], recipeRows)];
  if (result.mode !== "run") return base.join("\n") + formatNextSteps(result.recipes.slice(0, 2).map((r) => `workspace_check({recipeId:"${r.id}",confirm:true})`));
  const runRows = result.runs.map((run) => `${run.recipe.id},${run.status ?? "error"},${run.signal ?? "-"},${quoteCell(run.error ?? "")}`);
  const output = result.runs.flatMap((run) => {
    const stdout = run.stdout.trim();
    const stderr = run.stderr.trim();
    return [`output:${run.recipe.id}:`, `  status: ${run.status ?? "error"}`, ...(stdout ? [`  stdout: |-`, ...stdout.split("\n").map((line) => `    ${line}`)] : []), ...(stderr ? [`  stderr: |-`, ...stderr.split("\n").map((line) => `    ${line}`)] : [])];
  });
  return [...base, formatWorkspaceRows("runs", ["id", "status", "signal", "error"], runRows), ...output].join("\n");
}

function formatPackage(result: WorkspacePackageResult): string {
  const depRows = result.dependencies.map((d) => `${d.provider},${d.manifestPath},${d.group},${d.name},${quoteCell(d.version ?? "")}`);
  const base = [`workspace_package:`, `  scope: ${result.scope}`, `  action: ${result.action}`, `  dependencies: ${result.dependencies.length}`, `  plan_id: ${result.planId ?? "-"}`, `  apply_deferred: ${result.applyDeferred}`, `  truncated: ${result.truncated}`, formatWorkspaceRows("dependencies", ["provider", "manifest", "group", "name", "version"], depRows)];
  if (result.action === "list") return base.join("\n") + formatNextSteps([`workspace_package({action:"add",packages:["<name>"],dryRun:true})`]);
  const commandRows = result.commands.map((c) => `${c.provider},${displayPath(c.cwd)},${c.supported},${quoteCell(c.command)},${quoteCell(c.reason ?? "")}`);
  const warningRows = result.warnings.map((w) => quoteCell(w));
  return [...base, formatWorkspaceRows("commands", ["provider", "cwd", "supported", "argv", "reason"], commandRows), formatWorkspaceRows("warnings", ["warning"], warningRows)].join("\n");
}

export const __testing = { classifyWorkspaceShellCommand, formatQuery, formatCheck, formatPackage };

export default function registerWorkspaceAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input?.command === "string" ? event.input.command : "";
    const classified = classifyWorkspaceShellCommand(command);
    if (!classified) return undefined;
    return { block: true, reason: classified.reason };
  });

  pi.registerTool({
    name: "workspace_query",
    label: "Workspace AXI: Query",
    description: "Detect package manifests and summarize scripts, dependencies, checks, and toolchains for Bun/Node, Python/uv, and Zig workspaces.",
    promptSnippet: "Use workspace_query for compact workspace/package overviews before running package-manager or test commands.",
    promptGuidelines: ["Read-only workspace inspection.", "Use safe relative paths only.", "Supported providers in MVP: Bun/Node package.json, Python pyproject/uv, and Zig build.zig/build.zig.zon."],
    parameters: Type.Object({ path: Path, provider: Provider, view: View, limit: Limit, full: Full }),
    execute: async (_id: string, p: QueryParams, _signal, _onUpdate, ctx) => {
      const result = queryWorkspace({ root: rootFrom(ctx), ...p });
      return okText(formatQuery(result, p.limit ?? 50), { ...result });
    },
  });

  pi.registerTool({
    name: "workspace_check",
    label: "Workspace AXI: Check",
    description: "Plan and optionally run bounded, known check recipes using argv arrays: Bun scripts/typecheck/test, Python pytest/ruff/mypy/pyright/uv, and Zig build/test/fmt.",
    promptSnippet: "Use workspace_check instead of raw package-manager, pytest, ruff, mypy, pyright, or zig build/test/fmt shell commands.",
    promptGuidelines: ["No arbitrary shell strings; recipes use argv arrays.", "Omitting confirm returns a plan. Use dryRun:true to inspect and confirm:true to run.", "Output is bounded; narrow with provider, kind, path, or recipeId."],
    parameters: Type.Object({ path: Path, provider: Provider, kind: CheckKind, recipeId: Type.Optional(Type.String()), dryRun: Type.Optional(Type.Boolean()), confirm: Type.Optional(Type.Boolean()), limit: Limit, maxChars: Limit, full: Full, timeoutMs: Limit }),
    execute: async (_id: string, p: CheckParams, _signal, _onUpdate, ctx) => {
      const result = workspaceCheck({ root: rootFrom(ctx), ...p });
      return okText(formatCheck(result), { ...result });
    },
  });

  pi.registerTool({
    name: "workspace_package",
    label: "Workspace AXI: Package",
    description: "Query dependencies and produce safe dry-run package-operation plans for Bun/Node, Python/uv, and Zig workspaces.",
    promptSnippet: "Use workspace_package for dependency queries and dry-run package add/remove/update plans.",
    promptGuidelines: ["Read/list by default.", "Package operations produce argv plans and are apply-deferred in the MVP.", "Package specs are validated and passed as argv elements, never shell strings."],
    parameters: Type.Object({ path: Path, provider: Provider, action: PackageAction, packages: Type.Optional(Type.Array(Type.String())), group: PackageGroup, limit: Limit, dryRun: Type.Optional(Type.Boolean()), confirm: Type.Optional(Type.Boolean()), planId: Type.Optional(Type.String()) }),
    execute: async (_id: string, p: PackageParams, _signal, _onUpdate, ctx) => {
      const result = workspacePackage({ root: rootFrom(ctx), ...p });
      return okText(formatPackage(result), { ...result });
    },
  });
}
