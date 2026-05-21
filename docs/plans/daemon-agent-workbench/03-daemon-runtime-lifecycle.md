# Daemon runtime lifecycle

Draft status: substantive draft.

This document specifies how the daemon creates, owns, replaces, observes, controls, and disposes live Pi `AgentSessionRuntime` objects.

It builds on the naming and scope decisions in `01-normalization-and-scope.md`:

- `runtimeId` is the daemon-owned live control-plane identity.
- `runtimeGeneration` fences the current Pi session binding inside a runtime.
- Pi `sessionId` and `sessionFile` identify transcript/session-file state, not live control handles.
- Frontends attach to daemon runtime records; they never own SDK runtime objects directly.

## Lifecycle goals

The runtime lifecycle must make these operations safe and explicit:

1. Run multiple live Pi runtimes in one daemon process.
2. Attach and detach frontend clients without changing the Pi session lifecycle.
3. Switch/fork/import the current Pi session inside one runtime while preserving stable `runtimeId` control identity.
4. Maintain correct event subscriptions across session replacement.
5. Bind extension UI once per session binding through a daemon broker, never through a transient frontend.
6. Enforce controller leases and stale-generation rejection for mutating commands.
7. Persist enough daemon metadata that frontend restart is non-destructive and daemon crash is understandable.

## Runtime and session identity

A runtime is a live SDK host. A session is the current Pi transcript object inside that host.

```text
runtimeId: daemon live runtime identity
  runtimeGeneration: current binding generation
    sessionId: Pi JSONL session id for current session
    sessionFile/sessionFileId: transcript file identity
```

Identity rules:

1. `runtimeId` is allocated by the daemon and remains stable until the runtime is closed, lost, or intentionally replaced.
2. `runtimeGeneration` increments whenever `runtime.session` is replaced.
3. Pi `sessionId` may change on `newSession`, `switchSession`, `fork`, or `importFromJsonl`.
4. `sessionFile` may be absent for in-memory sessions or before persistence is established.
5. `sessionFileId` is a daemon registry id for a transcript file/path, not a Pi SDK id.
6. Clients must include the expected `runtimeGeneration` on mutating commands that target the current session binding.

## Runtime states

Use explicit runtime states in daemon projections.

| State | Meaning | Mutating input? | Attach? |
|---|---|---:|---:|
| `creating` | SDK services/runtime are being constructed. | No | Snapshot only if record exists. |
| `idle` | Runtime has a current session and is not streaming. | Controller may `prompt`. | Yes |
| `streaming` | Current session is producing/processing work. | Controller may `steer`, `follow-up`, or policy-gated `abort-takeover`. | Yes |
| `replacing-session` | Runtime is between old and new `AgentSession` bindings. | No; reject or retry after generation change. | Yes, but snapshot may be transitional. |
| `reloading` | Current session/resources/extensions are reloading without full runtime disposal. | Usually no. | Yes |
| `closing` | Daemon is disposing runtime. | No | Existing observers receive close. |
| `closed` | Runtime was intentionally disposed. | No | Historical metadata only. |
| `lost` | Runtime handle was lost, usually daemon crash/restart. | No; offer reopen from `sessionFile`. | Historical metadata only. |
| `error` | Runtime failed but daemon is still alive. | No until recovered or reopened. | Diagnostic snapshot. |

Pi `session.isStreaming` should feed `idle`/`streaming`, but daemon state is broader because it includes replacement, reload, close, and lost-runtime conditions.

## Runtime record model

Conceptual daemon record:

