# Daemon protocol: HTTP and WebSocket

Draft status: substantive draft.

This document defines the local daemon protocol for v0. The protocol is a **product API over daemon-owned runtimes and daemon projections**, not Pi RPC v2 and not a raw Pi event transport.

It follows the accepted normalization:

- `/v0/runtimes` is the live control surface.
- `/v0/session-files` is the transcript/session-file surface.
- `runtimeId` identifies a live daemon-owned control object.
- `sessionId` / `sessionFile` identify Pi transcript state.
- agent orchestration and context/artifact preparation are daemon-native domains, not future APIs named after current packages.

## Protocol goals

The v0 protocol must prove:

1. Workbench can auto-start/connect to the daemon.
2. Workbench can list, create, attach to, observe, and control live runtimes.
3. Runtime input is explicit: `prompt`, `steer`, `follow-up`, `abort-takeover`.
4. Mutating commands are fenced by controller lease and `runtimeGeneration`.
5. Frontend restart recovers with snapshot + replay or snapshot-only fallback.
6. Daemon crash behavior is explicit and recoverable from persisted metadata/session files.
7. Structured UI/attention requests can be added without changing the core runtime protocol.

## Non-goals

- Do not expose Pi RPC directly as the workbench protocol.
- Do not make raw Pi JSONL or raw Pi events the only frontend state source.
- Do not use `/v0/sessions/:id/input` for live control.
- Do not promise arbitrary Pi extension UI serialization.
- Do not define a universal graph API in v0, even though storage and event IDs should be graph-ready.

## Transport model

Use two local transports first:

- **HTTP** for discovery checks, snapshots, lifecycle mutations, and non-interactive commands.
- **WebSocket** for live events, request/response commands from interactive clients, lease heartbeats, runtime streams, and structured UI/attention requests.

Both transports use JSON and should share the same core types. The protocol should remain transport-agnostic enough to allow a Unix domain socket or other local transport later.

## Discovery and daemon autostart

The daemon writes a metadata file and a separate token file under the workbench application's own data directory.

Do **not** put daemon discovery/control files under Pi's private `~/.pi` tree by default. This workbench is its own SDK-based application, so it should own its own state root and only reference Pi-managed paths when opening/importing existing Pi session files.

Until the product/app id is finalized, use a placeholder `WORKBENCH_HOME` in the RFC. A concrete prototype can default to `~/.agent-workbench` or an OS-appropriate app data directory such as `~/Library/Application Support/<app-id>` on macOS.

Suggested metadata path:

```text
$WORKBENCH_HOME/daemon/session-daemon.json
```

Suggested token path:

```text
$WORKBENCH_HOME/daemon/session-daemon.token
```

Metadata example:

```json
{
  "schemaVersion": "pi.sessionDaemon.metadata.v1",
  "protocolVersion": "2026-05-21.v0",
  "daemonId": "daemon_01J...",
  "pid": 12345,
  "host": "127.0.0.1",
  "httpBaseUrl": "http://127.0.0.1:48231",
  "wsUrl": "ws://127.0.0.1:48231/v0/ws",
  "tokenFile": "/Users/me/.agent-workbench/daemon/session-daemon.token",
  "storeDir": "/Users/me/.agent-workbench/daemon",
  "startedAt": "2026-05-21T12:00:00.000Z",
  "heartbeatAt": "2026-05-21T12:00:03.000Z"
}
```

Client bootstrap:

1. Read metadata and token.
2. Call `GET /v0/health` with the token.
3. If missing, stale, or unreachable, acquire a local start lock and spawn the daemon.
4. Wait for metadata heartbeat and health success.
5. Open WebSocket and send `client.hello`.
6. Load bootstrap snapshot and attach to desired runtime(s).

Metadata and token files should be mode `0600` where possible. The token must not be logged.

## Auth baseline

v0 auth is local and pragmatic:

