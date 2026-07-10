# AGENTS.md

## Role

`python-axi` registers an ergonomic uv-backed `python` tool for one-off agent-authored scripts.

## Boundaries

- Keep reusable execution, artifact, diagnostic, and formatting logic in `packages/shared/src/python-axi`.
- This package owns Pi registration, prompt guidance, and package documentation.
- Python execution has the same authority as Bash; do not describe it as sandboxed.
- Keep calls structured around `imports`, named `functions`, and the generated `main` body.
- Generated files are internal implementation details and must not appear as the agent-facing editing model.
- Failed calls return an opaque retry token for partial component replacement; canonical long-term usage history remains in Pi session JSONL.

## Validation

```bash
bun run typecheck:python-axi
bun run typecheck:test:python-axi
bun run test:python-axi
```
