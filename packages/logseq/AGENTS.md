# AGENTS.md

## 1. Package role

- Pi extension for safe Logseq graph interaction.
- Direct graph tooling is filesystem-backed and treats Markdown/Org files in the selected graph root as source of truth.
- Live bridge/plugin behavior has been removed from the package direction; do not add it back unless explicitly requested.

## 2. Surfaces

- User-facing Pi extension from `packages/logseq/index.ts`.
- Model-facing tools must use the `logseq_` prefix.
- User commands must use `/logseq` or `/logseq:*` prefixes.

## 3. Operational boundary

- Never mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron app support cache, or Logseq app source.
- Do not inject JavaScript into Logseq.
- Mutations are limited to Logseq extension tools, including exact page-reference rewrites during page rename and exact page/journal text replacements; direct `write`/`edit` calls into graph roots are blocked and agents should use `logseq_*` tools instead.
- Successful non-dry-run Logseq mutation tools may append extension-owned provenance records to `logseq/pi-mutations.jsonl` inside the graph.
- Keep path containment fail-closed, including traversal, absolute paths, and symlink escapes.

## 4. Testing

- `bun run typecheck:logseq`
- `bun run typecheck:test:logseq`
- `bun run test:logseq`
- Prefer package-local deterministic tests while iterating.

## 5. Common pitfalls

- Hardcoding `~/Documents/logseq` as the only graph.
- Writing outside `pages/` or `journals/`.
- Reimplementing full mldoc parsing before fixtures and direct graph semantics are documented.
- Reintroducing live bridge/plugin files.