- daemon binds to `127.0.0.1` by default;
- HTTP uses `Authorization: Bearer <token>`;
- WebSocket upgrade also requires the bearer token;
- reject missing/wrong token before reading large request bodies;
- validate browser `Origin` if browser clients are ever enabled;
- apply request body limits;
- keep auth transport separate from extension trust: local token auth does not sandbox extension code or trusted workflow definitions.

Unix domain socket transport may be added later for stronger local security, but HTTP + WebSocket is the v0 default.

## Common IDs

| ID | Owner | Purpose |
|---|---|---|
| `daemonId` | daemon | Current daemon process/install identity. |
| `clientId` | client | Stable frontend/client identity. |
| `connectionId` | daemon | Ephemeral WebSocket connection id. |
| `workspaceId` | daemon | Durable workbench scope. |
| `projectId` | daemon/user | Explicit project identity. |
| `runtimeId` | daemon | Live runtime control identity. |
| `runtimeGeneration` | daemon | Current session binding generation inside runtime. |
| `sessionId` | Pi | Pi JSONL session id. |
| `sessionFileId` | daemon | Registry id for a transcript file. |
| `leaseId` | daemon | Controller lease fencing token. |
| `leaseGeneration` | daemon | Monotonic per-runtime control generation. |
| `eventId` | daemon | Stable event id for idempotency. |
| `seq` | daemon | Monotonic sequence within a domain/runtime stream. |

## HTTP envelope

HTTP may use a compact result envelope:

```ts
type HttpResult<T> =
  | { ok: true; result: T; meta?: ResponseMeta }
  | { ok: false; error: ProtocolError; meta?: ResponseMeta };

type ResponseMeta = {
  requestId?: string;
  protocolVersion: "2026-05-21.v0";
  daemonId: string;
  serverTime: string;
};
```

For consistency with WebSocket, every error should use the shared error model.

## WebSocket envelope

All WebSocket messages use a versioned envelope.

```ts
type WsEnvelope = {
  v: "2026-05-21.v0";
  id?: string;              // request/response id
  eventId?: string;         // event id for idempotency
  causalityId?: string;     // parent command/request id
  type: "request" | "response" | "event" | "error";
  ts: string;

  clientId?: string;
  connectionId?: string;
  workspaceId?: string;
  projectId?: string;
  runtimeId?: string;
  runtimeGeneration?: number;

  method?: string;          // request/response method
  topic?: string;           // event topic
  payload?: unknown;
  error?: ProtocolError;
};
```

Rules:

1. Requests with `id` receive exactly one `response` or `error` with the same `id`.
2. Events have `eventId` and a monotonic `seq` inside payload.
3. Unknown fields must be ignored by clients.
4. Clients should de-duplicate events by `eventId`.
5. Mutating runtime requests must include `runtimeGeneration` and, where required, lease fields in the payload.

## Error model

```ts
type ProtocolError = {
  code: string;
  message: string;
  retryable?: boolean;
  details?: unknown;
};
```

Core error codes:

| Code | Meaning | Retry? |
|---|---|---:|
| `unauthorized` | Missing/invalid token. | No |
| `protocol_version_unsupported` | Client/daemon version mismatch. | No/Maybe |
| `not_found` | Runtime/session-file/workspace not found. | No |
| `invalid_request` | Shape or validation failure. | No |
| `runtime_not_attachable` | Runtime closed/lost/creating/error. | Maybe |
| `runtime_generation_mismatch` | Client targeted stale session binding. | Yes after snapshot |
| `lease_required` | Mutating operation lacks controller lease. | Yes after acquire |
| `lease_conflict` | Another controller owns runtime. | Maybe |
| `stale_lease` | Lease id/generation expired or superseded. | Yes after reacquire |
| `input_mode_rejected` | Mode invalid for runtime state. | Maybe |
| `snapshot_required` | Replay cursor too old or unavailable. | Yes after snapshot |
| `unsupported` | Feature intentionally unsupported in this profile/version. | No |
| `policy_denied` | Capability/security policy denied action. | No/Maybe |
| `internal_error` | Daemon bug/unexpected failure. | Maybe |

## HTTP API inventory

### Health and daemon info

