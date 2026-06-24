# AGENTS.md

## Role

`session-axi` registers compact, safe Pi tools for querying, reading, and reporting over Pi JSONL session logs.

## Boundaries

- Keep reusable session parsing/search/report logic in `packages/shared/src/session-axi` or shared Pi modules.
- This package owns Pi tool registration, bash guidance/filtering, and package docs only.
- Read-only in MVP: do not mutate canonical session JSONL files or session indexes from agent tools.
- Default to redacted, bounded previews; never dump thinking/media/raw secrets by default.

## Validation

```bash
cd packages/session-axi && bun run typecheck
cd packages/session-axi && bun run test
```