```ts
type RuntimeRecord = {
  runtimeId: string;
  daemonId: string;
  state: RuntimeState;
  runtimeGeneration: number;

  workspaceId: string;
  projectId?: string;
  cwd: string;
  agentDir?: string;

  runtime: AgentSessionRuntime; // live handle; memory only
  currentSession: AgentSession; // live handle; memory only
  sessionId?: string;
  sessionFile?: string;
  sessionFileId?: string;

  bundleId?: string;
  bundleVersion?: string;
  profileId?: string;
  profileVersion?: string;

  controllerLease?: ControllerLease;
  observers: Map<connectionId, ObserverAttachment>;

  extensionUiBroker: DaemonExtensionUiBroker;
  subscription?: Unsubscribe;

  eventSeq: number;
  replayBuffer: RuntimeEvent[];
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  lostAt?: string;
  error?: RuntimeError;
};
```

Persistence split:

- Live SDK handles (`runtime`, `currentSession`, subscription functions, in-flight broker promises) are memory-only.
- Identity, state summaries, workspace/project links, current session file references, leases, event cursors, and close/lost/error markers are daemon-store records.
- Transcript content remains in Pi JSONL for v0, with daemon registry/indexes around it.

## Creation flows

### Create a new runtime with a new session

```text
client/service -> daemon: createRuntime({ workspaceId, cwd, bundleId, profileId, initialSession: "new" })
daemon:
  allocate runtimeId
  create cwd-bound Pi session services
  create AgentSessionRuntime
  install lifecycle hooks immediately
  bind daemon extension UI broker to current session
  subscribe to current session events
  register sessionId/sessionFile if present
  persist RuntimeRecord summary
  emit runtime.created and runtime.session_bound
```

Creation must be atomic from the API perspective: either the daemon returns a usable runtime snapshot or a failed runtime record with diagnostics. Partially constructed SDK handles should be disposed.

### Open existing session file as a runtime

```text
client/service -> daemon: createRuntime({ workspaceId, cwd, initialSession: { sessionFile } })
daemon:
  verify workspace/project policy for file and cwd
  create AgentSessionRuntime around opened session
  register/import sessionFile in daemon session-file registry
  bind broker, subscribe, emit runtime.created
```

Opening an existing session should preserve the source transcript file unless the storage policy explicitly copies/imports it into daemon-managed organization. See `review-log.md` for transcript organization decisions still under review.

### Import JSONL as a runtime/session

Import is distinct from opening:

- **Open**: use an existing session file as the backing transcript.
- **Import**: create a new daemon/Pi session from an input JSONL, possibly with cwd override and new file organization.

The daemon should record provenance either way.

## Attach and detach lifecycle

Frontend attach must not affect Pi extension binding or session lifecycle.

Attach as observer:

```text
client -> daemon: runtime.attach(runtimeId, observer)
daemon:
  validate runtime exists and is attachable
  create ObserverAttachment(connectionId, cursor)
  return snapshot(runtimeId, runtimeGeneration, sessionId, messages/projection, lease, state)
  stream events after snapshot cursor
```

Attach as controller:

```text
client -> daemon: acquireController(runtimeId)
daemon:
  validate attachable state
  enforce one controller lease
  issue leaseId + leaseGeneration + expiresAt
  emit lease.acquired
```

Detach:

- removing an observer does not affect the runtime;
- releasing a controller lease does not affect the runtime;
- frontend disconnect should expire leases according to TTL/heartbeat policy, not immediately dispose sessions;
- no attach/detach path calls `session.bindExtensions()`.

## Input lifecycle

All mutating input goes through daemon validation.

Required input envelope fields:

```ts
type RuntimeInputRequest = {
  runtimeId: string;
  expectedRuntimeGeneration: number;
  leaseId: string;
  leaseGeneration: number;
  mode: "prompt" | "steer" | "follow-up" | "abort-takeover";
  text?: string;
  images?: string[];
  clientMutationId: string;
};
```

Validation order:

1. Runtime exists and state allows input.
2. `expectedRuntimeGeneration` matches the current generation.
3. Controller lease exists, is not expired, and generation matches.
4. Input mode is valid for current streaming/idle state.
5. Capability/profile policy allows requested mode.
6. Request is not a duplicate `clientMutationId`.

Mode behavior:

