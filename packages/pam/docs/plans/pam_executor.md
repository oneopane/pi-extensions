## Design report: single PAM executor / queue owner

### Executive summary

The cleanest long-term design is:

```text
Pi extension tools
  └─ thin client API: spawn/status/await/interrupt/resume
      └─ single external PAM executor daemon / queue owner
          ├─ owns PAM durable writes, scheduling, reconciliation
          ├─ owns live child-session registry
          └─ runs each child as a normal Pi AgentSession/AgentSessionRuntime
              └─ normal Pi JSONL session file remains the conversation identity
```

Use the current detached runner only as a transitional worker backend. Do **not** let detached workers remain independent PAM store writers long-term.

The key abstraction should be:

```ts
AgentSessionRef / InvocationSessionRef
  sessionId
  sessionPath
  cwd/sessionRoot
  sessionDir
  leafEntryId / lastEntryId
  bindingStatus
  interactable
```

A PAM background invocation is a schedulable execution record; the Pi session is the durable conversation identity.

---

# 1. Pi APIs available

## Creating normal agent sessions

Pi SDK exposes:

- `createAgentSession(...)` — creates one `AgentSession`.
- `SessionManager.create(cwd)` — creates a new persistent normal Pi session.
- `SessionManager.inMemory(cwd?)` — ephemeral test/no-persistence session.

Citations: `docs/sdk.md` “createAgentSession()”, “Session Management”; `examples/sdk/11-sessions.ts`.

Example:

```ts
const { session } = await createAgentSession({
  cwd,
  sessionManager: SessionManager.create(cwd),
});
```

PAM currently does this in `src/sdkDispatch.ts`: if no existing session path exists it calls `SessionManager.create(request.agent.cwd)` before `createAgentSession(...)`.

## Resuming existing session files

Available APIs:

- `SessionManager.open(path)` — open a specific session JSONL file.
- `createAgentSession({ sessionManager: SessionManager.open(path) })`
- `AgentSessionRuntime.switchSession(path)` for runtime-level replacement.
- RPC: `switch_session`.
- CLI: `pi --session <path|id>`.

Citations: `docs/sdk.md` “Session Management”; `docs/rpc.md` “switch_session”; `README.md` “Session Options”.

Important nuance: SDK cleanly supports opening a **specific path**. Partial session-id resolution is documented for CLI, not as a direct SDK helper; SDK code should use `SessionManager.list/listAll` to resolve IDs.

## Creating new sessions

Available APIs:

- `SessionManager.create(cwd)`.
- `AgentSessionRuntime.newSession(...)`.
- Extension command context: `ctx.newSession(...)`.
- RPC: `new_session`.
- CLI/interactice: `/new`.

Citations: `docs/sdk.md` “AgentSessionRuntime”; `docs/extensions.md` `ctx.newSession`; `docs/rpc.md` `new_session`.

## Forking / cloning sessions

Available APIs:

- `AgentSessionRuntime.fork(entryId, { position?: "before" | "at" })`.
  - `"before"` models `/fork`.
  - `"at"` models `/clone`.
- Extension command context: `ctx.fork(entryId, options)`.
- RPC: `fork`, `clone`, `get_fork_messages`.
- `SessionManager.createBranchedSession(leafId)`.
- `SessionManager.forkFrom(sourcePath, targetCwd)`.
- CLI: `--fork <path|id>`.

Citations: `docs/sdk.md` “SessionManager tree API”; `docs/extensions.md` `ctx.fork`; `docs/rpc.md` “fork/clone”; `README.md` “Branching”.

PAM currently defers `target=fork` in `src/services/dispatch.ts`.

## Queueing steering/follow-up messages

Available APIs:

- `AgentSession.prompt(text, { streamingBehavior: "steer" | "followUp" })`
- `AgentSession.steer(text)`
- `AgentSession.followUp(text)`
- Extension API:
  - `pi.sendUserMessage(content, { deliverAs: "steer" | "followUp" })`
  - `pi.sendMessage(custom, { deliverAs, triggerTurn })`
- RPC:
  - `prompt` with `streamingBehavior`
  - `steer`
  - `follow_up`

Citations: `docs/sdk.md` “Prompting and Message Queueing”; `docs/extensions.md` `pi.sendUserMessage`; `docs/rpc.md` “Prompting”.

## Aborting / interrupting active sessions

Available APIs:

