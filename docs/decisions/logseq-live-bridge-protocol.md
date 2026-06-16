# Logseq live bridge protocol

Date: 2026-06-15  
Status: proposed for Phase 2  
Scope: optional live bridge for classic/OG Logseq `0.10.15`

## Decision

Phase 2 should use a JSON-RPC-like request/response protocol over a single localhost WebSocket.

Pi should host the bridge server on `127.0.0.1`; the Logseq plugin should connect outbound, authenticate with a local pairing token, advertise capabilities, and then service a narrow set of live Logseq requests through official plugin APIs.

Phase 1 filesystem-backed tools remain the fallback and must continue working when Logseq is closed, the plugin is absent, authentication fails, or the bridge is disconnected.

## Protocol shape

Use versioned JSON envelopes with:

- protocol version;
- request id;
- method;
- params;
- result or structured error;
- event messages;
- explicit capability advertisement;
- request timeouts;
- bounded/truncated result serialization.

Illustrative envelope only:

```json
{ "version": 1, "id": "req-1", "method": "context.current", "params": {} }
```

```json
{ "version": 1, "id": "req-1", "result": { "page": "Home" } }
```

```json
{ "version": 1, "event": "capabilities", "params": { "capabilities": ["current-context", "editor-read", "editor-write", "datascript-query"] } }
```

## Transport

Chosen transport: WebSocket-only with JSON-RPC-like messages.

Rejected/default-deferred alternatives:

- **HTTP + WebSocket:** adds a second local control surface and more auth/lifecycle complexity without clear initial value.
- **Plugin-hosted server:** leaves server capability/lifecycle dependent on Logseq plugin sandbox behavior and makes ownership less clear.
- **Filesystem-only Phase 2:** safe, but does not provide current editor context, selected blocks, DataScript queries, or UUID-based live mutation.

## Auth and pairing

The bridge must not trust localhost alone.

Minimum requirements:

- bind Pi server to `127.0.0.1` only;
- generate a high-entropy pairing token;
- store the token in a user-private Pi-owned state/config location, not in the Logseq graph;
- require authentication before capability advertisement or live API calls;
- fail closed on missing, malformed, or incorrect tokens;
- support future token rotation/revocation.

## Initial capabilities

Advertise capabilities explicitly after successful authentication.

Initial capability set:

- `current-context`
- `editor-read`
- `editor-write`
- `datascript-query`

Capabilities should be granular enough that Pi tools can fail clearly when a plugin version lacks a requested operation.

## Initial live tool surface

Recommended initial Pi tools:

- `logseq_bridge_status`
- `logseq_current_context`
- `logseq_datascript_query`
- `logseq_live_insert_block`
- `logseq_live_update_block`

Every result should disclose its source in details, for example:

```ts
details: {
  source: "live-bridge" | "filesystem",
  bridgeConnected: boolean
}
```

## Logseq API mapping

Use official Logseq plugin APIs only.

Read/context APIs:

- `logseq.App.getCurrentGraph()`
- `logseq.App.getCurrentGraphConfigs()` where needed
- `logseq.Editor.getCurrentPage()`
- `logseq.Editor.getCurrentBlock()`
- `logseq.Editor.getSelectedBlocks()`
- `logseq.Editor.checkEditing()`
- `logseq.Editor.getEditingBlockContent()`
- `logseq.Editor.getCurrentPageBlocksTree()` only when bounded/truncated

Query APIs:

- `logseq.DB.datascriptQuery(query, ...inputs)`
- optionally `logseq.DB.q(dsl)` later if a DSL query tool is explicitly designed

Mutation APIs:

- `logseq.Editor.insertBlock()`
- `logseq.Editor.appendBlockInPage()`
- `logseq.Editor.updateBlock()`

## Deferred live operations

Do not expose initially:

- generic `logseq.Editor.*` passthrough;
- delete block;
- move block;
- rename/delete page;
- arbitrary batch block-tree editing;
- property mutation helpers;
- app state mutation;
- plugin auto-installation;
- remote/network access beyond localhost.

## Fallback behavior

Phase 1 filesystem-backed tools remain authoritative fallback for file operations.

Rules:

- read/search/create/append filesystem tools continue to work with no bridge;
- live tools return clear disconnected/auth/timeout errors instead of hanging;
- live read tools may present filesystem fallback only when semantics match;
- live mutation tools must not silently fall back to filesystem unless the operation is semantically identical;
- UUID-based update/insert operations require the live bridge.

## Testing requirements

Before real Logseq plugin work:

- schema tests reject malformed protocol messages;
- auth tests fail closed;
- fake client/server tests cover request/response, events, timeouts, disconnects, and structured errors;
- serialization tests cover large DataScript results and non-plain nested values.

Before acceptance:

- package-local Logseq tests pass;
- Phase 1 fallback tests still pass;
- manual smoke against a disposable Logseq graph verifies plugin connection, current context, DataScript query, insert, and update;
- no default test requires a real running Logseq app.

## Risks

| Risk | Mitigation |
|---|---|
| Local malicious process connects to bridge | `127.0.0.1` binding plus pairing token auth |
| Plugin sandbox blocks WebSocket | Prove with minimal manual smoke before expanding live tools |
| DataScript result is too large or non-serializable | bounded serialization, truncation, and structured errors |
| Live mutation corrupts graph state | narrow official `logseq.Editor` wrappers, fake tests, disposable graph smoke |
| Bridge displaces filesystem safety | keep Phase 1 tools unchanged and source-disclosed |

## Evidence

- `packages/logseq/index.ts` registers Phase 1 read/write tools and `/logseq` without a bridge.
- `packages/logseq/src/graph.ts` and `packages/logseq/src/paths.ts` provide filesystem graph resolution and path containment.
- `docs/decisions/logseq-phase-1-acceptance.md` accepts Phase 1 and keeps Phase 2 gated.
- Logseq `0.10.15` source exposes the required plugin APIs in `libs/src/LSPlugin.ts`, `libs/src/LSPlugin.user.ts`, and `src/main/logseq/api.cljs`.
- Local installed Logseq version was verified as `0.10.15`.

## Status

This decision records the recommended Phase 2 protocol direction. It does not authorize implementation by itself; Phase 2 remains subject to explicit user approval and the plan gate.
