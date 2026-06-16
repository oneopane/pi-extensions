---
name: logseq
description: Safe direct Logseq graph workflows in Pi. Use when reading, searching, querying, creating, renaming, appending to, or otherwise inspecting Logseq pages and journals from graph files without requiring the Logseq app to be running.
---

# Logseq Pi Workflows

Use Pi's first-class `logseq_*` tools for Logseq work. These tools operate directly on classic/OG Logseq graph files; do not assume the Logseq app is running.

## Safety rules

- Never mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron app support cache, or Logseq app source files.
- Do not inject JavaScript into Logseq.
- Writes are limited to creating/renaming pages under `pages/`, appending blocks to files under `pages/` or `journals/`, and UUID-targeted Markdown block mutations. Block-aware tools reject Org mutation and duplicate UUID ambiguity.
- When graph location is ambiguous, call `logseq_graph_info` first or ask for `graphRoot`.
- Prefer `dryRun: true` before create/rename/append/block mutation operations when the user has not explicitly approved writing.

## Graph selection

Graph resolution prefers:

1. Explicit `graphRoot` supplied by the user.
2. `LOGSEQ_GRAPH_ROOT`.
3. `~/Documents/logseq` if it looks like a Logseq graph.

A valid classic Logseq graph contains at least one of `pages/`, `journals/`, or `logseq/`.

## Direct graph tools

| Task | Tool |
| --- | --- |
| Inspect selected graph/root | `logseq_graph_info` |
| List pages | `logseq_list_pages` |
| List journals | `logseq_list_journals` |
| Read a page | `logseq_read_page` |
| Read a journal | `logseq_read_journal` |
| Parse page block tree | `logseq_get_page_blocks` |
| Search graph text | `logseq_search` |
| Search parsed blocks | `logseq_search_blocks` |
| Query open tasks | `logseq_query_tasks` |
| Query scheduled/deadline blocks | `logseq_query_agenda` |
| Query page refs/backlinks | `logseq_query_page_refs`, `logseq_query_backlinks` |
| Query block backlinks | `logseq_query_block_backlinks` |
| Query properties/namespaces | `logseq_query_properties`, `logseq_query_namespaces` |
| Create a new page | `logseq_create_page` |
| Rename a page file | `logseq_rename_page` |
| Append blocks to page | `logseq_append_to_page` |
| Update Markdown block by UUID | `logseq_update_block` |
| Insert Markdown child/sibling block | `logseq_insert_child_block`, `logseq_insert_sibling_block` |
| Append blocks to journal | `logseq_append_to_journal` |

## Typical workflow

1. Resolve the graph: `logseq_graph_info`.
2. Discover content: `logseq_list_pages`, `logseq_list_journals`, or `logseq_search`.
3. Read relevant files: `logseq_read_page` or `logseq_read_journal`.
4. Use `logseq_get_page_blocks`, `logseq_search_blocks`, or `logseq_query_*` tools when block structure, refs, tags, properties, UUIDs, agenda metadata, or task markers matter.
5. Preview intended writes with `dryRun: true` when appropriate.
6. Apply narrow create/rename/append/block operations only after intent is clear.

## Block formatting

Append tools accept strings or nested blocks:

```json
[
  "simple block",
  {
    "text": "parent block",
    "children": ["child block"]
  }
]
```

The tool formats blocks as Logseq-style bullets and child blocks.

## Slash commands

- `/logseq` — show extension status.

## Common patterns

### Search then read

```text
1. logseq_graph_info
2. logseq_search { query: "topic", limit: 10 }
3. logseq_read_page { page: "Matching Page" }
```

### Rename a page safely

```text
1. logseq_graph_info
2. logseq_rename_page { fromPage: "Old", toPage: "New", dryRun: true }
3. Confirm the target file and title-property behavior with the user if needed
4. logseq_rename_page { fromPage: "Old", toPage: "New" }
```

Notes: `logseq_rename_page` renames the page file and updates a leading `title::` property by default when present. It does not rewrite backlinks or page references.

### Append a journal note safely

```text
1. logseq_graph_info
2. logseq_append_to_journal { date: "YYYY-MM-DD", blocks: [...], dryRun: true }
3. Confirm with user if needed
4. logseq_append_to_journal { date: "YYYY-MM-DD", blocks: [...] }
```

## Troubleshooting

- **No graph root provided**: ask for `graphRoot`, set `LOGSEQ_GRAPH_ROOT`, or ensure `~/Documents/logseq` exists.
- **Page exists during create/rename**: use `logseq_append_to_page` for existing pages, or choose a non-conflicting rename target.
- **Need to edit existing Markdown content**: prefer UUID-targeted block write tools with `dryRun`; avoid broad rewrites unless the user explicitly asks for an edit outside the Logseq extension's narrow write tools.
- **Need live Logseq app state**: this package intentionally uses direct graph files only; do not reintroduce bridge/plugin behavior.
