# Jujutsu AXI workspace ergonomics design

This document describes the target design for making `jujutsu-axi` workspace-first. The key framing is: **workspace merge is part of the normal workspace lifecycle**, not an advanced side workflow.

AXI principles applied here:

- Model user intent, not raw `jj` commands.
- Combine the context agents need next into compact reports.
- Keep read/planning tools easy and bounded.
- Put all risky operations behind dry-runs, exact command previews, and `confirm:true`.
- Prefer phased, resumable mutation over opaque one-shot automation.

## Feedback from bash usage analysis

`docs/bash-tool-usage-analysis.md` reinforces this direction:

- `jj status` is the most frequent exact bash command, and `jj status --no-pager`, `jj diff --stat`, and `jj status && jj diff --stat` are also common. The default read surface should therefore replace the status+diff dashboard, not just workspace listing.
- Agents repeatedly use multi-step shell chains for VCS state. The dashboard should combine status, changed files, diff stats/summaries, recent log, warnings, and next steps in one bounded result.
- Commits are common (`jj commit -m ...`), so commit/split plans need strong fileset and ownership guardrails.
- Remaining VCS gaps called out by the analysis are richer diff summarization, safe commit/split workflows, Git fallback/parity, and GitHub read-only queries. The workspace design should cover the first two directly and leave Git/GitHub parity as a scoped future decision rather than mixing Git mutations into this Jujutsu extension.

## Workspace lifecycle

The extension should make this whole flow ergonomic:

1. **Survey** available workspaces and their health.
2. **Select** or create a task workspace.
3. **Work and commit** safely inside that workspace.
4. **Merge/linearize** one or more workspaces back to a target bookmark.
5. **Verify, handoff, or cleanup** after merge.

Merge belongs in step 4 of this lifecycle. Users should not need a separate mental model or a separate skill for it.

## Proposed tool surface

### Dashboard and focused tools

- `jj_dashboard` — replacement/evolution of the current `jj_workspace` read surface. It should cover compact status+diff dashboards, stack/revset diagnosis for pasted commit lists, lower-level status/log/bookmark/operation views, workspace overview/health, and merge views.
- `jj_workspace` — temporary compatibility alias that maps old `scope` values onto `jj_dashboard.view` during migration.
- `jj_changes` — changed files, diffs, diff summaries, and session/path/workspace ownership.
- `jj_plan` — read-only plans for commits, splits, describes, handoffs, and workspace workflows.
- `jj_commit` — confirmed explicit-fileset commits.
- `jj_change` — confirmed safe change operations such as `describe` and `new`.

### High-level read tool

#### `jj_dashboard`

Read-only Jujutsu situational dashboard. This name is intentionally broader than `jj_workspace`: it answers “what is going on and what should I do next?” rather than sounding like a single-workspace manager.

Suggested parameters:

```ts
type DashboardParams = {
  repo?: RepoRef;
  view?:
    | "current"
    | "status"
    | "diff_summary"
    | "stack"
    | "log"
    | "bookmarks"
    | "operations"
    | "workspaces"
    | "health"
    | "merge_survey"
    | "merge_status"
    | "cleanup";
  targetBookmark?: string;
  planId?: string;
  revset?: string;
  fileset?: string;
  includeStale?: boolean;
  limit?: number;
  full?: boolean;
};
```

Views:

- `current` — default replacement for `jj status && jj diff --stat`: repo root, selected workspace, status rows, diff summary/stat, recent log, warnings, and next steps.
- `status` — status-only view for compatibility with old `jj_workspace({scope:"status"})`.
- `diff_summary` — richer bounded diff summary: files, status, insert/delete counts where available, and optionally path clustering.
- `stack` — diagnose a pasted commit list or revset: log shape, heads/roots, simple-linearity signals, and per-change diff stats.
- `log`, `bookmarks`, `operations` — lower-level read views for existing `jj_workspace` behavior.
- `workspaces` — all workspaces, paths, current marker, changed-file counts, current changes, session bindings.
- `health` — stale/missing paths, conflicts, dirty workspaces, empty working-copy changes, nearby bookmarks.
- `merge_survey` — merge candidates grouped by workspace, candidate ranges, ordering warnings, overlap/conflict risks.
- `merge_status` — status of an in-progress workspace merge plan: completed phases, duplicate mappings, current blockers, next phase.
- `cleanup` — workspaces that appear merged/empty/stale and may be cleanup candidates.

