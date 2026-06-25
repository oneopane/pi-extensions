# pi-lsp-axi

AXI-style bounded read-only Language Server Protocol tools for Pi.

## MVP scope

- Server: `basedpyright`
- Files: `.py`, `.pyi`
- Tool: `lsp_symbols`

## Tools

- `lsp_symbols` — document symbol summaries with views for outline, classes, functions, methods, docstrings, and imports.

Examples:

```ts
lsp_symbols({ path: "src/app.py" })
lsp_symbols({ path: "src/app.py", view: "functions", limit: 50 })
lsp_symbols({ path: "src/app.py", query: "config" })
```

All paths are safe repository-relative paths. Output is bounded by `limit` and `maxChars`/`full` where supported. The MVP starts `basedpyright-langserver --stdio` per call and returns a definitive `server_unavailable` status if the server is not installed.
