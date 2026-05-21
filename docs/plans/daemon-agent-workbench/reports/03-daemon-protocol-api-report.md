# Daemon protocol / API research report

## Executive summary

A local loopback HTTP + WebSocket daemon API is viable for the v0 prototype, but only if it is deliberately **not** treated as Pi RPC v2. The proposed daemon is a new product boundary: it owns live `AgentSessionRuntime` instances, workspace metadata, controller leases, session UI routing, and PAM service orchestration. Existing Pi RPC is useful inspiration for message shapes, but it is session-process oriented and too narrow for a multi-runtime workbench.

Recommended v0 shape:

- HTTP for discovery, lifecycle commands, snapshots, and one-shot mutations.
- WebSocket for live session/PAM events, lease heartbeats, input acknowledgements, and extension UI requests.
- Token auth from a private metadata/token file, loopback-only by default.
- Stable transport-agnostic JSON envelopes shared by HTTP and WS.
- One controller lease per runtime/session, many observers.
- Daemon-side `ExtensionUIContext` that brokers a curated subset of UI requests to an attached frontend or an attention queue.
- Separate domain APIs for now: daemon/session/workspace/PAM/UI. Avoid a premature universal graph API, but make IDs and event envelopes graph-ready.

The largest invalid assumption is that extension UI can be transparently remoted. Simple dialogs/status/notifications can be brokered; arbitrary `ctx.ui.custom()` and Pi TUI component factories cannot be serialized safely or generally. Since arbitrary third-party extension compatibility is a non-goal, v0 should require curated bundles/profiles and make unsupported UI explicit.

## Existing PAM daemon findings

Current PAM daemon code is a useful seed for process metadata and background execution, but it is not the target daemon:

- `daemonProtocol.ts` exposes only `submit`, `status`, `await`, `interrupt`, and `resume` for PAM executor background work.
- `daemonServer.ts` is HTTP-only, no WebSocket, no event subscription stream, no token auth, no frontend attach semantics.
- `daemonProcess.ts` writes store-scoped process metadata and a single-owner lease, but for a PAM store daemon, not a global Pi-session daemon.
- `activeSessionRegistry.ts` tracks live background invocation/session-path claims, but it is a writer-safety primitive, not a user-controller lease model.
- Recovery reconciles PAM background invocations, not daemon-owned Pi runtimes.

Recommendation: reuse concepts, not protocol. Keep the current PAM daemon endpoint as legacy/service-internal until it can be folded behind the new daemon’s PAM domain API.

## 1. Proposed API surfaces

### Process / discovery lifecycle

Metadata file, mode `0600`:

```text
~/.pi/agent/daemon/session-daemon.json
```

Example:

```json
{
  "schemaVersion": "pi.sessionDaemon.metadata.v1",
  "protocolVersion": "2026-05-21.v0",
  "daemonId": "daemon_01J...",
  "pid": 12345,
  "host": "127.0.0.1",
  "httpBaseUrl": "http://127.0.0.1:48231",
  "wsUrl": "ws://127.0.0.1:48231/v0/ws",
  "tokenFile": "/Users/me/.pi/agent/daemon/session-daemon.token",
  "storeDir": "/Users/me/.pi/agent/daemon",
  "startedAt": "2026-05-21T12:00:00.000Z",
  "heartbeatAt": "2026-05-21T12:00:03.000Z"
}
```

Client bootstrap:

1. Read metadata and token.
2. Call `GET /v0/health`.
3. If missing/stale/unreachable, acquire a local start lock and spawn daemon.
4. Wait for metadata heartbeat and health success.
5. Open WebSocket and send `client.hello`.

### HTTP domains

Use resource-oriented endpoints for snapshots and mutations:

```text
GET  /v0/health
GET  /v0/daemon/info
GET  /v0/workspaces
POST /v0/workspaces/open
GET  /v0/projects
GET  /v0/runtimes
POST /v0/runtimes
GET  /v0/runtimes/:runtimeId
DELETE /v0/runtimes/:runtimeId
GET  /v0/runtimes/:runtimeId/messages
POST /v0/runtimes/:runtimeId/input
POST /v0/runtimes/:runtimeId/abort
POST /v0/runtimes/:runtimeId/leases/controller
DELETE /v0/runtimes/:runtimeId/leases/controller/:leaseId
GET  /v0/attention
POST /v0/attention/:attentionId/resolve
GET  /v0/pam/runs
POST /v0/pam/runs
GET  /v0/pam/runs/:runId
GET  /v0/pam/jobs
POST /v0/pam/jobs/:jobId/interrupt
POST /v0/pam/jobs/:jobId/resume
```