Compact example:

```text
dashboard:
  repo: code
  view: merge_survey
  current_workspace: integration
  target_bookmark: main
candidates[3]{workspace,range,commits,action,warnings}:
  integration,abc::def,2,rebase-direct,current workspace
  docs,ghi::jkl,3,duplicate-then-rebase,foreign workspace
  e2e,mno,1,duplicate-then-rebase,foreign workspace
blocked[1]{workspace,reason}:
  stale-old,missing workspace path
next[3]:
  jj_plan({repo:"current",goal:"workspace_merge",targetBookmark:"main",workspaceOrder:["integration","docs","e2e"]})
  jj_dashboard({repo:"current",view:"health"})
  jj_workspace_select({repo:"current",workspace:"integration"})
```

Structured `details` should include parsed workspace objects, candidate commit ranges, warnings, conflict-risk metadata, and enough IDs for planning tools to avoid rediscovery.

### Session workspace selection

#### `jj_workspace_select`

Bind the current Pi session to a workspace.

```ts
jj_workspace_select({ repo:"current", workspace:"docs-pass" })
```

Behavior:

- Writes Pi-owned session metadata outside the repo.
- Existing `jj_*` tools default to the selected workspace when present.
- Warns when the selected workspace differs from the process cwd workspace.
- Refuses stale/missing workspace paths.
- Returns a compact `jj_dashboard({view:"workspaces"})`-style summary and next steps.

This makes multi-workspace work feel stateful without mutating Jujutsu history.

### Workspace creation

#### `jj_workspace_create`

Guarded mutation for creating a task lane.

```ts
jj_workspace_create({
  repo:"current",
  name:"obsidian-cleanup",
  path:"../pi-workspaces/obsidian-cleanup",
  base:"main",
  select:true,
  confirm:true
})
```

Safety:

- `dryRun:true` shows exact command and target path.
- Requires `confirm:true` for mutation.
- Refuses existing non-empty paths.
- Prefer configured workspace roots; warn on ad-hoc paths.
- Optionally selects the new workspace for the Pi session.
- Records workspace/session provenance.

## Merge as first-class workspace UX

The `merge-workspaces` skill should be absorbed directly into the workspace UX. Its workflows map to extension functionality as follows:

| Skill workflow | Ergonomic AXI support |
| --- | --- |
| Survey workspaces with `jj workspace list` and all commits with affiliations | `jj_dashboard({view:"merge_survey"})` |
| Identify per-workspace commit ranges | `merge_survey` details and `jj_plan({goal:"workspace_merge"})` |
| Duplicate commits from other workspaces | `jj_workspace_merge({phase:"duplicate"})` |
| Rebase current and duplicated commits into a linear chain | `jj_workspace_merge({phase:"rebase"})` |
| Track duplicate output/change IDs | stored plan state + `jj_dashboard({view:"merge_status",planId})` |
| Handle conflicts with `jj new <conflicted>`, file edits, then `jj squash` | conflict phases in `jj_workspace_merge` plus `jj_conflicts` |
| Move main bookmark | `jj_workspace_merge({phase:"finalize"})` when explicitly planned |
| Create new working change | `jj_workspace_merge({phase:"new_working_change"})` |
| Verify final chain | `jj_dashboard({view:"merge_status",planId})` |

The important Jujutsu behavior remains central: rebasing commits that belong to another workspace can produce stale-workspace errors, so foreign workspace commits are duplicated before rebase.

### Merge survey

`jj_dashboard({view:"merge_survey"})` should provide the low-turn overview:

```text
merge_survey:
  repo: code
  target_bookmark: main
  current_workspace: integration
  strategy: duplicate foreign workspace commits, then rebase linearly
candidates[3]{workspace,range,commits,action,warnings}:
  integration,abc::def,2,rebase-direct,current workspace
  docs,ghi::jkl,3,duplicate-then-rebase,foreign workspace
  e2e,mno,1,duplicate-then-rebase,foreign workspace
blocked[1]{workspace,reason}:
  stale-old,missing workspace path
next[2]:
  jj_plan({repo:"current",goal:"workspace_merge",targetBookmark:"main",workspaceOrder:["integration","docs","e2e"]})
  jj_dashboard({repo:"current",view:"health"})
```

