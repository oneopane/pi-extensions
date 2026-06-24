# AGENTS.md

## Package role

`jujutsu-axi` provides session-aware, non-interactive Jujutsu workflows for Pi agents.

## Design center

Do not mirror Obsidian's tool surface. Jujutsu tools should model change management:

- inspect repository/workspace state through compact dashboards;
- analyze changed files and session/workspace ownership;
- plan safe commits/splits and workspace merges;
- commit only explicit safe filesets;
- make workspace selection/creation/merge phases ergonomic but guarded;
- refuse ambiguous shared-path session commits.

## Safety

- Never use interactive `jj` flags.
- No push/destructive operations in MVP.
- Mutating tools require `confirm:true`.
- Show exact commands before mutation.
- Prefer named repo aliases and resolved repository roots.

## Validation

- `bun run typecheck:jujutsu-axi`
- `bun run typecheck:test:jujutsu-axi`
- `bun run test:jujutsu-axi`