```text
GET /v0/health
GET /v0/daemon/info
GET /v0/bootstrap
```

`GET /v0/bootstrap` returns daemon identity, protocol version, client capability hints, workspaces, runtime summaries, and any global attention counts needed for initial UI.

### Workspaces and projects

```text
GET  /v0/workspaces
POST /v0/workspaces/open
GET  /v0/workspaces/:workspaceId
GET  /v0/projects
GET  /v0/projects/:projectId
GET  /v0/projects/:projectId/aliases
POST /v0/projects/:projectId/aliases
```

v0 should keep workspace/project APIs explicit. Do not require a graph query API for core runtime control.

### Runtimes

```text
GET    /v0/runtimes
POST   /v0/runtimes
GET    /v0/runtimes/:runtimeId
DELETE /v0/runtimes/:runtimeId
GET    /v0/runtimes/:runtimeId/snapshot
GET    /v0/runtimes/:runtimeId/messages
POST   /v0/runtimes/:runtimeId/input
POST   /v0/runtimes/:runtimeId/abort
POST   /v0/runtimes/:runtimeId/session/new
POST   /v0/runtimes/:runtimeId/session/switch
POST   /v0/runtimes/:runtimeId/session/fork
POST   /v0/runtimes/:runtimeId/session/import-jsonl
```

Notes:

- `GET /snapshot` returns runtime summary, transcript projection, lease state, attention summary, and last event cursors.
- `GET /messages` is a convenience projection endpoint; it should not imply the daemon has a duplicate canonical transcript database.
- session replacement endpoints preserve `runtimeId` and increment `runtimeGeneration` on success.

Create runtime request:

```json
{
  "workspaceId": "ws_pi_extensions",
  "projectId": "proj_pi_extensions",
  "cwd": "/Users/oneopane/Documents/code/pi-extensions",
  "displayName": "main",
  "bundleId": "workbench-v0-default",
  "profileId": "repo-edit",
  "initialSession": { "kind": "new" }
}
```

Open existing session request:

```json
{
  "workspaceId": "ws_pi_extensions",
  "cwd": "/Users/oneopane/Documents/code/pi-extensions",
  "initialSession": {
    "kind": "open-session-file",
    "sessionFile": "/Users/me/.agent-workbench/sessions/example.jsonl"
  }
}
```

Runtime summary response shape:

```ts
type RuntimeSummary = {
  runtimeId: string;
  runtimeGeneration: number;
  state: "creating" | "idle" | "streaming" | "replacing-session" | "reloading" | "closing" | "closed" | "lost" | "error";
  displayName?: string;
  workspaceId: string;
  projectId?: string;
  cwd: string;
  sessionId?: string;
  sessionFileId?: string;
  sessionFile?: string;
  bundleId?: string;
  profileId?: string;
  controller?: ControllerLeaseSummary;
  observerCount: number;
  lastSeq: number;
  updatedAt: string;
};
```

### Controller leases

```text
POST   /v0/runtimes/:runtimeId/leases/controller
POST   /v0/runtimes/:runtimeId/leases/controller/:leaseId/renew
DELETE /v0/runtimes/:runtimeId/leases/controller/:leaseId
POST   /v0/runtimes/:runtimeId/leases/controller/takeover-request
```

Acquire request:

```json
{
  "clientId": "client_opentui_abc",
  "ttlMs": 15000,
  "mode": "normal"
}
```

Acquire success:

```json
{
  "leaseId": "lease_01J...",
  "leaseGeneration": 7,
  "runtimeId": "rt_01J...",
  "runtimeGeneration": 3,
  "expiresAt": "2026-05-21T12:00:18.010Z"
}
```

### Runtime input

```text
POST /v0/runtimes/:runtimeId/input
POST /v0/runtimes/:runtimeId/abort
```

Input request:

```json
{
  "expectedRuntimeGeneration": 3,
  "leaseId": "lease_01J...",
  "leaseGeneration": 7,
  "clientMutationId": "mut_01J...",
  "mode": "follow-up",
  "text": "Then run the narrow tests.",
  "images": []
}
```