Safety labels should be explicit:

- `rebase-direct` — candidate belongs to the current merge workspace.
- `duplicate-then-rebase` — candidate belongs to a foreign workspace.
- `blocked-dirty` — workspace has uncommitted changes that need commit/shelving/explicit inclusion.
- `blocked-stale` — workspace path is missing or stale.
- `conflict-risk` — candidate paths overlap with earlier candidates.
- `already-merged` — candidate appears reachable from the target bookmark.

### Merge plan

Extend `jj_plan` with `goal:"workspace_merge"`.

Suggested parameters:

```ts
type WorkspaceMergePlan = {
  repo?: RepoRef;
  goal: "workspace_merge";
  targetBookmark?: string;        // default discoverable main/trunk bookmark
  destination?: string;           // default targetBookmark
  workspaceOrder?: string[];      // strongly preferred for multi-workspace merges
  includeWorkspaces?: string[];
  excludeWorkspaces?: string[];
  includeCurrentWorkspace?: boolean;
  excludeEmptyWorkingCopies?: boolean; // default true
  finalAction?: "none" | "move_bookmark" | "move_bookmark_and_new";
  full?: boolean;
};
```

Plan responsibilities:

1. Re-run the merge survey.
2. Require or recommend an explicit workspace order when multiple candidates exist.
3. Identify candidate ranges per workspace, excluding empty working-copy changes by default.
4. Mark current-workspace candidates as directly rebaseable.
5. Mark foreign candidates as duplicate-required.
6. Generate a phased command plan with placeholders for duplicate outputs.
7. Store a Pi-owned `planId` outside the repo.
8. Return `safe_to_apply:false` until order and final action are explicit.

Compact example:

```text
plan:
  id: wm_123
  goal: workspace_merge
  repo: code
  target_bookmark: main
  destination: main
  safe_to_apply: true
phases[6]{phase,summary,requires_confirm}:
  duplicate,duplicate foreign workspace ranges,true
  rebase,rebase current and duplicated ranges into a linear chain,true
  conflicts,pause if conflicts are detected,false
  resolve_begin,create resolution change for conflicted commit,true
  resolve_squash,squash resolved files into conflicted commit,true
  finalize,move main and create a fresh working change,true
steps[5]{phase,workspace,command}:
  rebase,integration,jj --repository ... rebase -s abc -d main
  duplicate,docs,jj --repository ... duplicate ghi::jkl
  duplicate,e2e,jj --repository ... duplicate mno
  rebase,docs,jj --repository ... rebase -s <dup-docs-first> -d <integration-last>
  rebase,e2e,jj --repository ... rebase -s <dup-e2e> -d <dup-docs-last>
next[1]:
  jj_workspace_merge({repo:"current",planId:"wm_123",phase:"duplicate",dryRun:true})
```

### Phased merge apply

#### `jj_workspace_merge`

Guarded mutation tool for applying a reviewed merge plan one phase at a time.

Suggested parameters:

```ts
type WorkspaceMergeParams = {
  repo?: RepoRef;
  planId: string;
  phase?:
    | "next"
    | "duplicate"
    | "rebase"
    | "resolve_begin"
    | "resolve_squash"
    | "finalize"
    | "new_working_change";
  conflictChange?: string;
  confirm?: boolean;
  dryRun?: boolean;
};
```

Behavior:

- Requires a valid `planId` generated by `jj_plan({goal:"workspace_merge"})`.
- `dryRun:true` previews the exact phase commands.
- Mutation requires `confirm:true`.
- Applies only one phase, then returns updated state and next steps.
- Captures `jj duplicate` output and stores original → duplicate change mapping in the plan state.
- Substitutes duplicate IDs into later rebase commands.
- Stops immediately on conflicts and points to `jj_conflicts`.
- Supports the skill's conflict loop ergonomically:
  - `resolve_begin` validates the conflicted change and creates a resolution working change on top of it.
  - the user/agent edits conflicted files normally;
  - `resolve_squash` validates readiness and squashes the resolution into the conflicted change;
  - `rebase` can then continue and descendant conflicts may auto-resolve.