- `AgentSession.abort()`
- `AgentSession.abortBash()`
- `AgentSession.abortRetry()`
- `AgentSession.abortCompaction()`
- Extension context:
  - `ctx.abort()`
  - `ctx.signal` for abort-aware work
- RPC:
  - `abort`
  - `abort_retry`
  - `abort_bash`
- Interactive:
  - Escape aborts.

Citations: `docs/sdk.md` `AgentSession`; `docs/extensions.md` `ctx.abort`, `ctx.signal`; `docs/rpc.md` “abort”.

## Subscribing to events/progress

Available APIs:

- `session.subscribe(listener)` receives `message_update`, `tool_execution_*`, `agent_start/end`, `turn_start/end`, `queue_update`, compaction/retry events.
- Extensions use `pi.on(...)`.
- RPC streams events as JSONL.
- `DefaultResourceLoader` can share an extension `eventBus`.

Citations: `docs/sdk.md` “Events”; `docs/extensions.md` “Events”; `docs/rpc.md` “Events”.

PAM currently records normalized SDK events in `src/sdkDispatch.ts`.

## Binding extensions/tools to SDK-created sessions

Options:

1. Use `DefaultResourceLoader` and normal extension discovery.
2. Pass extension factories via `DefaultResourceLoader({ extensionFactories })`.
3. Pass direct `customTools`.
4. Restrict active tools using `tools: [...]`.
5. After runtime replacement, call `runtime.session.bindExtensions(...)` again.

Citations: `docs/sdk.md` “Extensions”, “Custom Tools”, “AgentSessionRuntime”; `examples/sdk/06-extensions.ts`; `examples/sdk/13-session-runtime.ts`.

Current PAM uses direct SDK custom tools in `src/sdkDispatch.ts` via `defineTool(...)`, which is the safest short-term path.

## Preserving session files / IDs / entry IDs

Available APIs:

- `AgentSession.sessionFile`
- `AgentSession.sessionId`
- `session.sessionManager.getSessionFile()`
- `getSessionId()`
- `getLeafId()`
- `getEntries()`
- `getEntry(id)`
- `getBranch()`
- `appendCustomEntry(...)`
- `appendLabelChange(...)`

Session files are JSONL with header `id`, `cwd`, optional `parentSession`, and entries with `id` / `parentId`.

Citations: `docs/session-format.md`; `docs/sdk.md` “SessionManager tree API”.

PAM currently stores `AgentSessionRef` with `sessionId`, `sessionPath`, `sessionRoot`, `sessionDir`, `bindingStatus`, `interactable` in `src/core/types/runtime.ts`.

Recommended addition: store `leafEntryId` / `lastEntryId` on invocation-level session refs.

---

# 2. Viable executor designs

## Option A — in-process executor inside the Pi extension

### Flow

```text
Interactive Pi process
  └─ PAM extension
      ├─ tools registered via pi.registerTool
      ├─ in-memory executor singleton
      ├─ queue + active AgentSession map
      └─ JSON store writes
```

### Tool behavior

- `pam_spawn_agent`
  - prepares invocation with `InvocationRunner.prepareInvocation`.
  - creates/opens a child `AgentSession`.
  - registers it in an in-memory active map.
  - returns handle.
- `pam_await_agent`
  - waits on in-memory promise if active; otherwise polls durable state.
- `pam_agent_status`
  - reads in-memory active state plus `RuntimeRepo`.
- `pam_interrupt_agent`
  - calls `session.abort()` if live.
- `pam_resume_agent`
  - if live: `session.prompt/followUp`.
  - if completed: reopen `SessionManager.open(sessionPath)` and prompt.
- Session identity
  - normal Pi session path from child `AgentSession.sessionFile`.
- Events
  - `session.subscribe(...)`.

### Strengths

- Lowest IPC overhead.
- Direct access to SDK `AgentSession`.
- Easy to reuse existing extension tooling and PAM store.

### Failure modes

- `/reload`, `/new`, `/resume`, `/fork` emit `session_shutdown`, tear down/rebind extension runtime, and invalidate captured `pi`/`ctx` objects.
- Interactive Pi process exit kills executor.
- Long-running work is tied to the user’s TUI.
- Hot reload can orphan in-memory sessions unless executor state is carefully anchored outside session-bound extension instances.
- Multiple Pi windows could create multiple executors.

Citations: `docs/extensions.md` “session_shutdown”, “ctx.reload”, “Session replacement lifecycle and footguns”.

### Complexity

Medium initially, high for lifecycle correctness.

