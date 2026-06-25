# AGENTS.md

## Role

`lsp-axi` registers compact, safe Pi tools for read-only Language Server Protocol workflows. The MVP supports BasedPyright for Python symbols.

## Boundaries

- Keep reusable LSP logic in `packages/shared/src/lsp-axi`.
- This package owns Pi tool registration, schemas, and package docs only.
- Prefer read-only tools with bounded output and explicit timeouts.
- Do not expose arbitrary language-server command construction. The MVP only allows the known BasedPyright server.

## Validation

```bash
cd packages/lsp-axi && bun run typecheck
cd packages/lsp-axi && bun run test
```
