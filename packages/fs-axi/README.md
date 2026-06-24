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