Mode semantics:

| Mode | Daemon behavior |
|---|---|
| `prompt` | Allowed when idle; calls `session.prompt`. Reject when streaming unless policy explicitly converts. |
| `steer` | Allowed when streaming; calls `session.steer`. Usually reject when idle. |
| `follow-up` | Queues after current work; calls `session.followUp`. |
| `abort-takeover` | Dangerous/policy-gated; clear queue, abort, wait for idle, optionally submit replacement prompt. |

### Session files

```text
GET /v0/session-files
GET /v0/session-files/:sessionFileId
GET /v0/session-files/:sessionFileId/index
GET /v0/session-files/:sessionFileId/entries/:entryId
```

This is the transcript registry/index surface. It should expose daemon indices over Pi JSONL, not replace JSONL as v0 canonical transcript content.

### Attention and structured UI

v0.5 endpoints:

```text
GET  /v0/attention
GET  /v0/attention/:attentionId
POST /v0/attention/:attentionId/respond
POST /v0/runtimes/:runtimeId/ui/respond
```

Structured UI request kinds should start small:

- `notify`
- `status`
- `confirm`
- `select`

Later:

- `input`
- `editor`
- declarative component specs, only after an intentional OpenTUI component design pass.

### Agent orchestration and context/artifact preparation

These are v1-ish daemon domains and should use neutral names.

Possible future surfaces:

```text
GET  /v0/orchestration/runs
POST /v0/orchestration/runs
GET  /v0/orchestration/runs/:runId
GET  /v0/orchestration/jobs
GET  /v0/orchestration/jobs/:jobId
POST /v0/orchestration/jobs/:jobId/interrupt
POST /v0/orchestration/jobs/:jobId/resume

GET  /v0/artifacts
GET  /v0/artifacts/:artifactId
POST /v0/preparations
GET  /v0/preparations/:preparationId
POST /v0/preparations/:preparationId/generate
POST /v0/artifacts/:artifactId/insert
POST /v0/artifacts/:artifactId/export
```

The exact paths can change before v1. The important decision is that these APIs should be daemon-native and neutral, not named after current package boundaries.

## WebSocket methods

### `client.hello`

Client announces identity and capabilities.

```json
{
  "v": "2026-05-21.v0",
  "id": "req_1",
  "type": "request",
  "ts": "2026-05-21T12:00:00.000Z",
  "method": "client.hello",
  "payload": {
    "clientId": "client_opentui_abc",
    "clientKind": "opentui-solid",
    "displayName": "MacBook Workbench",
    "capabilities": [
      "observe",
      "control",
      "attention.confirm",
      "attention.select"
    ]
  }
}
```

Response includes `connectionId`, daemon info, protocol version, and server time.

### `runtime.attach`

Attach a WebSocket connection to runtime events.

```json
{
  "v": "2026-05-21.v0",
  "id": "req_2",
  "type": "request",
  "ts": "2026-05-21T12:00:01.000Z",
  "method": "runtime.attach",
  "runtimeId": "rt_main",
  "payload": {
    "role": "observer",
    "sinceSeq": 120,
    "snapshotIfNeeded": true
  }
}
```

If replay is available, daemon responds with current summary and starts events from `sinceSeq + 1`. If replay is unavailable, daemon returns `snapshot_required` or sends a fresh snapshot when requested.

### `runtime.detach`

Detach the connection from runtime events. This does not release controller lease unless explicitly requested.

### `lease.acquireController`, `lease.renew`, `lease.release`

WebSocket equivalents of HTTP lease endpoints. Lease renewal can also be implicit via heartbeat, but explicit `lease.renew` is easier to test.

### `runtime.input`

WebSocket equivalent of `POST /v0/runtimes/:runtimeId/input`.

```json
{
  "v": "2026-05-21.v0",
  "id": "req_4",
  "type": "request",
  "ts": "2026-05-21T12:00:05.000Z",
  "method": "runtime.input",
  "runtimeId": "rt_main",
  "runtimeGeneration": 3,
  "payload": {
    "leaseId": "lease_01J...",
    "leaseGeneration": 7,
    "clientMutationId": "mut_01J...",
    "mode": "prompt",
    "text": "Summarize this repo",
    "images": []
  }
}
```

