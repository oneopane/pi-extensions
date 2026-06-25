# AGENTS.md

## Role

`zigdoc-axi` registers compact, safe Pi tools for read-only `zigdoc` documentation lookups.

## Boundaries

- Keep reusable zigdoc logic in `packages/shared/src/zigdoc-axi`.
- This package owns Pi tool registration, schemas, and package docs only.
- Do not expose arbitrary command construction; tools invoke fixed `zigdoc` argv forms.
- Keep output bounded and path-safe.

## Validation

```bash
cd packages/zigdoc-axi && bun run typecheck
cd packages/zigdoc-axi && bun run test
```
