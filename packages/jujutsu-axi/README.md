# pi-jujutsu-axi

Session-aware AXI-style Pi tools for safe Jujutsu workflows.

Tools:

- `jj_workspace` — compact workspace dashboard for status, log, bookmarks, and operations.
- `jj_changes` — changed-file inventory, diffs, and path/session ownership grouping.
- `jj_plan` — read-only commit/split/describe/handoff planning with exact commands.
- `jj_commit` — high-level safe `jj commit -m ... [FILESETS]...` helper.
- `jj_change` — lower-level `describe`, `new`, and future change-shaping helpers.

The package is intentionally centered on Jujutsu change management rather than a generic read/write split. The main goal is helping agents commit the changes they made without accidentally committing unrelated session work.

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

## Session attribution

MVP attribution is path-level and stored outside repositories under `~/.pi/jujutsu-axi/repos/<repo-hash>/path-touches.jsonl`.

Hunk-level attribution is future work.