| Mode | Idle behavior | Streaming behavior |
|---|---|---|
| `prompt` | Call `session.prompt(text, ...)`. | Reject; require explicit `steer` or `follow-up`. |
| `steer` | Usually reject or convert to `prompt` only by explicit UI choice. | Call `session.steer(text, images)`. |
| `follow-up` | Usually queue via `session.followUp` or treat as prompt by explicit UI choice. | Call `session.followUp(text, images)`. |
| `abort-takeover` | Usually unnecessary; may prompt after policy confirmation. | Policy-gated: `session.clearQueue()`, `session.abort()`, then optional `session.prompt(...)` when idle. |

The daemon should emit explicit acceptance/rejection events so all observers see what happened.

## Session replacement lifecycle

`AgentSessionRuntime` can replace its current `AgentSession`. Replacement is not runtime disposal. It changes the current Pi session binding inside the same `runtimeId`.

Replacement operations include:

- `runtime.newSession()`
- `runtime.switchSession(sessionPath, options?)`
- `runtime.fork(entryId, options?)`
- `runtime.importFromJsonl(inputPath, cwdOverride?)`

Replacement rules:

1. Mark the runtime `replacing-session` before initiating replacement.
2. Reject mutating input while replacement is in progress.
3. Close or cancel pending extension UI requests tied to the old generation.
4. Unsubscribe from old `AgentSession` events.
5. Let Pi invalidate/dispose the old session through SDK hooks.
6. Increment `runtimeGeneration` exactly once per successful new session binding.
7. Bind a daemon extension UI broker to the new session.
8. Subscribe to new session events.
9. Register/update `sessionId`, `sessionFile`, and `sessionFileId`.
10. Emit `runtime.session_replaced` with old/new generation and old/new session metadata.
11. Return runtime state to `idle` or `streaming` based on the new session state.

Conceptual sequence:

```text
client/service -> daemon: replaceSession(runtimeId, operation)
daemon -> runtime record: state = replacing-session
Pi runtime -> beforeSessionInvalidate(oldSession)
daemon:
  close old generation UI requests
  unsubscribe old session events
  mark old generation sealed
Pi runtime -> installs new session
Pi runtime -> rebindSession(newSession)
daemon:
  generation += 1
  bind broker to new session
  subscribe new session events
  update session registry links
  emit runtime.session_replaced
```

Important invariant: **frontend attach/control never triggers replacement or extension rebinding.** Only explicit runtime/session operations do.

## Subscription lifecycle

`AgentSession.subscribe()` is session-scoped, not runtime-scoped. The daemon must manage subscription ownership carefully.

Rules:

- Keep exactly one daemon subscription per current session per runtime.
- Store the unsubscribe function in memory.
- On replacement, unsubscribe before binding the new subscription.
- Tag every normalized event with `runtimeId`, `runtimeGeneration`, `sessionId`, and daemon sequence.
- Drop or quarantine events that arrive from a sealed old generation.
- Keep a bounded replay buffer per runtime for frontend reconnect.

The event projector should produce stable daemon events even if raw Pi event shapes evolve.

## Extension UI broker lifecycle

The daemon binds a stable broker object into each session binding. Frontends never become the Pi `uiContext`.

Lifecycle:

1. Create one `DaemonExtensionUiBroker` per runtime record.
2. On each session binding, attach the broker to the current `AgentSession` via `session.bindExtensions(...)`.
3. The broker routes requests dynamically based on current controller, observers, attention policy, and frontend capabilities.
4. On session replacement, cancel or expire requests tied to the old `runtimeGeneration`.
5. On runtime close/lost, cancel all pending requests.

Open design issue: whether the same broker instance should survive generation changes or whether each generation gets a broker child object. Either is acceptable if request IDs carry `runtimeGeneration` and old requests cannot resolve into the new session accidentally.

For v0.5, the broker should start with structured request types only. Arbitrary custom Pi TUI components remain unsupported unless deliberately designed as a future OpenTUI component-extension surface.

## Reload and capability/profile changes

