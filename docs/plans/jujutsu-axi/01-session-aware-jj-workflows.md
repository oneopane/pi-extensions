# Session-aware Jujutsu AXI workflows

Date: 2026-06-23

## Decision

`jujutsu-axi` should not copy the Obsidian `read/query/report/write` surface. Jujutsu's useful agent abstraction is **session-aware, non-interactive change management**: help an agent inspect changes, attribute them to the current session/task, plan safe commits, and run exact `jj` commands without interactive prompts.

## Core workflow

1. Inspect workspace state and current change.
2. Inventory changed files and classify ownership by Pi session/tool touches.
3. Produce a read-only commit/split plan with exact commands.
4. Commit only the safe subset using non-interactive filesets.
5. Refuse automatic session commits when changed paths are shared by multiple sessions or unattributed.

## MVP tool surface

- `jj_workspace` — compact workspace dashboard: status, changed files, current change, recent log/bookmarks/operations.
- `jj_changes` — changed-file inventory, diffs, and session/path ownership grouping.
- `jj_plan` — read-only plan for commit/split/describe/handoff goals, with exact commands and safety warnings.
- `jj_commit` — safe high-level `jj commit -m ... [FILESETS]...`; supports `mode:"all"`, `"filesets"`, and `"session"`.
- `jj_change` — lower-level change management for `describe`, `new`, and later non-interactive `split`/`squash`.

## Safety rules

- Never use interactive flags (`-i`, `--interactive`, diff editors, prompts).
- No push in MVP.
- No destructive operations in MVP (`abandon`, `restore`, `undo`, `git push`).
- Mutations require `confirm:true` and show the exact argv command.
- `dryRun:true` validates and previews without mutation.
- Session commits are path-level only in MVP. If a path has touches from multiple sessions, refuse automatic session commit for that path.

## Attribution model

MVP tracks path-level touches observed by the extension and by a future global policy hook:

```ts
{
  version: 1,
  timestamp: number,
  repoRoot: string,
  sessionFile?: string,
  sessionName?: string,
  leafEntryId?: string,
  toolCallId?: string,
  toolName: string,
  operation: "write" | "edit" | "bash_write" | "generated" | "jj_commit",
  paths: string[]
}
```

Logs live outside repositories by default under `~/.pi/jujutsu-axi/repos/<repo-hash>/path-touches.jsonl` so generated audit state is not committed.

## Known limitation

Path-level attribution cannot safely split two sessions' edits to the same file. MVP must report shared paths and require explicit review/filesets. Hunk-level attribution or temporary patch-based commit workflows are future work.