### Fit with future SQLite

Good if executor is single writer, but it is process-lifetime fragile.

### Fit with JSON + locking

Risky unless strict singleton discipline is enforced. JSON store writes from one interactive process are okay, but multiple Pi processes are not.

### Verdict

Viable for prototype; not ideal long-term.

---

## Option B — external daemon using Pi SDK

### Flow

```text
Pi extension tools
  └─ IPC client
      └─ PAM executor daemon
          ├─ durable queue owner
          ├─ active session registry
          ├─ creates/opens normal Pi sessions
          ├─ subscribes to SDK events
          └─ writes PAM metadata/projections
```

### Tool behavior

- `pam_spawn_agent`
  - extension sends request to daemon.
  - daemon prepares invocation, creates durable background record, creates/opens child Pi session, starts prompt, returns handle.
- `pam_await_agent`
  - extension asks daemon to await or polls store.
  - daemon resolves when background status terminal.
- `pam_agent_status`
  - daemon returns active map status plus durable projection.
- `pam_interrupt_agent`
  - daemon calls `AgentSession.abort()` or worker abort.
- `pam_resume_agent`
  - if live: queue `prompt(... streamingBehavior)` / `followUp`.
  - if not live: `SessionManager.open(sessionPath)`, recreate `AgentSession`, send prompt.
- Session identity
  - daemon stores session path/id immediately after session creation.
- Events
  - `session.subscribe(...)`, persisted into background event refs/projections.

### Strengths

- Clean single queue owner.
- Survives `/new`, `/resume`, `/reload` in the interactive Pi process.
- Centralized reconciliation, interrupt, resume, status, durable writes.
- Can run multiple child sessions concurrently.
- Best match for Option B decision in `docs/plans/agent_concurrency.md`.

### Failure modes

- Daemon crash: requires heartbeat/reconciliation.
- IPC availability and startup management.
- Must prevent two daemons for same store without lease/lock.
- Must ensure no concurrent writes to the same Pi session file.

### Complexity

High but architecturally clean.

### Fit with future SQLite

Excellent. Daemon maps naturally to SQLite transaction owner.

### Fit with JSON + locking

Good if daemon is the only writer. Add lock/lease for safety.

### Verdict

Best long-term design.

---

## Option C — RPC-mode Pi process as executor

### Flow

```text
PAM extension
  └─ RPC client
      └─ pi --mode rpc
          └─ one active AgentSessionRuntime
```

### Tool behavior

- `pam_spawn_agent`
  - sends `prompt` to RPC process.
- `pam_await_agent`
  - waits for `agent_end`.
- `pam_agent_status`
  - calls `get_state`.
- `pam_interrupt_agent`
  - sends `abort`.
- `pam_resume_agent`
  - sends `switch_session` then `prompt`.

### Strengths

- Process isolation.
- Typed-ish protocol exists.
- RPC already supports prompt, steer, follow-up, abort, new session, switch, fork, clone, state, events.
- Good for non-Node clients.

Citations: `docs/rpc.md`; `dist/modes/rpc/rpc-client.d.ts`.

### Failure modes

- One RPC process owns one active runtime/session at a time.
- Multiple simultaneous child sessions require multiple RPC processes.
- The RPC protocol does not itself provide a multi-session queue owner.
- Extension UI protocol adds complexity.
- Less direct control than SDK.

### Complexity

Medium for one session; high for many sessions.

### Fit with future SQLite

Good if wrapped by an external queue owner.

### Fit with JSON + locking

Good if only queue owner writes PAM store.

### Verdict

Useful as worker transport, not as the single executor by itself.

---

## Option D — detached process per job, coordinated by a single queue owner

### Flow

```text
PAM executor / queue owner
  ├─ owns durable queue/status
  ├─ spawns one worker process per invocation
  ├─ workers run SDK/RPC/CLI session
  └─ workers report events/results back to owner
```

### Tool behavior

- `pam_spawn_agent`
  - queue owner persists handle and starts detached worker.
- `pam_await_agent`
  - waits on owner status/result.
- `pam_agent_status`
  - reads owner projection.
- `pam_interrupt_agent`
  - soft: RPC abort if worker is RPC-backed.
  - hard: SIGTERM/SIGKILL.
- `pam_resume_agent`
  - new worker opens stored session path and continues.

### Strengths

- Compatible with current `BackgroundInvocationRunner`.
- Crash isolation.
- Easier to kill runaway jobs.
- Good transitional bridge.

