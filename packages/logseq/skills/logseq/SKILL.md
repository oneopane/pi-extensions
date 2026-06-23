---
name: logseq
description: Safe direct Logseq graph workflows in Pi. Use when reading, searching, querying, creating, renaming, appending to, or otherwise inspecting Logseq pages and journals from graph files without requiring the Logseq app to be running.
---

# Logseq Pi Workflows

Use Pi's first-class `logseq_*` tools for Logseq work. These tools operate directly on classic/OG Logseq graph files; do not assume the Logseq app is running.

## Safety rules

- Never mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron app support cache, or Logseq app source files.
- Do not inject JavaScript into Logseq.
- Writes are limited to `logseq_*` tools: creating/renaming pages under `pages/`, exact page-reference rewrites during page rename, exact page/journal text replacements, appending blocks to files under `pages/` or `journals/`, UUID-targeted Markdown block mutations, and extension-owned provenance appends to `logseq/pi-mutations.jsonl`. Block-aware tools reject Org mutation and duplicate UUID ambiguity.
- When graph location is ambiguous, call `logseq_graph_info` first or ask for `graphRoot`.
- Prefer the consolidated `logseq_edit` + `logseq_apply_dry_run` flow for mutations: `logseq_edit` always previews and returns a `dryRunId`; call `logseq_apply_dry_run` only after reviewing that specific preview.
- Legacy mutation tools remain in code for compatibility/testing but are not exposed to the model by default during validation. Use `logseq_edit` and `logseq_apply_dry_run`.
- Page-like tool inputs may be plain titles or exactly one full page ref such as `[[Projects/Pi]]`; avoid embedded or malformed refs because mutation tools normalize them and will not create literal `[[...]]` page files.
- Do not use direct `write`, `edit`, or mutating `bash` commands against Logseq graph roots; the extension blocks these and will hint to use the Logseq tools.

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
| Query Pi mutation provenance | `logseq_query_mutations` |
| Preferred mutation preview/apply | `logseq_edit`, then `logseq_apply_dry_run` with the returned `dryRunId` |
| Create a new page | `logseq_edit { operation: "create_page", ... }` or legacy `logseq_create_page` |
| Rename a page and refs | `logseq_edit { operation: "rename_page", ... }` or legacy `logseq_rename_page` |
| Exact-edit a page/journal | `logseq_edit { operation: "exact_text_edit", ... }` or legacy `logseq_edit_page` |
| Append blocks to page/journal | `logseq_edit { operation: "append_blocks", ... }` or legacy append tools |
| Convert/import Markdown file | `logseq_edit { operation: "import_markdown", ... }` or legacy `logseq_from_markdown` |
| Update/insert Markdown block by UUID | `logseq_edit { operation: "update_block" | "insert_child_block" | "insert_sibling_block", ... }` or legacy block tools |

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
3. Confirm the target file, title-property behavior, and reference rewrite count with the user if needed
4. logseq_rename_page { fromPage: "Old", toPage: "New" }
```

Notes: `logseq_rename_page` renames the page file, updates a leading `title::` property by default when present, and rewrites exact `[[Old]]` page references in pages and journals by default. Pass `rewriteReferences: false` to preserve old link text.

### Exact-edit a page or journal safely

```text
1. logseq_read_page { page: "Target" } or logseq_read_journal { date: "YYYY-MM-DD" }
2. logseq_edit_page { page: "Target", edits: [{ oldText: "exact existing text", newText: "replacement" }], dryRun: true }
3. Confirm the before/after diff if needed
4. logseq_edit_page { page: "Target", edits: [{ oldText: "exact existing text", newText: "replacement" }] }
```

Notes: Use `logseq_edit_page` when the target text is known but a block UUID is inconvenient. Every `oldText` must match exactly once in the target file; merge overlapping edits into one replacement. Use `date` instead of `page` to edit an existing journal. In Pi's TUI, expand the tool result to view the generated unified patch.

### Import a Markdown file safely

```text
1. logseq_graph_info
2. logseq_from_markdown { sourcePath: "docs/plans/example.md", page: "Implementation plan/example", dryRun: true }
3. Confirm the converted blocks and target page/journal if needed
4. logseq_from_markdown { sourcePath: "docs/plans/example.md", page: "Implementation plan/example" }
```

Notes: `logseq_from_markdown` strips leading YAML frontmatter, converts headings/paragraphs/lists/code fences into Logseq blocks, and appends to the target page or journal. Use `date` instead of `page` for journals.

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
