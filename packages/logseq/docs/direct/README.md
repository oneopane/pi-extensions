# Direct Logseq graph support

This package now treats classic/OG Logseq graph files as the integration boundary. Tools read and write Markdown/Org files under an explicit graph root; they do not require the Logseq desktop app, a plugin, IndexedDB, or transit cache access.

## Supported source-of-truth files

- `pages/**` and `journals/**` are discovered recursively.
- Text extensions: `.md`, `.markdown`, `.org`.
- Built-in ignores include Logseq recycle/backup/version paths, hidden filesystem entries, and symlink escapes.
- `logseq/config.edn` is parsed conservatively for `:hidden` and `:file/name-format`.

## Direct graph behavior covered by fixtures

The fixture in `fixtures/basic-graph` documents the current deterministic subset:

- triple-lowbar namespace filenames (`Project___Alpha.md` -> `Project/Alpha`);
- path-derived namespace refs and lookup aliases for nested pages;
- page metadata from `aliases::` and `tags::`;
- Markdown outline blocks, task markers, priorities, refs, block refs, UUIDs, and properties;
- basic Org heading/property parsing;
- hidden path exclusion through `logseq/config.edn`.

The matching golden in `goldens/basic-index.json` is generated from `indexDirectGraphBlocks` and is asserted by package tests. Update the fixture and golden together when intentionally changing direct graph semantics.

## Mutation boundary

Write tools remain filesystem-only and conservative:

- page create/append and journal append write only under `pages/` or `journals/`;
- block-aware mutation is Markdown-focused, rejects duplicate UUID ambiguity, and rejects Org mutation;
- callers should use `dryRun` when previewing changes for a user.
