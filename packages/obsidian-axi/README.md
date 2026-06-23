# pi-obsidian-axi

AXI-inspired consolidated Pi tools for Obsidian vault work.

Tools:

- `obsidian_read` — read full notes, outlines, section lists, one section, or heading context.
- `obsidian_query` — compact read-only vault queries: home, files, folders, search, markers, tasks, backlinks, unresolved, orphans, deadends, wordcount.
- `obsidian_report` — combined context reports: page context, impact, marker dashboard, status, namespace summary, divergence report, reading path, route suggestion, post-write summary, docs contract checks, spec implementation maps, marker lifecycle checks, and vault protocol checks.
- `obsidian_write` — one consolidated mutation tool for explicit writes only.

## Write safety

When an active vault is detected, this extension protects it from generic mutation tools:

- generic `write` and `edit` calls targeting paths inside the active vault are blocked;
- mutating `bash` commands that reference the active vault path are blocked;
- vault mutations should go through `obsidian_write`, which accepts safe vault-relative paths only.

`obsidian_write` rejects absolute paths, `~`, and `..` segments. Use generic file tools for non-vault files.

Supported actions:

- `create`
- `append` / `prepend` (`prepend` preserves YAML frontmatter by inserting after it)
- `insert_section` / `replace_section` by heading
- `set_property` / `remove_property` for top-level YAML frontmatter keys
- `task_update` by line number
- `rename` / `move`
- `extract_section`

For higher-risk structural mutations (`rename`, `move`, `extract_section`), call `obsidian_report({kind:"impact", path:"..."})` first and pass `confirm:true` to `obsidian_write`.

Pass `dryRun:true` to validate and preview the intended mutation without writing files or creating audit records. Write results and dry runs include a `mutation_preview` block showing the inserted/replaced/moved content or affected line summary; pass `full:true` to show long previews without truncation.

After every successful write, the tool appends a JSONL audit record to `.obsidian/pi-mutations.jsonl` with timestamp, vault id/path, Pi session metadata, tool call id, action, affected paths, output path, and summary. Dry runs and no-ops are not audited.

After every successful write, the tool returns the mutation preview plus a compact post-write summary with word/headline counts, unresolved links from the affected page, outline context, and next-step suggestions for `obsidian_report({kind:"post_write_summary"})` and `page_context`.

This package intentionally keeps the tool surface small and returns compact summaries with totals, line refs, truncation hints, and next-step suggestions. Additional checks belong as `obsidian_report` kinds rather than separate tools.
