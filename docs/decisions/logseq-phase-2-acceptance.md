# Logseq Phase 2 acceptance

Date: 2026-06-15  
Status: accepted with manual-smoke deferral

## Decision

Accept the deterministic implementation of the optional Logseq live bridge for Phase 2 Steps 9–12, with real Logseq manual smoke deferred to an opt-in disposable-graph run.

Phase 2 adds:

- versioned JSON-RPC-like bridge envelopes and bounded serialization;
- pairing-token authentication that fails closed;
- an opt-in Pi-hosted localhost WebSocket bridge at `/v1/bridge`;
- a manual-install Logseq plugin client that connects outbound and uses official plugin APIs;
- live tools for status, current context, DataScript query, block insert, and block update;
- preservation of all Phase 1 filesystem fallback tools.

## Evidence

Implementation files:

- `packages/logseq/src/bridge/protocol.ts`
- `packages/logseq/src/bridge/auth.ts`
- `packages/logseq/src/bridge/server.ts`
- `packages/logseq/src/bridge/service.ts`
- `packages/logseq/src/tools/liveTools.ts`
- `packages/logseq/logseq-plugin/`
- `packages/logseq/docs/manual-smoke.md`

Validation:

```text
bun run typecheck:logseq — pass
bun run typecheck:test:logseq — pass
bun run test:logseq — pass (63 tests)
cd packages/logseq/logseq-plugin && bun run build — pass
bun run typecheck — pass
bun run test — pass
bash scripts/check-generated-artifacts.sh — pass
bun run test:local-gate — pass
```

Manual smoke:

- Not run in this pass.
- Deferred because it requires a real running Logseq app and should be performed against a disposable/test graph.
- Smoke procedure is documented in `packages/logseq/docs/manual-smoke.md`.

## Known limitations

- The bridge server currently requires the Bun runtime.
- The plugin is manual-install only; there is no auto-install or token provisioning.
- Live writes are limited to narrow `logseq.Editor` insert/append/update methods.
- Delete/move/rename/property mutation helpers remain deferred.
- No real Logseq E2E test runs in the default gate.

## Boundaries preserved

- Phase 1 filesystem tools continue to work without Logseq or the plugin.
- The bridge does not start on extension load.
- The bridge binds to loopback only.
- Authentication is required before capability advertisement or live API calls.
- Live mutation tools do not silently fall back to filesystem writes for UUID-based operations.