### WebSocket channels

One WS connection can subscribe to many domains:

- `daemon.events`
- `runtime.{runtimeId}.events`
- `runtime.{runtimeId}.ui`
- `runtime.{runtimeId}.lease`
- `pam.events`
- `attention.events`

WS should be the primary path for attached frontends because it carries both streamed session events and extension UI request/response.

## 2. JSON envelope model

All protocol messages share a transport-neutral envelope.

```ts
type Envelope = {
  v: "2026-05-21.v0";
  id?: string;              // request id or event id
  causalityId?: string;     // parent request/event id
  type: "request" | "response" | "event" | "error";
  ts: string;
  clientId?: string;
  runtimeId?: string;
  workspaceId?: string;
  method?: string;
  topic?: string;
  payload?: unknown;
  error?: { code: string; message: string; retryable?: boolean; details?: unknown };
};
```

Rules:

- Requests with `id` receive exactly one response.
- Events are replayable best-effort with a monotonic `seq` inside payload for each runtime/domain.
- HTTP response bodies can use the same envelope or a compact `{ ok, result, error }`; v0 should prefer the same envelope for consistency.
- Unknown fields must be ignored by clients.

## 3. WebSocket message examples

### Client hello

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
    "capabilities": ["observe", "control", "extension-ui.dialog", "extension-ui.notify"]
  }
}
```

Response:

```json
{
  "v": "2026-05-21.v0",
  "id": "req_1",
  "type": "response",
  "ts": "2026-05-21T12:00:00.010Z",
  "payload": {
    "daemonId": "daemon_01J...",
    "serverTime": "2026-05-21T12:00:00.010Z",
    "clientId": "client_opentui_abc"
  }
}
```

### Subscribe and attach as observer

```json
{
  "v": "2026-05-21.v0",
  "id": "req_2",
  "type": "request",
  "ts": "2026-05-21T12:00:01.000Z",
  "method": "runtime.attach",
  "runtimeId": "rt_main",
  "payload": { "role": "observer", "sinceSeq": 120 }
}
```

Event:

```json
{
  "v": "2026-05-21.v0",
  "id": "evt_130",
  "type": "event",
  "ts": "2026-05-21T12:00:02.000Z",
  "topic": "runtime.rt_main.session.event",
  "runtimeId": "rt_main",
  "payload": {
    "seq": 130,
    "piEvent": { "type": "message_update", "assistantMessageEvent": { "type": "text_delta", "delta": "Hello" } }
  }
}
```

### Acquire controller lease

```json
{
  "v": "2026-05-21.v0",
  "id": "req_3",
  "type": "request",
  "ts": "2026-05-21T12:00:03.000Z",
  "method": "lease.acquireController",
  "runtimeId": "rt_main",
  "payload": { "ttlMs": 15000, "mode": "normal" }
}
```

Success:

```json
{
  "v": "2026-05-21.v0",
  "id": "req_3",
  "type": "response",
  "ts": "2026-05-21T12:00:03.010Z",
  "runtimeId": "rt_main",
  "payload": {
    "leaseId": "lease_123",
    "leaseGeneration": 7,
    "expiresAt": "2026-05-21T12:00:18.010Z"
  }
}
```

Conflict:

```json
{
  "v": "2026-05-21.v0",
  "id": "req_3",
  "type": "error",
  "ts": "2026-05-21T12:00:03.010Z",
  "runtimeId": "rt_main",
  "error": {
    "code": "lease_conflict",
    "message": "Runtime is controlled by client_opentui_other until 12:00:18Z",
    "retryable": true,
    "details": { "currentControllerId": "client_opentui_other", "canRequestTakeover": true }
  }
}
```

### Send input with explicit mode

```json
{
  "v": "2026-05-21.v0",
  "id": "req_4",
  "type": "request",
  "ts": "2026-05-21T12:00:05.000Z",
  "method": "runtime.input",
  "runtimeId": "rt_main",
  "payload": {
    "leaseId": "lease_123",
    "mode": "prompt",
    "text": "Summarize this repo",
    "images": []
  }
}
```

`mode` values:

- `prompt`: call `session.prompt(text)` when idle; if streaming, reject unless explicitly accepted by policy.
- `steer`: call `session.steer(text)`.
- `follow-up`: call `session.followUp(text)`.
- `abort-takeover`: acquire/take over control, abort active operation, then optionally enqueue/supply replacement text. This must be visibly dangerous and audited.

### Extension UI request / response

Daemon to frontend:

```json
{
  "v": "2026-05-21.v0",
  "id": "ui_req_9",
  "type": "event",
  "ts": "2026-05-21T12:00:06.000Z",
  "topic": "runtime.rt_main.ui.request",
  "runtimeId": "rt_main",
  "payload": {
    "uiRequestId": "ui_req_9",
    "origin": { "extensionId": "permission-gate", "event": "tool_call" },
    "method": "confirm",
    "title": "Allow dangerous command?",
    "message": "bash: rm -rf build",
    "timeoutMs": 10000,
    "policy": { "sensitivity": "security", "defaultAction": "deny" }
  }
}
```

Frontend to daemon:

```json
{
  "v": "2026-05-21.v0",
  "id": "req_5",
  "type": "request",
  "ts": "2026-05-21T12:00:07.000Z",
  "method": "ui.respond",
  "runtimeId": "rt_main",
  "payload": { "uiRequestId": "ui_req_9", "confirmed": false }
}
```

## 4. HTTP endpoint examples

Create/open runtime:

```http
POST /v0/runtimes
Authorization: Bearer <token>
Content-Type: application/json
```

```json
{
  "workspaceId": "ws_pi_extensions",
  "cwd": "/Users/oneopane/Documents/code/pi-extensions",
  "session": { "kind": "new" },
  "bundleProfileId": "default-workbench-v0",
  "displayName": "main"
}
```

Response:

```json
{
  "ok": true,
  "result": {
    "runtimeId": "rt_01J...",
    "sessionId": "sess_abc",
    "sessionFile": "/Users/me/.pi/agent/sessions/pi-extensions/2026-05-21.jsonl",
    "workspaceId": "ws_pi_extensions",
    "status": "idle"
  }
}
```

List runtimes:

```http
GET /v0/runtimes?workspaceId=ws_pi_extensions
```

```json
{
  "ok": true,
  "result": {
    "runtimes": [
      {
        "runtimeId": "rt_main",
        "sessionId": "sess_abc",
        "sessionFile": "/.../session.jsonl",
        "displayName": "main",
        "cwd": "/Users/oneopane/Documents/code/pi-extensions",
        "status": "streaming",
        "controller": { "clientId": "client_opentui_abc", "expiresAt": "..." },
        "observerCount": 2,
        "lastSeq": 130
      }
    ]
  }
}
```

Send input over HTTP, useful for non-interactive clients:

```http
POST /v0/runtimes/rt_main/input
```

```json
{ "leaseId": "lease_123", "mode": "follow-up", "text": "Then run tests." }
```

## 5. Lease/control model

### Entities

- `clientId`: stable per frontend install/session. Authenticates with token, then identifies itself in `client.hello`.
- `connectionId`: ephemeral WS connection.
- `runtimeId`: daemon-owned live runtime identity. Stable until runtime is closed or daemon crashes.
- `sessionId` / `sessionFile`: Pi session identity. May change on runtime replacement (`newSession`, `switchSession`, `fork`).
- `leaseId`: fencing token required for control operations.
- `leaseGeneration`: monotonic per runtime; prevents stale clients from controlling after takeover.

### Model

- Observers require no exclusive lease.
- Controller lease is exclusive per runtime.
- Lease has TTL; client must heartbeat over WS or HTTP.
- On WS disconnect, lease enters short grace period, then expires.
- Control operations must include `leaseId` and generation.
- Takeover should be explicit and audited. Normal takeover should notify current controller and wait grace period; `abort-takeover` is immediate only when policy allows.

This should be per-runtime, not per-session-file. A runtime may replace its Pi session while preserving frontend attachment and controller state.

## 6. UI request routing model

The daemon binds a daemon-backed `ExtensionUIContext` to each session/runtime. It should not expose arbitrary frontend objects to extensions.

### Request classes

1. **Global visible, no response**
   - `notify`, `setStatus`, simple working state, title changes.
   - Broadcast to attached clients and persisted as latest runtime UI state where useful.

2. **Attached-client dialogs**
   - `select`, `confirm`, `input`, `editor`.
   - Route to current controller if attached and capable.
   - If no controller exists, route to attention queue and resolve by policy default on timeout.

3. **Security-sensitive dialogs**
   - Tool permission gates, session replacement confirmations, filesystem-risk prompts.
   - Policy default must be safe, usually deny/cancel.
   - Never auto-allow because no frontend is attached.
   - Include origin, tool name, command/path summary, and timeout.

4. **Custom UI / component APIs**
   - `ctx.ui.custom()`, component widgets, custom footer/header/editor cannot be generally serialized.
   - v0 options:
     - return `undefined` with a visible diagnostic;
     - support a curated declarative component schema for known bundles;
     - require an attached interactive client with declared capability.
   - Recommendation: for v0, support dialogs/status/widgets-as-lines only; queue/fail custom UI explicitly.

5. **Editor APIs**
   - `setEditorText`/`getEditorText` become controller-scoped state, not daemon-global truth, unless a controller is attached.
   - If no controller is attached, `setEditorText` can create an attention item with suggested text.

### Attention queue

The daemon should persist unresolved UI needs separately from Pi JSONL:

```json
{
  "attentionId": "attn_123",
  "runtimeId": "rt_main",
  "kind": "extension-ui.confirm",
  "origin": { "extensionId": "permission-gate" },
  "summary": "Allow dangerous command?",
  "status": "open",
  "defaultAction": "deny",
  "createdAt": "..."
}
```

## 7. Auth/security model

Recommended v0 security:

- Bind only to `127.0.0.1` by default.
- Generate high-entropy bearer token on daemon start or first install.
- Store token in a separate file mode `0600`; metadata file points to it.
- Require `Authorization: Bearer <token>` for HTTP and WS upgrade.
- Reject requests with missing/wrong token before reading large bodies.
- For browser-like clients, validate `Origin` or disable browser access by default.
- Keep token out of logs and attention records.
- Limit request body size.
- Treat extensions and PAM definitions as trusted local code; API auth does not sandbox them.

Security-sensitive defaults:

- No attached capable UI => deny/cancel security prompts.
- Stale controller lease => reject control operation.
- Unknown bundle/profile => refuse runtime creation unless an unsafe flag is explicit.
- Third-party extension compatibility is not promised; curated profiles are the security boundary.

Alternative worth considering: Unix domain socket plus file permissions instead of TCP token. It is safer on Unix/macOS, but HTTP over loopback is easier for cross-platform and browser tooling. The envelope should be transport-agnostic so v1 can add UDS.

## 8. Crash/reconnect behavior

### Frontend restart

- Frontend reconnects using metadata/token.
- Calls `GET /v0/runtimes` for snapshot.
- Opens WS with `sinceSeq` per subscribed runtime.
- Reacquires controller lease if available.
- Rehydrates UI from runtime snapshot plus event deltas.

### Daemon crash

For v0, assume live runtimes are lost because they are in-process SDK objects.

On daemon restart:

- Read persisted daemon metadata/workspace/runtime records.
- Mark previous live runtimes `lost` / `needs-reopen`.
- Release controller leases.
- Reconcile PAM jobs as interrupted/unknown where appropriate.
- Allow reopening a runtime from its persisted `sessionFile`.
- Do not pretend in-flight model/tool calls survived.

This matches the handoff constraint: live runtimes lost, reopen from persisted session file.

### Event replay

- Keep an in-memory ring buffer per runtime for live reconnects.
- Persist coarse daemon events and attention/PAM state.
- Pi JSONL remains canonical transcript, but daemon metadata/links are separate.
- If a client asks for too-old `sinceSeq`, respond with `snapshot_required` and send current messages from session file/state.

## 9. PAM domain API

PAM should be a daemon-side service/plugin, not per-session durable state.

V0 surface can mirror compact PAM concepts:

```text
POST /v0/pam/runs              # pam_run-like start
GET  /v0/pam/runs/:runId
GET  /v0/pam/jobs
GET  /v0/pam/jobs/:jobId
POST /v0/pam/jobs/:jobId/await
POST /v0/pam/jobs/:jobId/interrupt
POST /v0/pam/jobs/:jobId/resume
GET  /v0/pam/registry
POST /v0/pam/registry/reload
GET  /v0/pam/attention
```

Session adapters should expose only thin LLM-visible tools (`pam_run`, `pam_jobs`, `pam_final_output`) that call the daemon. They should not own durable orchestration state or spawn their own isolated daemon.

The daemon should publish PAM events over WS:

```json
{
  "topic": "pam.run.event",
  "payload": {
    "seq": 44,
    "runId": "run_abc",
    "eventType": "invocation_started",
    "refs": [{ "type": "runtime", "id": "rt_child" }]
  }
}
```

## 10. Workspace/project API

Keep this separate from sessions in v0:

- Workspace: user-facing container, usually a repo or task area.
- Project: normalized filesystem/repo identity.
- Runtime: live Pi SDK runtime attached to a workspace/project.
- Session: Pi JSONL conversation identity.

Minimal fields:

```ts
type Workspace = {
  workspaceId: string;
  name: string;
  rootPath: string;
  projectId?: string;
  runtimeIds: string[];
  metadataPath: string;
};
```

Do not force a graph API now. Instead, make all IDs globally typed and relations event-friendly so a future graph substrate can index them.

## 11. Risks and alternatives

### Major risks

- **Remote UI mismatch:** arbitrary Pi TUI components cannot be serialized. Mitigation: curated bundles and declarative/simple UI only in v0.
- **Runtime/session identity confusion:** `runtimeId` must be daemon-live identity; `sessionId/sessionFile` can change underneath it.
- **Multi-runtime SDK footguns:** event subscriptions, extension rebinding, and resource reload are per-session. Daemon must centralize lifecycle.
- **Lease race bugs:** stale clients must be fenced by lease generation, not just `clientId`.
- **Security overconfidence:** loopback token auth protects local API calls, not malicious extensions or compromised user processes.
- **PAM store concurrency:** current store/daemon assumptions are store-scoped; global daemon needs a single service owner or stronger locking.
- **Overdesigned graph API:** a graph-shaped future is plausible, but v0 should ship explicit endpoints and typed relation events.

### Alternatives

1. **In-process OpenTUI frontend**
   - Simpler and better extension UI compatibility.
   - Rejected by current product direction because it cannot be a global multi-session workbench.

2. **Spawn Pi RPC per session**
   - Strong process isolation and existing protocol.
   - Poor rich UI compatibility and awkward multi-session orchestration.

3. **Unix socket JSON-RPC only**
   - Good local security and simple framing.
   - Less convenient for browser/devtools clients and HTTP snapshots.

4. **gRPC/Connect**
   - Strong typed API.
   - Adds tooling and may slow prototyping; JSON envelopes are easier for Pi extension ecosystem.

5. **GraphQL from day one**
   - Nice for graph-shaped workbench state.
   - Wrong for streaming control, leases, and extension UI requests; defer.

## 12. What must be proven in v0

1. Daemon auto-start/connect path works reliably with metadata/token files.
2. One daemon can own at least two live Pi runtimes concurrently.
3. Frontend can list runtimes, attach as observer, and receive live session events.
4. Frontend can acquire a controller lease and send `prompt`, `steer`, `follow-up`, and `abort-takeover` inputs.
5. Lease fencing prevents stale or second controllers from mutating a runtime.
6. Extension `confirm`/`select` can be brokered over WS and default-denies safely when no UI is attached.
7. Daemon metadata/workspace/session links persist outside Pi JSONL.
8. Frontend restart reconnects without losing daemon-owned live runtime state.
9. Daemon crash behavior is honest: live runtime lost, persisted session can be reopened, leases invalidated.
10. PAM compact job/run status can be surfaced through daemon API without session-side durable ownership.

## Recommended v0 protocol cut

Implement only:

- `GET /v0/health`, `GET /v0/runtimes`, `POST /v0/runtimes`, `GET /v0/runtimes/:id/messages`.
- WS `client.hello`, `runtime.attach`, `lease.acquireController`, `lease.heartbeat`, `runtime.input`, `ui.respond`.
- Events: runtime lifecycle, Pi session event passthrough, lease changed, attention changed, simple UI request.
- UI methods: `notify`, `setStatus`, `select`, `confirm`, `input`, `editor`, `setEditorText` as best-effort.
- PAM: list jobs/runs and one `pam.run` start/status path if needed for the workbench demo.

Everything else should be represented as explicit `unsupported` errors or attention diagnostics, not silent no-ops.