Current implementation: `src/services/dispatch.ts` writes a config and spawns `src/core/runtime/backgroundInvocationRunner.ts`.

### Failure modes

- If workers write PAM store directly, the single-owner invariant is violated.
- Process death can leave stale `running`.
- Harder to stream rich events unless IPC is added.
- Higher overhead per invocation.

### Complexity

Medium transition, high if made fully robust.

### Fit with future SQLite

Good if only owner writes SQLite; workers send event/result messages.

### Fit with JSON + locking

Acceptable with either:
- strict owner-only writes, or
- robust file locking around all worker writes.

### Verdict

Best transitional design if refactored so the queue owner, not workers, owns durable writes.

---

## Option E — hybrid executor: queue owner plus per-session workers

### Flow

```text
PAM executor daemon
  ├─ queue owner
  ├─ session registry:
  │   sessionPath -> SessionWorker
  ├─ SessionWorker may be:
  │   ├─ in-process AgentSession/AgentSessionRuntime
  │   └─ isolated RPC/SDK subprocess
  └─ durable store writer
```

### Tool behavior

- `pam_spawn_agent`
  - assigns invocation to a session worker.
  - worker creates/opens normal Pi session.
- `pam_await_agent`
  - awaits worker promise or durable terminal status.
- `pam_agent_status`
  - combines worker state with durable projection.
- `pam_interrupt_agent`
  - in-process: `session.abort()`.
  - subprocess: RPC abort or process signal.
- `pam_resume_agent`
  - route to existing worker if loaded.
  - otherwise create worker from `SessionManager.open(sessionPath)`.

### Strengths

- Best of external daemon + worker isolation.
- Supports “continue this child later” naturally.
- Queue owner remains single writer.
- Can start with in-process workers, add process workers for isolation later.

### Failure modes

- Worker lifecycle management.
- Must enforce one live writer per session file.
- Need event backpressure and bounded memory.

### Complexity

High, but cleanest operational model.

### Fit with future SQLite

Excellent.

### Fit with JSON + locking

Good with owner-only writes and per-session locks.

### Verdict

Recommended concrete long-term implementation form for Option B.

---

## Option F — Pi-native CLI JSON/print subagent style

Pi’s example subagent extension spawns:

```text
pi --mode json -p --no-session ...
```

Citations: `examples/extensions/subagent/README.md`; `examples/extensions/subagent/index.ts`.

### Strengths

- Existing example.
- Simple subprocess model.
- Good for isolated one-shot agents.

### Weaknesses

- Example uses `--no-session`, which violates PAM’s normal-session requirement.
- CLI JSON mode is less controllable than SDK.
- Follow-up requires opening the saved session in a new process.
- Interrupt is process kill unless RPC is used.

### Verdict

Useful reference only; not the right PAM long-term foundation.

---

# 3. Special attention answers

## Can a long-lived executor safely own multiple `AgentSession` / `AgentSessionRuntime` instances?

The SDK examples create and dispose multiple `AgentSession` instances, and there is no documented single-session global restriction. A daemon can own multiple sessions if it obeys these rules:

1. One live writer per session JSONL file.
2. Dispose sessions/runtimes when idle or on shutdown.
3. Re-subscribe after runtime replacement.
4. Re-bind extensions after runtime replacement.
5. Avoid sharing session-bound extension contexts across sessions.

Citations: `examples/sdk/11-sessions.ts`; `examples/sdk/13-session-runtime.ts`; `docs/sdk.md` `AgentSessionRuntime`.

## Does Pi SDK support resuming a specific session path/id cleanly?

Specific path: yes, `SessionManager.open(path)`.

Specific partial ID: CLI supports `--session <path|id>`, but SDK docs expose listing APIs rather than a direct open-by-id helper. PAM should resolve IDs by `SessionManager.list/listAll`.

## Right abstraction for “continue this child agent later”

Use a durable session binding, not a job binding:

```ts
interface InvocationSessionRef {
  sessionId: string;
  sessionPath: string;
  cwd: string;
  sessionRoot?: string;
  leafEntryId?: string;
  lastEntryId?: string;
  bindingStatus: "sdk-created" | "sdk-bound" | "missing" | "failed";
  interactable: boolean;
}
```

Then `pam_resume_agent` means:

```text
resolve background/invocation -> sessionRef
if live worker exists:
  send prompt/followUp to that worker
else:
  create SDK session from SessionManager.open(sessionPath)
  send prompt
  update invocation/session refs
```

