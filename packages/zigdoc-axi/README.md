# pi-zigdoc-axi

AXI-style bounded read-only tools for the `zigdoc` CLI.

## Tools

- `zigdoc_query` — look up docs for one Zig symbol, such as `std.ArrayList`.
- `zigdoc_imports` — run `zigdoc --dump-imports` in a Zig project directory containing `build.zig`.

Examples:

```ts
zigdoc_query({ symbol: "std.ArrayList" })
zigdoc_query({ symbol: "vaxis.Window", path: "examples/zig-app" })
zigdoc_imports({ path: "examples/zig-app" })
```

All paths are safe repository-relative paths. Symbols are single non-option values, not shell strings. Output is bounded by `maxChars` unless `full:true` is requested.
