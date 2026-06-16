# Logseq live bridge manual smoke

Use a disposable/test Logseq graph. Do not run live mutation smoke against important notes first.

## Preconditions

1. Build the plugin:

   ```bash
   cd packages/logseq/logseq-plugin
   bun run build
   ```

2. Start Pi with the Logseq extension loaded.
3. Run `/logseq:bridge start` in Pi and copy the printed WebSocket endpoint and pairing token.
4. Copy or symlink `packages/logseq/logseq-plugin` to `~/.logseq/plugins/pi-bridge`.
5. In Logseq, enable developer mode and load the unpacked plugin.
6. In the plugin webview/local storage, set:
   - `pi.logseqBridge.token` to the pairing token printed by Pi.
   - `pi.logseqBridge.url` to the printed endpoint if it is not the default `ws://127.0.0.1:52317/v1/bridge`.

## Smoke steps

1. Run `logseq_bridge_status`.
   - Expected: connected/authenticated status, `source: "live-bridge"`, and advertised capabilities.
2. Open a page and select or edit a block in Logseq.
3. Run `logseq_current_context`.
   - Expected: current graph/page/block/selection/editing state from the live bridge.
4. Run a small bounded query with `logseq_datascript_query`, for example a query that finds a few pages.
   - Expected: bounded JSON-compatible result; large output reports truncation.
5. Insert a test block with `logseq_live_insert_block` against the disposable page or a known parent block UUID.
   - Expected: block appears in Logseq and tool result reports `source: "live-bridge"`.
6. Update that test block with `logseq_live_update_block`.
   - Expected: block content changes in Logseq.
7. Run `/logseq:bridge stop`.
   - Expected: `logseq_bridge_status` reports disconnected/stopped and live tools fail clearly instead of hanging.
8. Confirm Phase 1 filesystem tools such as `logseq_search` still work without the bridge.

## Notes

- The bridge binds to loopback only and requires the pairing token before capability advertisement or live requests.
- The plugin uses official Logseq plugin APIs only.
- Do not edit `~/.logseq/graphs/*.transit`, IndexedDB, or Logseq app source.