- Does not move bookmarks unless `finalAction` requested it and the user confirms.

This gives merge workflows the same ergonomics as other workspace operations: a compact report, a safe plan, a phase preview, and a clear “apply next” path.

### Conflict ergonomics

#### `jj_conflicts`

Read-only conflict dashboard for merge pauses.

Suggested modes:

- `list` — conflicted files and affected changes.
- `context` — bounded snippets for selected conflicts.
- `ready` — whether conflicts appear resolved and the merge can continue.

Example next step after a conflict:

```text
conflicts:
  files: 2
items[2]{path,change,summary}:
  packages/foo.ts,dup-docs-last,content conflict
  README.md,dup-docs-last,content conflict
next[3]:
  jj_conflicts({repo:"current",mode:"context",fileset:"packages/foo.ts"})
  jj_workspace_merge({repo:"current",planId:"wm_123",phase:"resolve_begin",conflictChange:"dup-docs-last",dryRun:true})
  jj_dashboard({repo:"current",view:"merge_status",planId:"wm_123"})
```

`resolve_squash` should be guarded carefully: validate the current working change, parent/conflicted change, and affected files before previewing or running the squash.

### Verification and finalization

`jj_dashboard({view:"merge_status",planId})` should replace the skill's manual verification commands. It should show:

- completed phases;
- original → duplicate mappings;
- final linear chain candidate;
- target bookmark state before/after finalize;
- remaining conflicts or stale descendants;
- whether a fresh working change was created.

`jj_workspace_merge({phase:"finalize"})` should only move the target bookmark when all planned rebase steps are complete and `finalAction` includes bookmark movement.

`jj_workspace_merge({phase:"new_working_change"})` should create the fresh working change when requested, then optionally bind the Pi session to the resulting workspace state.

## Workspace provenance and ownership

Extend the existing path-touch records with workspace fields:

```ts
type WorkspaceTouch = {
  workspaceName?: string;
  workspaceRoot?: string;
  changeId?: string;
  operation:
    | "workspace_select"
    | "workspace_create"
    | "workspace_merge_duplicate"
    | "workspace_merge_rebase"
    | "workspace_merge_resolve_begin"
    | "workspace_merge_resolve_squash"
    | "workspace_merge_finalize"
    | "commit"
    | "describe"
    | "new";
};
```

Then `jj_changes({mode:"ownership"})` can classify files as:

- `current_session`
- `current_workspace`
- `other_workspace`
- `shared_path`
- `unattributed`

Merge planning can also show cross-workspace file overlap as a conflict-risk signal before rebase.

## Slash command ergonomics

Make `/jj` workspace-centric:

- `/jj` — selected workspace overview.
- `/jj workspaces` — `jj_dashboard({view:"workspaces"})`.
- `/jj select <workspace>` — bind this Pi session to a workspace.
- `/jj task <name>` — guided workspace creation.
- `/jj merge` — `jj_dashboard({view:"merge_survey"})`.
- `/jj merge plan` — generate a workspace merge plan.
- `/jj merge next` — dry-run or apply the next merge phase.
- `/jj merge status` — `jj_dashboard({view:"merge_status"})`.
- `/jj conflicts` — conflict dashboard.
- `/jj handoff` — summarize selected workspace and merge status.

## Implementation roadmap

1. Add `jj_dashboard({view:"current" | "workspaces" | "health" | "merge_survey"})`.
2. Add session workspace selection and make existing `jj_*` tools honor it.
3. Add `jj_workspace_create` with dry-run/confirm and path safety.
4. Extend provenance with workspace name/root/change IDs.
5. Add `jj_plan({goal:"workspace_merge"})` as a read-only merge train planner.
6. Add `jj_workspace_merge` for `duplicate` and `rebase` phases with stored duplicate mappings.
7. Add `jj_dashboard({view:"merge_status"})`.
8. Add `jj_conflicts` read-only dashboard.
9. Add guarded conflict phases: `resolve_begin` and `resolve_squash`.
10. Add guarded merge finalization: move bookmark and create fresh working change.
11. Add cleanup/handoff polish after merge flows are reliable.
