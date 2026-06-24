# pi-session-axi

AXI-style bounded tools for Pi session JSONL logs.

## Tools

- `session_query` — list, resolve, and schema-search prior Pi sessions.
- `session_read` — read one session as a summary, transcript, tool table, or excerpt.
- `session_report` — compute usage/error reports or extractive handoff context.

Examples:

```ts
session_query({ mode: "recent", scope: "project", limit: 10 })
session_query({ mode: "search", query: "bash", toolName: "bash" })
session_read({ ref: "current", mode: "tools", limit: 50 })
session_report({ kind: "usage_stats", scope: "global", toolName: "bash" })
```

Defaults are read-only, project-scoped, redacted, and bounded. Use `scope:"global"` explicitly when you need to inspect all Pi sessions under `~/.pi/agent/sessions`.
