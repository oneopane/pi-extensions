# AGENTS.md

## Role

`fs-axi` registers compact, safe Pi tools for repository filesystem search, inventory, inspection, and dry-run mutation previews.

## Boundaries

- Keep reusable filesystem logic in `packages/shared/src/fs-axi`.
- This package owns Pi tool registration, bash guidance/filtering, and package docs only.
- Prefer read-only tools; mutation support is dry-run-only unless explicitly expanded with confirm guards.
- Do not expose arbitrary shell command construction.

## Validation

```bash
cd packages/fs-axi && bun run typecheck
cd packages/fs-axi && bun run test
```