### `ui.respond`

Answer a structured UI/attention request.

```json
{
  "v": "2026-05-21.v0",
  "id": "req_5",
  "type": "request",
  "ts": "2026-05-21T12:00:07.000Z",
  "method": "ui.respond",
  "runtimeId": "rt_main",
  "runtimeGeneration": 3,
  "payload": {
    "uiRequestId": "ui_req_9",
    "leaseId": "lease_01J...",
    "leaseGeneration": 7,
    "response": { "confirmed": false }
  }
}
```

## WebSocket event topics

Use stable topics, not arbitrary raw Pi event names.

Core topics:

```text
daemon.info
daemon.error
workspace.changed
project.changed
runtime.created
runtime.state_changed
runtime.attached
runtime.detached
runtime.lease_changed
runtime.input_accepted
runtime.input_rejected
runtime.session_replacing
runtime.session_replaced
runtime.message_event
runtime.closed
runtime.lost
runtime.error
attention.opened
attention.changed
attention.resolved
ui.request
ui.resolved
```

Future service topics:

```text
orchestration.run_changed
orchestration.job_changed
artifact.changed
preparation.changed
```

Event example:

```json
{
  "v": "2026-05-21.v0",
  "eventId": "evt_0130",
  "type": "event",
  "ts": "2026-05-21T12:00:02.000Z",
  "topic": "runtime.message_event",
  "runtimeId": "rt_main",
  "runtimeGeneration": 3,
  "payload": {
    "seq": 130,
    "sessionId": "sess_abc",
    "sessionFileId": "sf_abc",
    "kind": "assistant_text_delta",
    "entryId": "entry_123",
    "delta": "Hello"
  }
}
```

The daemon may include raw Pi event details in a debug field, but frontend product UI should be built from normalized event/projection fields.

## Snapshot and replay model

Every streamable domain should have a cursor. For v0, runtime-level sequence is enough for core UI.

Rules:

1. Runtime events include monotonic `seq` scoped to `runtimeId`.
2. Client stores last applied `seq` per attached runtime.
3. On reconnect, client attaches with `sinceSeq`.
4. If replay buffer contains all needed events, daemon replays deltas.
5. If not, daemon returns `snapshot_required` or a fresh snapshot.
6. Reducers must be idempotent by `eventId`.
7. Snapshot includes `runtimeGeneration` so stale input can be rejected.

Snapshot shape:

```ts
type RuntimeSnapshot = {
  runtime: RuntimeSummary;
  transcript: TranscriptProjection;
  lease?: ControllerLeaseSummary;
  attention: AttentionSummary[];
  cursors: { runtimeSeq: number };
};
```

Transcript projection is not a replacement for Pi JSONL. It is a daemon/frontend read model over the current session state.

## Lease/control model

Lease rules:

1. Observer attach is non-exclusive.
2. Controller lease is exclusive per runtime.
3. Lease has TTL and generation.
4. Mutating commands include `leaseId` and `leaseGeneration`.
5. Takeover is explicit and audited.
6. `abort-takeover` is a dangerous operation and may require additional confirmation/policy.
7. Runtime session replacement does not automatically release a controller lease, but stale `runtimeGeneration` still fences old commands.
8. Daemon crash invalidates all leases.

Conflict response example:

```json
{
  "ok": false,
  "error": {
    "code": "lease_conflict",
    "message": "Runtime is controlled by another client.",
    "retryable": true,
    "details": {
      "currentControllerId": "client_opentui_other",
      "expiresAt": "2026-05-21T12:00:18.010Z",
      "canRequestTakeover": true
    }
  }
}
```

## Structured UI and attention routing

This belongs mainly to v0.5, but the protocol should reserve the concepts now.

Request model:

