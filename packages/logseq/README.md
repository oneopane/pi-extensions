# Logseq Pi Extension

Safe, local Pi extension for interacting with classic/OG Logseq graphs.

## Status

Phase 1 filesystem-backed read/search and create/append tools are implemented.

## Graph selection and path safety

Graph resolution prefers an explicit `graphRoot`, then `LOGSEQ_GRAPH_ROOT`, then `~/Documents/logseq` if it looks like a Logseq graph. A graph must contain at least one of `pages/`, `journals/`, or `logseq/`.

All graph file operations must use the package path helpers. They reject absolute paths, `..` traversal, and realpath-resolved symlink escapes outside the selected graph root.

## Phase 1 scope

Phase 1 uses Markdown/Org files under a selected graph root to:

- discover graph information with `logseq_graph_info`;
- list pages with `logseq_list_pages`;
- read pages/journals with `logseq_read_page` and `logseq_read_journal`;
- search graph files with bounded output using `logseq_search`;
- create pages with `logseq_create_page`;
- append blocks to pages and journals with `logseq_append_to_page` and `logseq_append_to_journal`.

## Filename, journal, and Markdown support

- Existing page lookup scans `pages/` for `.md`, `.markdown`, and `.org` files before creating new paths.
- Namespaced page creation uses triple-lowbar file stems, e.g. `Projects/Pi` -> `Projects___Pi.md`.
- Journals use classic `yyyy_MM_dd.md` names.
- Block append formatting uses Logseq-style `- ` bullets and tab-indented child blocks.

## Current commands and tools

- `/logseq` — show extension status.
- `logseq_graph_info`
- `logseq_list_pages`
- `logseq_read_page`
- `logseq_read_journal`
- `logseq_search`
- `logseq_create_page`
- `logseq_append_to_page`
- `logseq_append_to_journal`

Mutation tools are intentionally narrow: they only create pages under `pages/` and append to files under `pages/` or `journals/`. Use `dryRun` to preview create/append operations without writing.

Phase 1 must not edit Logseq DataScript transit caches or other app cache files.

## Phase 2 boundary

Live editor/DataScript features require a later opt-in Logseq plugin bridge. Do not add bridge/plugin files before the Step 8 stop gate is explicitly approved.

## Development

```bash
bun run typecheck:logseq
bun run typecheck:test:logseq
bun run test:logseq
```