This preserves user inspectability and follow-up continuity.

## Should PAM use `createAgentSession()` or `createAgentSessionRuntime()`?

Short term:

- Use `createAgentSession()` for straightforward create/open/prompt.
- This matches current `src/sdkDispatch.ts`.

Long term:

- Use `createAgentSessionRuntime()` for live child workers that need `/new`, `/resume`, `/fork`, `/clone`, import, or runtime replacement.
- `pam_resume_agent` can initially use `createAgentSession()` with `SessionManager.open`.
- Add runtime only when PAM models fork entry IDs and child session replacement.

Rule:

```text
single known session file + one prompt -> createAgentSession
child worker that must replace/fork/switch sessions -> createAgentSessionRuntime
```

## How should extension tools be registered for SDK-created child sessions?

Preferred for PAM-controlled child sessions:

1. Pass explicit `customTools` for PAM-safe tools.
2. Pass `tools: [...]` allowlist from policy.
3. Use `DefaultResourceLoader` only when full extension discovery is intentionally desired.
4. After runtime replacement, call `session.bindExtensions(...)` again.

Current PAM already uses direct custom SDK tools in `src/sdkDispatch.ts`, which avoids accidentally exposing all PAM orchestration tools recursively.

## Can executor run as a Pi extension service?

Technically possible, but not ideal.

Pi extensions support async initialization, event handlers, commands, tools, session events, and reload. However `/reload`, `/new`, `/resume`, `/fork`, and process shutdown tear down/rebind extension runtimes. The docs explicitly warn not to use stale captured `pi`/`ctx` after replacement.

Therefore:

- Good prototype: in-process extension executor.
- Best long-term: external daemon, with extension as thin client.

## How do `/new`, `/resume`, and extension reload affect in-process executor?

They emit:

```text
session_before_switch
session_shutdown
session_start
resources_discover
```

For reload:

```text
session_shutdown(reason="reload")
session_start(reason="reload")
resources_discover(reason="reload")
```

Any session-bound objects from the old extension context become stale. In-process executor state must either be:

- shut down cleanly, or
- stored outside the extension instance and rebound carefully.

Citations: `docs/extensions.md` “Session Events”, “ctx.reload”, “Session replacement lifecycle and footguns”.

## Shutdown / cleanup implications

Executor must:

- stop accepting new work.
- soft-abort or drain active sessions.
- dispose `AgentSession` / `AgentSessionRuntime`.
- mark active background invocations stale/interrupted if not completed.
- flush settings/store writes.
- release session/store locks.
- persist heartbeat/owner death evidence.
- reconcile stale `running` records on next startup.

---

# 4. Recommendation

## Best long-term design

Adopt **external hybrid PAM executor daemon**:

```text
PAM extension
  └─ thin tool/command client

PAM executor daemon
  ├─ singleton queue owner with store lease
  ├─ JSON store single writer now
  ├─ SQLite metadata writer later
  ├─ active invocation registry
  ├─ per-session SDK workers
  ├─ optional subprocess/RPC workers for isolation
  └─ reconciliation loop
```

Use normal Pi sessions for every child invocation:

```text
reuse -> SessionManager.open(agent.session.sessionPath)
new   -> SessionManager.create(cwd)
fork  -> AgentSessionRuntime.fork(entryId) once modeled
resume -> SessionManager.open(invocation.session.sessionPath)
```

## Best transitional design

Keep detached workers, but add a single queue owner in front:

```text
pam_spawn_agent
  -> submit to queue owner
  -> owner writes background record
  -> owner spawns detached worker
  -> worker streams result/events to owner
  -> owner finalizes durable PAM state
```

If workers must write directly temporarily, add interprocess JSON locking.

## Minimal implementation plan

1. Add executor abstraction:

```ts
interface PamExecutor {
  submit(request): Promise<PamSpawnAgentResult>;
  status(ref): Promise<PamAgentStatusResult>;
  await(ref): Promise<PamAwaitAgentResult>;
  interrupt(ref, mode): Promise<...>;
  resume(ref, message): Promise<...>;
}
```

2. Implement `DetachedQueueOwnerExecutor` around current runner.

3. Add session helper:

```ts
createOrOpenPamChildSession(ref/request)
```

using `SessionManager.open/create`.

4. Extend `AgentSessionRef` with:

```ts
leafEntryId?: string;
lastEntryId?: string;
ownerId?: string;
heartbeatAt?: string;
```

