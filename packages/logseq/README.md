# Logseq Pi Extension

Safe, local Pi extension for interacting directly with classic/OG Logseq graph files.

## Status

Direct graph filesystem-backed read/search/query and conservative write tools are implemented. Live Logseq bridge behavior has been removed from this package direction; the extension works with a graph root directly without requiring Logseq to be running. See `docs/direct/live-bridge-removal-decision.md` for the superseding decision.

## Graph selection and path safety

Graph resolution prefers an explicit `graphRoot`, then `LOGSEQ_GRAPH_ROOT`, then `~/Documents/logseq` if it looks like a Logseq graph. A graph must contain at least one of `pages/`, `journals/`, or `logseq/`.

All graph file operations must use the package path helpers. They reject absolute paths, `..` traversal, and realpath-resolved symlink escapes outside the selected graph root.

Successful non-dry-run mutation tools also append Pi session provenance records to `logseq/pi-mutations.jsonl` inside the graph. This extension-owned JSONL file records the tool call, affected paths, and current Pi session file/leaf when available.

## Current scope

The extension uses Markdown/Org files under a selected graph root to:

- discover graph information with `logseq_graph_info`;
- list pages and journals with `logseq_list_pages` and `logseq_list_journals`;
- read pages/journals with `logseq_read_page` and `logseq_read_journal`;
- parse page block trees with `logseq_get_page_blocks`;
- search graph files with bounded output using `logseq_search`;
- search parsed blocks with `logseq_search_blocks`;
- query direct graph task, agenda, ref, backlink, property, namespace, and mutation provenance indexes with `logseq_query_*` tools;
- create pages with `logseq_create_page`;
- rename pages with `logseq_rename_page`, updating a leading `title::` property and exact `[[fromPage]]` references by default;
- edit existing pages/journals with `logseq_edit_page` exact `oldText`/`newText` replacements when a UUID is not available, with unified patches shown in expanded TUI results;
- append blocks to pages and journals with `logseq_append_to_page` and `logseq_append_to_journal`;
- import normal Markdown files into page/journal blocks with `logseq_from_markdown`;
- conservatively update Markdown blocks by UUID or insert child/sibling Markdown blocks with block-aware write tools.

Mutation tools are intentionally narrow: they only create/rename pages under `pages/`, append/import to files under `pages/` or `journals/`, rewrite exact page references during page rename, apply exact text replacements to existing page/journal files, or perform UUID-targeted Markdown block mutations. Block mutations reject Org files and duplicate UUID ambiguity. Prefer the consolidated `logseq_edit` workflow for new agent behavior: it always previews and returns a `dryRunId`; `logseq_apply_dry_run` applies that specific preview in a separate tool call.

## Direct graph discovery

Direct graph discovery and parser semantics are documented with deterministic fixtures and goldens under `docs/direct/`. Direct graph discovery now handles more Logseq semantics than the original simple page-file listing:

- recursive graph file discovery;
- Logseq ignore paths such as `logseq/.recycle`, `logseq/bak`, `logseq/version-files`, `node_modules`, and hidden files;
- `logseq/config.edn` subset parsing for `:hidden` and `:file/name-format`;
- page title derivation for legacy dot namespace filenames, triple-lowbar filenames, and nested path-derived namespace aliases;
- journal listing and basic `yyyy_MM_dd` / `yyyy-MM-dd` journal-day parsing.

## Filename, journal, and Markdown support

- Existing page lookup scans `pages/` recursively for `.md`, `.markdown`, and `.org` files, including nested path-derived namespace aliases such as `Docs/Home` for `pages/Docs/Home.md`, recognizes both triple-lowbar and legacy namespace filenames even when config is absent, and honors leading title properties such as `title:: [[Docs/Home]]`.
- Page-like tool inputs accept plain titles or exactly one full page ref such as `[[Projects/Pi]]`; mutation tools normalize these inputs before choosing file names.
- Namespaced page creation uses triple-lowbar file stems, e.g. `Projects/Pi` -> `Projects___Pi.md`.
- Journals use classic `yyyy_MM_dd.md` names for writes.
- Block append formatting uses Logseq-style `- ` bullets and tab-indented child blocks.
- Markdown import strips leading YAML frontmatter and converts headings, paragraphs, lists, and fenced code blocks into Logseq outline blocks.
- Direct block parsing currently supports Markdown `- ` outline blocks, basic Org headings, nesting by indentation, simple properties, `id::` / `CUSTOM_ID` UUIDs, page refs, tags, block refs, priorities, scheduled/deadline dates, and task markers.

## Current commands and tools

- `/logseq` — show extension status.

Direct graph tools:

- `logseq_graph_info`
- `logseq_list_pages`
- `logseq_list_journals`
- `logseq_read_page`
- `logseq_get_page_blocks`
- `logseq_search_blocks`
- `logseq_query_tasks`
- `logseq_query_agenda`
- `logseq_query_page_refs`
- `logseq_query_backlinks`
- `logseq_query_block_backlinks`
- `logseq_query_properties`
- `logseq_query_namespaces`
- `logseq_query_mutations`
- `logseq_read_journal`
- `logseq_search`
- `logseq_edit` — preferred mutation preview tool; always dry-runs and returns a `dryRunId`
- `logseq_apply_dry_run` — applies a pending dry run by id
Legacy implementation tools are retained in code but are not exposed to the model by default while the consolidated flow is validated:

- `logseq_create_page`
- `logseq_rename_page`
- `logseq_edit_page`
- `logseq_append_to_page`
- `logseq_from_markdown`
- `logseq_update_block`
- `logseq_insert_child_block`
- `logseq_insert_sibling_block`
- `logseq_append_to_journal`

## Development

```bash
bun run typecheck:logseq
bun run typecheck:test:logseq
bun run test:logseq
```
