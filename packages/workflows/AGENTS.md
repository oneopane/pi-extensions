# AGENTS.md

## Package role

- Pi dynamic workflows extension.
- Registers the `workflow` tool for JavaScript workflow orchestration with `agent`, `parallel`, `pipeline`, `loop`, and `phase` helpers.

## Boundaries

- Keep this package focused on workflow tool/runtime/UI transparency.
- Do not couple it to PAM internals; PAM owns typed durable orchestration.
- Prefer bounded, explainable workflow status and progress rendering.

## Testing

- Package tests live in `tests/`.
- Run from repo root with `bun run typecheck:workflows` and `bun run test:workflows`.
