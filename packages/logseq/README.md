# Logseq Pi Extension

Safe, local Pi extension for interacting with classic/OG Logseq graphs.

## Status

Phase 1 filesystem-backed read/search and create/append tools are implemented. Phase 2 live tool registration is available behind an optional Logseq plugin bridge; when the bridge is disconnected, Phase 1 tools remain the safe fallback.

## Graph selection and path safety

Graph resolution prefers an explicit `graphRoot`, then `LOGSEQ_GRAPH_ROOT`, then `~/Documents/logseq` if it looks like a Logseq graph. A graph must contain at least one of `pages/`, `journals/`, or `logseq/`.

All graph file operations must use the package path helpers. They reject absolute paths, `..` traversal, and realpath-resolved symlink escapes outside the selected graph root.

## Phase 1 scope

Phase 1 uses Markdown/Org files under a selected graph root to:

- discover graph information with `logseq_graph_info`;
- list pages with `logseq_list_pages`;
- read pages/journals with `logseq_read_page` and `logseq_read_journal`;
- search graph files with bounded output using `logseq_search`;
- create pages with `logseq_create_page`;
- append blocks to pages and journals with `logseq_append_to_page` and `logseq_append_to_journal`.

## Filename, journal, and Markdown support

- Existing page lookup scans `pages/` for `.md`, `.markdown`, and `.org` files before creating new paths.
- Namespaced page creation uses triple-lowbar file stems, e.g. `Projects/Pi` -> `Projects___Pi.md`.
- Journals use classic `yyyy_MM_dd.md` names.
- Block append formatting uses Logseq-style `- ` bullets and tab-indented child blocks.

## Current commands and tools

- `/logseq` — show extension status.
- `/logseq:bridge` — manage the opt-in localhost bridge service (`status`, `start`, `stop`).

Filesystem-backed Phase 1 tools:

- `logseq_graph_info`
- `logseq_list_pages`
- `logseq_read_page`
- `logseq_read_journal`
- `logseq_search`
- `logseq_create_page`
- `logseq_append_to_page`
- `logseq_append_to_journal`

Optional live bridge tools:

- `logseq_bridge_status` — inspect bridge connection, authentication, and advertised capabilities.
- `logseq_current_context` — read current page/block/selection/editor context from a connected Logseq plugin bridge.
- `logseq_datascript_query` — run bounded DataScript queries through the bridge.
- `logseq_live_insert_block` — insert a block through official Logseq editor APIs via the bridge.
- `logseq_live_update_block` — update a block by UUID through official Logseq editor APIs via the bridge.

Mutation tools are intentionally narrow: Phase 1 tools only create pages under `pages/` and append to files under `pages/` or `journals/`. Use `dryRun` to preview create/append operations without writing. Live mutation tools require a connected bridge with `editor-write`; they do not silently fall back to filesystem writes because UUID-based editor operations are not semantically identical to Markdown appends.

Phase 1 must not edit Logseq DataScript transit caches or other app cache files.

## Optional live bridge behavior

The live bridge is optional and local. It does **not** start when the extension loads. Use `logseq_bridge_status` first when connection state is unknown. Live tools return clear disconnected/auth/capability errors instead of hanging. Results include `details.source: "live-bridge"` and `details.bridgeConnected` so agents can distinguish live data from filesystem fallback behavior.

DataScript results and live context serialization are bounded and report `details.truncated` plus `details.omittedChars` when output is shortened.

## Pi-side bridge service

Step 10 adds an opt-in Pi-side localhost WebSocket bridge service. The server always binds to loopback (`127.0.0.1` by default), accepts WebSocket upgrades only at `/v1/bridge`, requires the plugin to authenticate with the pairing token before capabilities or live requests, and uses the existing bridge capability/protocol/auth helpers.

Commands:

- `/logseq:bridge status` — show whether the service is running.
- `/logseq:bridge start [--port n] [--token token]` — start the local service. If no token is supplied, Pi generates a high-entropy pairing token.
- `/logseq:bridge stop` — stop the local service.

The bridge endpoint has the form `ws://127.0.0.1:<port>/v1/bridge`. Configure the Logseq plugin with the endpoint and generated pairing token shown by `/logseq:bridge start`.

The service exposes no graph mutation by itself. Live tools send narrow protocol requests over the authenticated plugin connection; unsupported or disconnected requests fail clearly instead of falling back silently.

## Manual Logseq plugin bridge client

The minimal plugin package lives at `packages/logseq/logseq-plugin`. It is self-contained for manual install and does not modify Logseq app files.

```bash
cd packages/logseq/logseq-plugin
bun run build
```

After building, copy or symlink the plugin directory to `~/.logseq/plugins/pi-bridge`, enable developer mode in Logseq, and load the unpacked plugin. Configure the pairing token in the plugin webview local storage key `pi.logseqBridge.token`; optionally set `pi.logseqBridge.url` to override the default `ws://127.0.0.1:52317/v1/bridge`.

The client fails closed when the token is missing. It uses only the official plugin API names listed in `docs/decisions/logseq-live-bridge-protocol.md` for current context, DataScript query, insert, append, and update operations.

Manual smoke instructions for a disposable graph are in `packages/logseq/docs/manual-smoke.md`.

## Development

```bash
bun run typecheck:logseq
bun run typecheck:test:logseq
bun run test:logseq
```
