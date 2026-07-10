# pi-obsidian-axi

AXI-inspired consolidated Pi tools for Obsidian vault work.

Tools:

- `obsidian_read` — read full notes, outlines, section lists, one section, or heading context.
- `obsidian_query` — compact read-only vault queries: home, files, folders, search, markers, tasks, backlinks, unresolved, orphans, deadends, wordcount.
- `obsidian_report` — combined context reports: page context, impact, marker dashboard, status, namespace summary, divergence report, reading path, route suggestion, post-write summary, docs contract checks, spec implementation maps, marker lifecycle checks, vault protocol checks, docs VCS status/commit planning, heading resolver, heading-link formatter, usage stats, suggestion stats, safety stats, and path trajectory stats.
- `obsidian_write` — one consolidated mutation tool for explicit writes only.

When a vault is detected, the extension also sets a footer/status-line entry such as `Obsidian: cooking` so the current active vault is visible during the session.

## Vault resolution

The extension is inactive unless a vault is explicitly configured. It first looks for repo-local project metadata by walking up from the Pi session/tool cwd and reading `.agent/project.json`. This lets every Jujutsu workspace point at one canonical vault through a tracked `docs` symlink instead of cloning the vault per workspace.

Supported shape:

```json
{
  "project": "rmh",
  "docs": {
    "path": "docs",
    "kind": "obsidian-vault",
    "vaultId": "rmh-docs",
    "realPathPolicy": "follow-symlink"
  }
}
```

`docs.path` is resolved relative to the directory containing `.agent/project.json`; if it is a symlink, the extension follows it with `realpath` and uses the resolved path as the vault root. When no repo-local config is found, set **both** `PI_OBSIDIAN_VAULT_ID` and `PI_OBSIDIAN_VAULT_PATH`. The extension does not infer a vault from a nearby `.obsidian/` directory or from Obsidian's application config/last-opened vault. If neither configuration source is present, it registers no `obsidian_*` tools and installs no vault protections.

## Write safety

When an active vault is detected, this extension protects it from generic mutation tools:

- generic `write` and `edit` calls targeting paths inside the active vault are blocked;
- `bash` commands that reference or enter the active vault are blocked, even for read-only commands;
- vault content search should go through `obsidian_query({kind:"search"})`, which uses shared fs-axi search semantics for bounded literal/regex results;
- advanced non-vault repository search should go through `fs_search` instead of raw `rg`/`find`/`grep`;
- vault mutations should go through `obsidian_write`, which accepts safe vault-relative paths only.

`obsidian_write` rejects absolute paths, `~`, and `..` segments. Use generic file tools for non-vault files. Note paths may include heading fragments such as `Docs/Guide.md#Install`; read/report/write tools normalize the note path and use the fragment as the heading when applicable. Nested Obsidian heading links such as `[[Page#Parent#Child]]` are validated and formatted.

Supported actions:

- `create`
- `append` / `prepend` (`prepend` preserves YAML frontmatter by inserting after it)
- `insert_section` / `replace_section` by heading
- `set_property` / `remove_property` for top-level YAML frontmatter keys
- `task_update` by line number
- `rename` / `move`
- `extract_section`

For higher-risk structural mutations (`rename`, `move`, `extract_section`), call `obsidian_report({kind:"impact", path:"..."})` first and pass `confirm:true` to `obsidian_write`.

Pass `dryRun:true` to validate and preview the intended mutation without writing files or creating audit records. Write results and dry runs show a compact mutation summary by default; press the configured tool-output expand key (normally Ctrl+O) to show the full `mutation_preview` content in the TUI.

## Heading-link helpers

Use `obsidian_report({kind:"heading_resolver", path:"Docs/Guide.md", topic:"Install"})` to resolve likely heading targets and return canonical Obsidian wikilinks. Use `obsidian_report({kind:"format_heading_links", content:"Docs/Guide.md | Parent#Child"})` to batch-format links.

Content-bearing writes (`create`, `append`, `prepend`, `insert_section`, `replace_section`) also expand placeholders before writing or dry-running:

```md
See {{heading-link: Docs/Guide.md | Parent#Child}}.
```

becomes:

```md
See [[Docs/Guide#Parent#Child]].
```

Ambiguous or missing page/heading targets fail before mutation and return candidate links in the error where possible.

After every successful write, the tool appends a JSONL audit record with timestamp, vault id/path, Pi session metadata, tool call id, action, affected paths, output path, and summary. By default logs live outside the vault/repo at `~/.pi/obsidian-axi/vaults/<vault-id>-<path-hash>/pi-mutations.jsonl` so VCS cleanup commands do not touch generated audit state. Set `PI_OBSIDIAN_AXI_LOG_LOCATION=vault` to opt back into `.obsidian/pi-mutations.jsonl`. Dry runs and no-ops are not audited.

After every successful write, the tool returns the mutation preview plus a compact post-write summary with word/headline counts, unresolved links from the affected page, outline context, and next-step suggestions for `obsidian_report({kind:"post_write_summary"})`, `page_context`, and `docs_commit_plan`.

## Docs repo VCS ergonomics

When the active vault is also a Jujutsu repository, use:

- `obsidian_report({kind:"docs_vcs_status"})` to show the docs repo working-copy status, changed files, and current change.
- `obsidian_report({kind:"docs_commit_plan"})` to add a suggested docs commit message and copyable `jj --repository <vault> ...` commands.

Pass `topic:"..."` to `docs_commit_plan` to seed the suggested `docs: ...` message. These reports are read-only; they do not describe, commit, or create changes.

## Usage telemetry

The extension appends lightweight JSONL usage telemetry to `pi-usage.jsonl` next to the mutation log. By default this is outside the vault/repo at `~/.pi/obsidian-axi/vaults/<vault-id>-<path-hash>/pi-usage.jsonl`; set `PI_OBSIDIAN_AXI_LOG_LOCATION=vault` to write `.obsidian/pi-usage.jsonl` instead.

Telemetry is append-only and bounded: logs rotate at 5 MB, in-memory suggestion tracking keeps only recent suggestions, and large fields are stored as counts/hashes/previews rather than full outputs. It records:

- Obsidian tool calls, durations, success/error categories, parameters, output sizes, result counts, and `full`/`dryRun` usage.
- `next[N]` suggestions emitted, followed, and expired, including rank, latency, and call distance.
- Workflow transitions such as dry-run→write, impact-report→write, write→post-write-summary, and sections→section-read.
- Path-touch trajectories for vault files/folders, including operation, role, namespace, per-turn grouping, path transitions, read/write distribution, cold writes, heading-fragment normalization, and revisit rates.
- Generic write/edit/bash blocks from vault write protection, including strict blocking for shell commands that touch the vault.
- Session-start vault dashboard snapshots.

Inspect the data with:

- `obsidian_report({kind:"usage_stats"})`
- `obsidian_report({kind:"suggestion_stats"})`
- `obsidian_report({kind:"safety_stats"})`
- `obsidian_report({kind:"path_trajectory_stats"})

This package intentionally keeps the tool surface small and returns compact summaries with totals, line refs, truncation hints, and next-step suggestions. Additional checks belong as `obsidian_report` kinds rather than separate tools.
