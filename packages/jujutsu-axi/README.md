# pi-jujutsu-axi

Session-aware AXI-style Pi tools for safe Jujutsu workflows.

See `DESIGN.md` for the workspace ergonomics roadmap, including cross-workspace merge/linearization design based on the duplicate-then-rebase workflow.

Tools:

- Bundled skill: `jujutsu-vcs` — extension-specific agent guidance for using the safe `jj_*` tool surface.
- `jj_dashboard` — read-only status+diff dashboard, stack/revset diagnosis, logs/bookmarks/ops, workspace overview/health, and merge survey/status views.
- `jj_workspace` — compatibility alias for older current-workspace dashboard calls.
- `jj_changes` — changed-file inventory, working-copy or revset diffs, and path/session/workspace ownership grouping.
- `jj_plan` — read-only commit/split/describe/handoff and workspace-merge planning with exact commands where possible.
- `jj_workspace_select` — bind the current Pi session to a validated Jujutsu workspace.
- `jj_workspace_create` — guarded task workspace creation with `dryRun:true`/`confirm:true` safety.
- `jj_workspace_merge` — guarded phase runner for reviewed workspace merge plans.
- `jj_conflicts` — read-only conflict list/context/ready dashboard.
- `jj_commit` — high-level safe `jj commit -m ... [FILESETS]...` helper.
- `jj_change` — lower-level `describe`, `new`, and guarded change-shaping helpers.

The package is intentionally centered on Jujutsu change management rather than a generic read/write split. The main goal is helping agents understand, commit, and merge workspace work without accidentally crossing session/workspace boundaries.

## Safety

- Read/planning tools are read-only.
- Mutating tools require `confirm:true`.
- `dryRun:true` validates and previews commands without mutation.
- No push or destructive operations in MVP.
- Interactive flags are never used.
- Session commits are path-level only; paths touched by multiple sessions are reported as shared and excluded/refused unless explicit filesets are provided.

## Repo resolution

Resolution prefers:

1. `repo:"current"` or omitted — nearest `jj workspace root` from the tool cwd.
2. Named aliases from nearest `.agent/project.json` under `repos`.
3. Legacy `docs` metadata when it points at a local docs repo.

Example project config:

```json
{
  "project": "rmh",
  "repos": {
    "code": { "path": ".", "kind": "jj" },
    "docs": { "path": "docs", "kind": "jj", "realPathPolicy": "follow-symlink" }
  }
}
```

## Workspace attribution

MVP attribution is path-level and stored outside repositories under `~/.pi/jujutsu-axi/repos/<repo-hash>/path-touches.jsonl`. Workspace selection and merge plans are also stored outside repositories under the same Pi-owned repo log directory.

Hunk-level attribution and complete duplicate-output substitution for complex cross-workspace merges are future work.
