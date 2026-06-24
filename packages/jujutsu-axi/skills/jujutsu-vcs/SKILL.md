---
name: jujutsu-vcs
description: "Use the Jujutsu AXI extension safely: inspect dashboards, manage workspaces, review ownership, plan commits/merges, and apply confirmed non-interactive jj changes through first-class Pi tools."
---

# Jujutsu AXI workflows

Use this skill when the user asks to inspect, plan, commit, describe, create, select, merge, or otherwise manage a Jujutsu (`jj`) workspace from Pi.

## Core rule

Do **not** run `jj` directly through `bash` from Pi. The extension blocks direct shell `jj` commands so Jujutsu operations remain non-interactive, attributed, and auditable.

Use the first-class tools instead:

| Task | Tool |
| --- | --- |
| Compact status+diff, stack/revset diagnosis, logs, bookmarks, workspace, merge, and health views | `jj_dashboard` |
| Compatibility current-workspace/status calls | `jj_workspace` |
| Review changed files, working-copy/revset diffs, and session/workspace ownership | `jj_changes` |
| Plan commit/split/describe/handoff/workspace-merge commands | `jj_plan` |
| Bind this Pi session to a workspace | `jj_workspace_select` |
| Create a task workspace | `jj_workspace_create` |
| Apply reviewed workspace-merge phases | `jj_workspace_merge` |
| Inspect conflicts | `jj_conflicts` |
| Commit explicit filesets after confirmation | `jj_commit` |
| Describe or create changes after confirmation | `jj_change` |

## Default safe workflow

1. Inspect the dashboard:
   - `jj_dashboard({ repo: "current", view: "current" })`
2. Review changes and attribution:
   - `jj_changes({ repo: "current", mode: "ownership" })`
   - Use `mode:"diff"` when you need patch details.
3. Plan before mutating:
   - `jj_plan({ repo: "current", goal: "commit_current_session" })`
   - If ownership is ambiguous, plan with explicit `filesets` instead of relying on session ownership.
4. Dry-run when useful:
   - `jj_commit({ repo:"current", mode:"filesets", message:"...", filesets:[...], dryRun:true })`
5. Mutate only after explicit user confirmation:
   - `jj_commit({ repo:"current", mode:"filesets", message:"...", filesets:[...], confirm:true })`

## Commit stack diagnosis

When a user pastes a list of commits and asks why history looks weird:

1. Extract change IDs in the pasted order.
2. Run a stack dashboard:
   - `jj_dashboard({repo:"current",view:"stack",revisions:["top", "middle", "bottom"],limit:20})`
   - or use a range when known: `jj_dashboard({repo:"current",view:"stack",revset:"bottom::top"})`
3. Inspect suspicious commits with revset diffs:
   - `jj_changes({repo:"current",mode:"diff",revset:"change-id",full:true})`
4. Explain stack-shape signals: multiple roots/heads, disconnected revisions, missing ancestry, or unusual per-commit diff stats.

## Workspace lifecycle

- Survey: `jj_dashboard({view:"workspaces"})` or `jj_dashboard({view:"health"})`.
- Select: `jj_workspace_select({workspace:"..."})`.
- Create: `jj_workspace_create({path:"...", name:"...", dryRun:true})`, then confirmed create.
- Work/commit: use `jj_dashboard`, `jj_changes`, `jj_plan`, and `jj_commit`.
- Merge: use the merge workflow below.
- Verify/cleanup/handoff: `jj_dashboard({view:"merge_status",planId:"..."})`, `jj_dashboard({view:"cleanup"})`, or `jj_plan({goal:"handoff"})`.

## Workspace merge workflow

Workspace merge is a first-class workflow in this extension. The underlying strategy is duplicate-then-rebase for foreign workspace commits, which avoids Jujutsu stale-workspace errors.

1. Survey candidates:
   - `jj_dashboard({repo:"current",view:"merge_survey",targetBookmark:"main"})`
2. Plan with explicit order and, for executable plans, concrete workspace ranges:
   - `jj_plan({repo:"current",goal:"workspace_merge",targetBookmark:"main",workspaceOrder:[...],workspaceRanges:[...]})`
3. Preview/apply one phase at a time:
   - `jj_workspace_merge({repo:"current",planId:"...",phase:"next",dryRun:true})`
   - `jj_workspace_merge({repo:"current",planId:"...",phase:"next",confirm:true})`
4. If conflicts occur:
   - `jj_conflicts({repo:"current",mode:"list"})`
   - `jj_conflicts({repo:"current",mode:"context",fileset:"path"})`
5. Verify/finalize:
   - `jj_dashboard({repo:"current",view:"merge_status",planId:"..."})`
   - only finalize bookmark/new-working-change phases when they were explicitly planned and confirmed.

Merge labels:

- `rebase-direct` — candidate belongs to the current merge workspace.
- `duplicate-then-rebase` — candidate belongs to a foreign workspace.
- `blocked-dirty` — workspace has uncommitted changes that need a decision.
- `blocked-stale` — workspace path is missing/stale.
- `conflict-risk` — candidate paths overlap with earlier candidates.

## Safety expectations

- Always inspect with `jj_dashboard({view:"current"})` before a Jujutsu mutation.
- Prefer `jj_changes({mode:"ownership"})` before commits.
- Do not auto-commit paths marked as `shared_path` or clearly belonging to another session/workspace.
- Prefer `mode:"filesets"` with explicit paths when attribution is ambiguous.
- Mutating tools require `confirm:true` unless `dryRun:true`.
- Never push from this extension.
- Do not use interactive workflows or flags.

## Revsets vs filesets

- **Revsets** select revisions/changes, e.g. `::@`, `@-`, `trunk()`, `bookmarks()`. They are used by log/diff-style history queries.
- **Filesets** select paths, e.g. `src/`, `docs/**`, `glob:"**/*.ts"`. They are used by commits and path-limited diffs.

When committing, prefer simple explicit file paths unless a glob/fileset is clearly intended.