Session reload and profile/bundle mutation semantics are intentionally not fully decided.

Working classification:

| Change | Likely lifecycle |
|---|---|
| Input mode/profile display preference | Hot update in daemon/frontend only. |
| Active tool subset by name | Possibly hot, if SDK APIs support it safely. |
| Prompt guidance/resources | Reload or controlled rebind; needs spike. |
| Extension bundle add/remove | Reload/rebind or replacement session; not v0 core. |
| Session hooks/tool schemas | Reload/rebind or replacement session. |
| Cwd/workspace root/trust boundary | Replacement runtime or new runtime. |
| Model provider/auth context | Replacement runtime or new runtime unless SDK isolation improves. |

Until proven otherwise, v0 should avoid dynamic bundle/profile mutation beyond clearly safe daemon-side metadata.

## Close and dispose lifecycle

Intentional close:

```text
daemon:
  state = closing
  reject new input
  release/expire controller lease
  notify observers
  cancel pending broker requests
  unsubscribe current session
  await runtime.dispose()
  state = closed
  persist closedAt and final sessionFile links
  emit runtime.closed
```

Close should not delete transcript files or daemon metadata by default. Deletion/export/retention policy belongs in storage and privacy docs.

## Daemon restart and lost runtimes

v0 crash semantics are honest and limited:

- Live SDK handles die with the daemon process.
- Persisted runtime records are reloaded as `lost` if they were not cleanly closed.
- Controller leases from the previous daemon process are invalid.
- Frontend reconnect should show lost runtimes and offer reopen from the last known `sessionFile` when available.
- If no `sessionFile` exists, the runtime may be unrecoverable except for daemon metadata and logs.

Restart flow:

```text
daemon starts
load persisted runtime records
for records with state in creating/idle/streaming/replacing/reloading/closing:
  mark lost with lostAt and previousDaemonId
  emit/surface diagnostics after frontend connects
allow user/service to reopen from sessionFile as a new runtimeId
```

Do not pretend live runtimes survived daemon crash unless a later worker/process architecture explicitly supports that.

## Runtime events

Minimum runtime lifecycle event topics:

```text
runtime.created
runtime.state_changed
runtime.attached
runtime.detached
runtime.lease_acquired
runtime.lease_renewed
runtime.lease_released
runtime.input_accepted
runtime.input_rejected
runtime.session_replacing
runtime.session_replaced
runtime.reload_started
runtime.reload_finished
runtime.ui_request_opened
runtime.ui_request_resolved
runtime.closed
runtime.lost
runtime.error
```

Every event should include:

- `runtimeId`
- `runtimeGeneration`
- `workspaceId`
- `sessionId` if available
- `sessionFileId` if available
- monotonic daemon or runtime sequence
- timestamp
- causality id for user/service command when applicable

## Required v0 spikes

Before implementation hardens, prove:

1. Two or more `AgentSessionRuntime` objects can run concurrently in one daemon process without provider/resource/global-state surprises.
2. `setBeforeSessionInvalidate` and `setRebindSession` can support clean replacement, broker cancellation, and resubscription.
3. `session.subscribe()` event order and teardown are reliable during `newSession`, `switchSession`, `fork`, and `importFromJsonl`.
4. `abort-takeover` can safely clear queue, abort, wait for idle, and optionally submit a takeover prompt.
5. A stable daemon UI broker can be bound without rebinding on frontend attach/control changes.
6. Frontend reconnect can recover from replay buffer gaps by loading a fresh runtime snapshot.
7. Lost-runtime records after daemon crash can reopen from `sessionFile` as a new `runtimeId`.

## Non-goals for v0 core

- Arbitrary extension bundle hot-swap.
- Native Pi UI parity.
- Persisting live runtime handles across daemon crash.
- Making Pi JSONL custom entries the daemon source of truth.
- Embedding agent orchestration or context/artifact durable state inside session adapters.
- Supporting arbitrary third-party extension UI beyond curated structured broker behavior.