```ts
type UiRequest = {
  schemaVersion: string;
  uiRequestId: string;
  attentionId?: string;
  runtimeId?: string;
  runtimeGeneration?: number;
  kind: "notify" | "status" | "confirm" | "select" | "input" | "editor" | "approval" | "unsupported";
  title: string;
  body?: string;
  severity?: "info" | "warning" | "danger";
  priority?: "low" | "normal" | "high" | "urgent";
  options?: Array<{ id: string; label: string; description?: string; danger?: boolean }>;
  defaultResponse?: unknown;
  routing?: {
    target?: "controller" | "any-attached-client" | "attention-queue" | "broadcast";
    observerVisibility?: "hidden" | "summary" | "read-only";
    unattendedBehavior?: "queue" | "cancel" | "deny" | "use-default";
  };
  policy?: {
    requiresController?: boolean;
    requiresLease?: boolean;
    sensitivity?: "normal" | "filesystem" | "network" | "execution" | "security";
    defaultAction?: "allow" | "deny" | "cancel" | "timeout";
    timeoutMs?: number;
    audit?: boolean;
  };
  capabilityRequirements?: string[];
  accessibility?: { label: string; description?: string };
  deadlineAt?: string;
  origin?: { extensionId?: string; service?: string; toolName?: string };
  status: "open" | "answered" | "expired" | "cancelled" | "unsupported";
};
```

Routing rules:

- non-blocking notifications broadcast to attached clients and optionally persist latest status;
- controller-required dialogs route to current capable controller;
- unattended dialogs create attention items or resolve to safe defaults;
- security-sensitive prompts default deny/cancel when no capable controller is attached;
- v0.5 supports `notify`, `status`, `confirm`, and `select`; `input`/`editor` are v1/later unless a spike changes the decision;
- arbitrary custom UI returns `unsupported` or a diagnostic attention item until a deliberate OpenTUI component-extension model exists.

## Versioning and compatibility

- Protocol version is explicit in metadata and WS envelopes.
- Additive fields are allowed; clients ignore unknown fields.
- Breaking changes require version bump.
- v0 clients should fail loudly on unsupported major/minor protocol mismatch.
- Feature support should be capability-based, especially for structured UI request kinds and future service domains.

## Minimal v0 protocol cut

Implement first:

HTTP:

```text
GET  /v0/health
GET  /v0/bootstrap
GET  /v0/runtimes
POST /v0/runtimes
GET  /v0/runtimes/:runtimeId/snapshot
GET  /v0/runtimes/:runtimeId/messages
POST /v0/runtimes/:runtimeId/leases/controller
POST /v0/runtimes/:runtimeId/leases/controller/:leaseId/renew
DELETE /v0/runtimes/:runtimeId/leases/controller/:leaseId
POST /v0/runtimes/:runtimeId/input
GET  /v0/session-files/:sessionFileId
```

WebSocket:

```text
client.hello
runtime.attach
runtime.detach
lease.acquireController
lease.renew
lease.release
runtime.input
```

Events:

```text
runtime.created
runtime.state_changed
runtime.lease_changed
runtime.input_accepted
runtime.input_rejected
runtime.message_event
runtime.session_replaced
runtime.closed
runtime.lost
runtime.error
```

v0.5 adds `attention.*`, `ui.request`, and `ui.respond`. v1 adds neutral agent orchestration and context/artifact preparation domains.

## Protocol risks

| Risk | Mitigation |
|---|---|
| Runtime/session identity confusion | Use `/v0/runtimes`, require `runtimeGeneration`, reserve session-file APIs for transcripts. |
| Stale controller commands | Require `leaseId`, `leaseGeneration`, and `expectedRuntimeGeneration`. |
| Replay gaps | Return `snapshot_required`; snapshots are first-class. |
| Raw Pi event leakage shapes frontend | Publish normalized events/projections; raw events debug-only. |
| UI compatibility scope creep | Support structured requests only; custom UI requires future design pass. |
| Security overconfidence | Token auth protects API only; curated bundles and trust policy remain separate. |
| Service-domain naming drift | Use neutral orchestration/context-artifact names, not current package names. |
