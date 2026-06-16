# Pi Bridge Logseq plugin

Manual-install Logseq plugin client for the optional Pi live bridge.

It connects outbound to a Pi-hosted localhost WebSocket, sends the local pairing token, advertises the Phase 2 capabilities, and services only the narrow bridge methods backed by official Logseq plugin APIs:

- `logseq.App.getCurrentGraph()`
- `logseq.App.getCurrentGraphConfigs()`
- `logseq.Editor.getCurrentPage()`
- `logseq.Editor.getCurrentBlock()`
- `logseq.Editor.getSelectedBlocks()`
- `logseq.Editor.checkEditing()`
- `logseq.Editor.getEditingBlockContent()`
- `logseq.Editor.getCurrentPageBlocksTree()`
- `logseq.DB.datascriptQuery(query, ...inputs)`
- `logseq.Editor.insertBlock()`
- `logseq.Editor.appendBlockInPage()`
- `logseq.Editor.updateBlock()`

The plugin does not modify Logseq app files and is not auto-installed by Pi.

## Build

From this repository root:

```bash
cd packages/logseq/logseq-plugin
bun run build
```

This writes `dist/main.js`, loaded by `index.html`.

## Manual install

1. Build the plugin.
2. Copy or symlink `packages/logseq/logseq-plugin` to `~/.logseq/plugins/pi-bridge`.
3. In Logseq, enable developer mode and load/reload the unpacked plugin.
4. Set the pairing token in the plugin webview local storage:
   - key: `pi.logseqBridge.token`
   - value: the Pi bridge pairing token
5. Optional: set `pi.logseqBridge.url` if Pi is not using the default `ws://127.0.0.1:52317/v1/bridge`.
6. Restart/reload the plugin after changing local storage.

The missing-token path fails closed: no WebSocket connection is opened until a non-empty token is available.

## Protocol notes

On WebSocket open the plugin first authenticates:

```json
{
  "version": 1,
  "id": "auth-1",
  "method": "bridge.authenticate",
  "params": { "token": "...", "pluginId": "pi-bridge", "pluginVersion": "0.0.0" }
}
```

Then it advertises:

```json
{
  "version": 1,
  "event": "capabilities",
  "params": {
    "capabilities": ["current-context", "editor-read", "editor-write", "datascript-query"],
    "client": { "name": "pi-logseq-bridge", "protocolVersion": 1 }
  }
}
```

Host requests use version-1 envelopes with `id`, `method`, and `params`; responses include either `result` or a structured `error`.
