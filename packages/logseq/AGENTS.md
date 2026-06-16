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
- Mutations are limited to creating pages and appending to pages/journals under the graph root until richer direct graph tools exist.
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
