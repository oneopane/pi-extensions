# pi-fs-axi

AXI-style bounded filesystem tools for Pi.

## Tools

- `fs_search` — content search (rg-like) and path/name/glob search (fd/find-like).
- `fs_inventory` — bounded list/tree/count summaries with generated directories ignored by default.
- `fs_inspect` — metadata plus head/tail/range snippets.
- `fs_mutate` — dry-run-only mutation previews for simple filesystem operations.

Examples:

```ts
fs_search({ query: "Runtime", path: "packages", mode: "content", limit: 25 })
fs_search({ query: "*.test.ts", mode: "path", path: "packages", limit: 50 })
fs_inventory({ path: "packages/shared", mode: "tree", depth: 2 })
fs_inspect({ path: "package.json", mode: "head", lines: 40 })
fs_mutate({ action: "remove", path: "tmp/generated.log", dryRun: true })
```

All paths are safe repository-relative paths. Absolute paths, `~`, NUL bytes, and `..` traversal are rejected. Use domain tools such as `obsidian_*` and `logseq_*` inside protected knowledge-base roots.

## Content-search backend

For supported `fs_search({ mode: "content" })` requests, this extension reuses one session-scoped FFF index rooted at the current workspace. It warms after `session_start`, waits briefly for index readiness on demand, and destroys the finder on `session_shutdown` or a root change. `mode:"path"` remains the existing shared filesystem walker; Obsidian continues to call the synchronous shared `rg`/fallback search.

FFF is used only when it can preserve the request semantics. The content-search default is `includeHidden:false`; pass `includeHidden:true` to search hidden paths through the exact retained `rg`/TypeScript fallback. Fallback is also used for unavailable native binaries, readiness failure, unsupported case/scope/constraint combinations, and `includeGenerated:true`.

FFF results use native relevance/file ordering and are paginated with an opaque process-local `cursor`. A bounded page has `totalRelation:"lower-bound"`, displayed as `total: >=N`, because FFF does not expose a corpus-wide total without consuming every page. `hasMore` and `nextCursor` indicate continuation availability. Cursors are bound to the normalized query and workspace root, are bounded in memory, and are invalidated by shutdown/root changes; an invalid continuation fails rather than restarting through fallback.

The first index scan has a setup cost. In the supported fixture workload, repeated warm FFF searches were faster than spawning repeated `rg` searches; see `docs/spikes/fs-axi-fff-compatibility.md`. No persistent FFF history or frecency database is configured.
