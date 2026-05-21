# Logseq Phase 1 acceptance

Date: 2026-06-15  
Status: accepted  
Scope: filesystem-backed Logseq graph tools only

## Decision

Phase 1 is accepted as an independently useful, filesystem-backed Pi extension for classic/OG Logseq graphs.

The extension may be loaded from `packages/logseq/index.ts` and exposes safe local tools to discover, read, search, create, and append Markdown graph content. Phase 2 live bridge work remains blocked until explicit user approval at the Step 8 stop gate.

## Accepted tool surface

Read/search tools:

- `logseq_graph_info`
- `logseq_list_pages`
- `logseq_read_page`
- `logseq_read_journal`
- `logseq_search`

Mutation tools:

- `logseq_create_page`
- `logseq_append_to_page`
- `logseq_append_to_journal`

Command:

- `/logseq` status command

## Safety properties

- Graph resolution accepts explicit `graphRoot`, `LOGSEQ_GRAPH_ROOT`, or default `~/Documents/logseq` only when it looks like a Logseq graph.
- Path helpers reject absolute paths and `..` traversal.
- Existing path helpers use realpath containment checks to reject symlink escapes.
- Mutation tools write only under `pages/` or `journals/`.
- Mutations are serialized per file through `withFileQueue`.
- No code edits Logseq DataScript transit caches, IndexedDB, or app support cache.
- No Phase 2 bridge/plugin files were created.

## Validation evidence

Package validation:

```text
bun run typecheck:logseq — pass
bun run typecheck:test:logseq — pass
bun run test:logseq — pass (32 tests)
```

Root validation:

```text
bun run typecheck — pass
bun run test — pass
bash scripts/check-generated-artifacts.sh — pass
bun run test:local-gate — pass
```

Additional related fixes made during gate validation:

- Updated `packages/shared/test/pi-package-load.test.ts` so the root package-load smoke expects `packages/logseq/index.ts`.
- Updated `packages/shared/test/pi-rpc-smoke.test.ts` so the RPC command smoke allows the slower expanded package set and expects `/logseq`.
- Updated `packages/prompt-workbench/test/preview-output.test.ts` fixture IDs to satisfy current artifact test types; this was discovered by root `bun run typecheck` and is not Logseq behavior.

## Known deferrals

- Full mldoc parsing is not implemented.
- Custom `logseq/config.edn` filename/journal formats are not parsed.
- Arbitrary block update/delete is not implemented in Phase 1.
- Live editor context, DataScript queries, and block UUID operations are deferred to Phase 2 and require explicit authorization.
- Manual smoke against a real non-disposable graph was not run; deterministic temp-fixture tests covered filesystem behavior.

## Next gate

Proceed to Step 8 STOP GATE: ask the user whether to stop after Phase 1, defer Phase 2, or explicitly authorize Phase 2 live bridge work.