5. Add `pam_interrupt_agent` and `pam_resume_agent` schemas/tools.

6. Move `sdkDispatch.ts` from one-shot function toward a reusable session worker abstraction.

7. Add reconciliation:
   - detect stale pid/heartbeat.
   - mark stale `running` as failed/stale or resumable.
   - preserve session refs.

## Migration path from current detached runner

Current state:

- `InvocationRunner.prepareInvocation/execute/finalize` already exists.
- `spawnAgentService` writes config and spawns `BackgroundInvocationRunner`.
- `pam_status/await` read durable background records.

Migration:

1. Keep public tool shapes.
2. Replace `spawnAgentService` internals with executor submission.
3. Make detached runner an executor worker backend.
4. Ensure only queue owner finalizes `BackgroundInvocation`.
5. Add IPC/result handoff from worker to owner.
6. Add SDK session worker backend.
7. Switch default backend from detached to executor-owned SDK workers.
8. Keep detached as fallback/testing backend.

## Concrete files/modules to change

- `src/core/types/runtime.ts`
  - extend `AgentSessionRef`, `BackgroundInvocationStatus`, `BackgroundInvocation`.

- `src/services/dispatch.ts`
  - route spawn/status/await/interrupt/resume through executor client.

- `src/registerSupport.ts`
  - add `InterruptAgentParams`, `ResumeAgentParams`.

- `src/registerCoreTools.ts`
  - register `pam_interrupt_agent`, `pam_resume_agent`.
  - update `pam_spawn_agent` description away from “detached background runner”.

- `src/core/runtime/invocationRunner.ts`
  - keep prepare/finalize.
  - allow execution through a provided session worker.

- `src/sdkDispatch.ts`
  - split into session factory + one-shot dispatch adapter.
  - expose event callbacks, abort handle, final session ref.

- New:
  - `src/core/executor/pamExecutor.ts`
  - `src/core/executor/queueOwner.ts`
  - `src/core/executor/sessionWorker.ts`
  - `src/core/executor/detachedWorkerBackend.ts`
  - `src/core/executor/reconciliation.ts`
  - `src/core/executor/locks.ts` or store lease module.

- `src/core/runtime/backgroundInvocationRunner.ts`
  - convert from store-writing owner to worker backend or keep transitional with lock.

- `src/core/storage/runtimeRepo.ts`
  - add owner/heartbeat/session-ref update helpers.

- Tests:
  - spawn returns after acceptance.
  - status sees running event progress.
  - await terminal result.
  - interrupt calls abort.
  - resume reopens same session path.
  - stale worker reconciliation.
  - no two live workers write same session path.

## Risks / unknowns

- Exact SDK guarantees for many simultaneous `AgentSession`s are not deeply documented; test with 5–20 concurrent sessions.
- Need a robust singleton/lease mechanism for external daemon.
- Need per-session file write locking.
- Extension discovery in child SDK sessions can accidentally expose orchestration tools recursively.
- Runtime fork needs PAM request fields for Pi entry IDs.
- SQLite dependency choice is unresolved; keep JSON backend first.

## Final recommendation

Implement the external hybrid executor, but migrate through a queue-owner wrapper around the existing detached runner.

Do this now:

```text
public API remains:
  pam_spawn_agent
  pam_agent_status
  pam_await_agent
  + pam_interrupt_agent
  + pam_resume_agent

implementation evolves:
  detached runner -> queue-owned detached worker -> SDK session workers
```

The long-term invariant should be absolute:

```text
PAM owns scheduling.
Pi sessions own conversation identity.
Every child remains inspectable and continuable through a normal Pi session ref.
```

## Phase 8 implementation status

The Phase 8 daemon executor slice has been implemented behind the existing public API.

- Public tool schemas remain unchanged.
- `pam_spawn_agent` now describes executor-backed background invocation rather than a detached-only runner.
- `PamDaemonClient` and the versioned daemon protocol route `submit/status/await/interrupt/resume` over local HTTP IPC.
- `startPamDaemonServer()` owns daemon metadata, lease heartbeat, recovery, and the active session registry.
- Active registry state enforces one active owner per background id and one live writer per session path.
- `SdkSessionWorkerBackend` is the extracted SDK execution seam and preserves normal Pi session refs and resolved policy allowlists.
- Detached queue-owner/runner remains the compatibility and test fallback when no daemon endpoint is configured or discovered.
- `target=fork` and `queuePolicy=enqueue` remain deferred.
