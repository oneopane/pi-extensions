# AGENTS.md

## Role

`workspace-axi` registers Pi tools for compact workspace/package workflows.

## Boundaries

- Keep provider detection, parsing, and planning in `packages/shared/src/workspace-axi`.
- This package owns Pi tool registration, prompt guidance, bash filtering, and concise result rendering.
- Supported MVP providers only: Bun/Node, Python/uv/pyproject, and Zig.
- Do not add Rust, Go, Swift, Make, or VCS behavior without explicit scope.
- Do not expose arbitrary shell command strings; check/package plans use argv arrays.

## Validation

```bash
cd packages/workspace-axi && bun run typecheck
cd packages/workspace-axi && bun run test
bun run typecheck:shared
bun run test:shared
```
