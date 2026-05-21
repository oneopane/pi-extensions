# AGENTS.md

## 1. Package role

- Pi extension for safe Logseq graph interaction.
- Phase 1 is filesystem-backed and treats Markdown/Org files in the selected graph root as source of truth.
- Phase 2 live bridge work is forbidden until the Step 8 stop gate is explicitly approved by the user.

## 2. Surfaces

- User-facing Pi extension from `packages/logseq/index.ts`.
- Model-facing tools must use the `logseq_` prefix.
- User commands must use `/logseq` or `/logseq:*` prefixes.

## 3. Operational boundary

- Never mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron app support cache, or Logseq app source.
- Do not inject JavaScript into Logseq outside the official plugin system.
- Phase 1 mutations are limited to creating pages and appending to pages/journals under the graph root.
- Keep path containment fail-closed, including traversal, absolute paths, and symlink escapes.

## 4. Testing

- `bun run typecheck:logseq`
- `bun run typecheck:test:logseq`
- `bun run test:logseq`
- Prefer package-local deterministic tests while iterating.

## 5. Common pitfalls

- Hardcoding `~/Documents/logseq` as the only graph.
- Writing outside `pages/` or `journals/` in Phase 1.
- Reimplementing full mldoc parsing.
- Starting Phase 2 bridge/plugin files before explicit approval.
