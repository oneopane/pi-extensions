---
name: logseq
description: Safe direct Logseq graph workflows in Pi. Use when reading, searching, creating, appending to, or otherwise inspecting Logseq pages and journals from graph files without requiring the Logseq app to be running.
---

# Logseq Pi Workflows

Use Pi's first-class `logseq_*` tools for Logseq work. These tools operate directly on classic/OG Logseq graph files; do not assume the Logseq app is running.

## Safety rules

- Never mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron app support cache, or Logseq app source files.
- Do not inject JavaScript into Logseq.
- Writes are limited to creating pages under `pages/` and appending blocks to files under `pages/` or `journals/` until richer block-aware tools exist.
- When graph location is ambiguous, call `logseq_graph_info` first or ask for `graphRoot`.
- Prefer `dryRun: true` before create/append operations when the user has not explicitly approved writing.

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
| Create a new page | `logseq_create_page` |
| Append blocks to page | `logseq_append_to_page` |
| Append blocks to journal | `logseq_append_to_journal` |

## Typical workflow

1. Resolve the graph: `logseq_graph_info`.
2. Discover content: `logseq_list_pages`, `logseq_list_journals`, or `logseq_search`.
3. Read relevant files: `logseq_read_page` or `logseq_read_journal`.
4. Use `logseq_get_page_blocks` or `logseq_search_blocks` when block structure, refs, tags, properties, UUIDs, or task markers matter.
5. Preview intended writes with `dryRun: true` when appropriate.
5. Apply narrow create/append operations only after intent is clear.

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

### Append a journal note safely

```text
1. logseq_graph_info
2. logseq_append_to_journal { date: "YYYY-MM-DD", blocks: [...], dryRun: true }
3. Confirm with user if needed
4. logseq_append_to_journal { date: "YYYY-MM-DD", blocks: [...] }
```

## Troubleshooting

- **No graph root provided**: ask for `graphRoot`, set `LOGSEQ_GRAPH_ROOT`, or ensure `~/Documents/logseq` exists.
- **Page exists during create**: use `logseq_append_to_page` instead of creating.
- **Need to edit existing Markdown content**: avoid broad rewrites; prefer append tools or ask for explicit approval and use normal file tools only if the requested edit is outside the Logseq extension's narrow write tools.
