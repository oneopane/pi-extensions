## PAM-native blocking/nonblocking agent calls

### Current implementation progress (2026-05-17)

Completed and committed:

- Commit `96b5b1c6` (`pam: split invocation runner lifecycle`)
  - Split `InvocationRunner.run()` into `prepareInvocation()`, `executePreparedInvocation()`, `finalizePreparedInvocation()`, and `runBlocking()` while preserving blocking behavior.
  - Added durable `BackgroundInvocation`, `BackgroundInvocationHandle`, status types, `MeshState.backgroundInvocations`, and repository create/update/list/get helpers.
  - Added tests for the prepared-invocation seam and durable background handle persistence.
- Commit `09a50628` (`pam: add detached spawn agent runner`)
  - Added `pam_spawn_agent` public tool.
  - Added `BackgroundInvocationRunner` and `spawnAgentService()`.
  - `pam_spawn_agent` prepares invocation, persists background state, writes config, spawns a detached Bun runner, and returns a durable handle immediately.
  - Detached runner executes/finalizes invocation and writes a result artifact.
- Commit `69727a42` (`pam: add background agent status await`)
  - Added `pam_agent_status` and `pam_await_agent` public tools.
  - Status/await can look up background work by `backgroundId`, `invocationId`, or `runId`.
  - Await polls durable background state until terminal status or timeout without mutating queued/running records on timeout.

Implemented in current uncommitted reconciliation slice:

- `src/core/runtime/backgroundReconciler.ts` reconciles active background records.
- Detached runner metadata now includes runner id/kind, pid/ppid, hostname, start time, heartbeat, and exit metadata.
- `pam_agent_status` / `pam_await_agent` reconcile before returning.
- Recovery paths:
  - existing `resultRef` can drive background terminal status recovery.
  - terminal task/invocation state can drive background terminal status recovery.
  - stale running records with dead/missing runner pid fail clearly instead of waiting forever.
  - fresh queued/running records are left untouched.
- Validation run: `bun test` passed with 190 tests.

Important constraints:

- `pam_call_agent` remains blocking/direct-response. With `queuePolicy: "enqueue"`, it is admitted through the background queue/spawn executor and then blocks on await for the final response; coverage lives in `test/invocation-runner.test.ts` and dispatch tests.
- `pam_spawn_agent` remains nonblocking and returns a durable handle.
- `pam_send_message` remains async messaging, not execution.
- `target: "fork"` is implemented at the PAM metadata/provenance layer: it requires `parentInvocationId`, records durable fork lineage, and creates a distinct fork session ref without reusing the parent `sessionPath`. Adapter-level Pi SDK entry/leaf fork APIs remain future hardening.
- Preserve durable manifests, invocations, tasks, runs, background records, and normal Pi session refs.
- There are unrelated working-copy changes in this repo; use explicit filesets when committing.

---

## Desired public semantics

PAM should expose explicit blocking/nonblocking execution primitives:

```text
pam_call_agent       blocking invocation, returns final output
pam_spawn_agent      nonblocking invocation, returns durable handle
pam_agent_status     inspect spawned/background invocation
pam_await_agent      wait for spawned/background invocation/result
pam_interrupt_agent  interrupt/cancel active background invocation
pam_resume_agent     continue/revive child session
pam_send_message     durable inbox message, not execution
```

At flow level:

```ts
flow.call(agent, input)      // blocking
flow.spawn(agent, input)     // nonblocking handle
flow.await(handle)           // synchronization point
flow.send(agent, message)    // inbox/message semantics
```

Execution mode and session target remain separate axes:

```ts
type ExecutionMode = "blocking" | "background";
type SessionTarget = "reuse" | "new" | "fork";
```

---

## Long-term architecture decision

Adopt the **external hybrid PAM executor daemon** as the long-term design, migrating through an executor abstraction first.

Core invariant:

```text
PAM owns scheduling/lifecycle.
Pi sessions own conversation identity.
Every spawned child has a normal Pi session ref and can be inspected/resumed.
```

Long-term shape:

```text
Pi extension tools
  └─ thin client API: spawn/status/await/interrupt/resume
      └─ single PAM executor / queue owner
          ├─ owns durable queue, scheduling, reconciliation, writes
          ├─ owns active invocation/session registry
          ├─ enforces one live writer per Pi session file
          └─ runs each child via normal Pi AgentSession/AgentSessionRuntime
              └─ normal Pi JSONL session file remains conversation identity
```

The current detached runner is transitional. It validates the prepared-invocation seam and nonblocking handle semantics, but it should not become the primary concurrency architecture because independent workers writing the PAM store violate the single-owner invariant.

### Executor abstraction

Add a stable executor interface before building full daemon IPC:

```ts
interface PamExecutor {
  submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult>;
  status(request: PamAgentStatusRequest): Promise<PamAgentStatusResult>;
  await(request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult>;
  interrupt(request: PamInterruptAgentRequest): Promise<PamInterruptAgentResult>;
  resume(request: PamResumeAgentRequest): Promise<PamResumeAgentResult>;
}
```

Initial implementation:

```text
services/dispatch.ts
  -> PamExecutor interface
      -> TransitionalDetachedExecutor
          -> current detached runner path
```

Future implementation:

```text
services/dispatch.ts
  -> Executor client
      -> external daemon / single queue owner
          -> SDK session workers or isolated worker processes
```

---

## Interrupt / cancel design

Add `pam_interrupt_agent`.

Request:

```ts
interface PamInterruptAgentRequest {
  backgroundId?: string;
  invocationId?: string;
  runId?: string;
  mode?: "soft" | "hard";
  reason?: string;
}
```

Result:

```ts
interface PamInterruptAgentResult {
  status: "interrupt_requested" | "cancelled" | "not_running" | "failed";
  effective: boolean;
  mode: "soft" | "hard";
  backgroundId: string;
  invocationId: string;
  runId: string;
  taskId: string;
  signalSent?: "SIGTERM";
  error?: string;
  summary: string;
}
```

### Soft interrupt semantics

Future daemon/session-worker backend:

- If a live SDK `AgentSession` exists, call `session.abort()`.
- Return `effective: true` only when an abort was actually delivered to a live session/worker.

Current detached-runner transition:

- Parent process does not have the live SDK `AgentSession` handle.
- Soft interrupt should record durable intent only, for example:
  - `interruptRequestedAt`
  - `interruptMode: "soft"`
  - `interruptReason`
- Return `status: "interrupt_requested"`, `effective: false`, with a clear summary.
- Do **not** claim the model was aborted if only intent was recorded.

### Hard interrupt semantics

Current detached-runner transition:

- If `runnerPid`/`pid` exists and process appears alive, send `SIGTERM`.
- Mark background/task/invocation `cancelled` with the reason.
- Record `exitSignal: "SIGTERM"` when applicable.
- Defer SIGKILL unless a later explicit `mode: "kill"` or separate policy is added.

Future daemon/session-worker backend:

- Prefer SDK abort first for soft/hard semantic cancellation.
- If the worker is isolated and does not exit, queue-owner may escalate to process signal according to policy.

Terminal behavior:

- Interrupting an already terminal invocation returns `not_running` and does not mutate terminal state.

---

## Resume design

Add `pam_resume_agent`.

Request:

```ts
interface PamResumeAgentRequest {
  backgroundId?: string;
  invocationId?: string;
  runId?: string;
  message: string;
  mode?: "followUp" | "steer" | "new-invocation";
  timeoutMs?: number;
}
```

Initial result can be compatible with `PamCallAgentResult` plus resume metadata:

```ts
interface PamResumeAgentResult extends PamCallAgentResult {
  resumedFromInvocationId: string;
  resumedFromBackgroundId?: string;
  resumeMode: "followUp" | "steer" | "new-invocation";
}
```

### Live worker semantics

Future daemon/session-worker backend:

- If a live worker/session exists:
  - `followUp` queues a follow-up prompt.
  - `steer` steers the active streaming turn.
  - result can be blocking or background depending on later API policy.

Current detached-runner transition:

- Parent has no live SDK session handle.
- If target background is still running, true live `steer`/`followUp` is unsupported.
- Return a clear deferred/unsupported error for live steer/follow-up rather than pretending it worked.

### Terminal/not-live resume semantics

Initial implementation should support blocking resume from stored session path:

1. Resolve background/invocation by `backgroundId`, `invocationId`, or `runId`.
2. Get session ref from `background.session` or `invocation.session`.
3. Require `session.sessionPath`; if missing, fail clearly.
4. Create a new linked invocation with:
   - `parentInvocationId` set to resumed-from invocation.
   - target agent from the previous background/invocation.
   - `target: "reuse"`.
5. Use SDK `SessionManager.open(sessionPath)` via existing dispatch path to continue the same normal Pi session.
6. Return a blocking `PamResumeAgentResult` first; background resume can come later.

This preserves user inspectability and follow-up continuity.

Recommended `AgentSessionRef` additions for this work and future executor:

```ts
interface AgentSessionRef {
  sessionId: string;
  sessionPath?: string;
  sessionRoot?: string;
  sessionDir?: string;
  leafEntryId?: string;
  lastEntryId?: string;
  ownerId?: string;
  heartbeatAt?: string;
  bindingStatus: "sdk-bound" | "sdk-created" | "missing" | "failed";
  interactable: boolean;
}
```

---

## Executor / queue-owner backend design

### Why a queue owner

The queue owner solves:

- one scheduler for concurrency limits and fairness;
- one lifecycle authority for status/await/interrupt/resume;
- one reconciliation loop;
- one durable writer path for JSON now and SQLite later;
- one active session registry;
- one place to enforce one live writer per Pi session file.

### Migration path

Current state:

```text
pam_spawn_agent
  -> prepareInvocation
  -> create BackgroundInvocation
  -> write config
  -> spawn detached runner
  -> detached runner writes PAM state directly
```

Intermediate executor abstraction:

```text
pam_spawn_agent
  -> executor.submit
      -> TransitionalDetachedExecutor
          -> current detached runner path
```

Queue-owned detached worker:

```text
pam_spawn_agent
  -> queue owner writes background record
  -> queue owner starts detached worker
  -> worker reports result/events to owner
  -> queue owner finalizes PAM durable state
```

Final hybrid executor:

```text
pam_spawn_agent
  -> external daemon / queue owner
      -> creates/opens normal Pi session
      -> starts SDK session worker or isolated worker
      -> persists session ref immediately
      -> streams events/progress
      -> finalizes durable state
```

### Backend choices

- Start with JSON store plus conservative locking/lease if needed.
- Move to SQLite metadata/projections for robust cross-process transactions later.
- Keep public APIs unchanged across backend changes.

### Queue-owner responsibilities

- Accept submissions and create durable handles.
- Enforce one live worker per `backgroundId` and one live writer per `sessionPath`.
- Maintain active worker/session registry.
- Own reconciliation/restart policy.
- Own interrupt/resume routing.
- Persist event/result projections.
- Mark stale active records after owner restart.
- Avoid recursively exposing all PAM orchestration tools inside child sessions; use explicit custom tools and policy allowlists.

---

## Flow runtime changes

Current `flow.call()` blocks because it awaits `InvocationRunner.run()`.

Target:

```ts
flow.call(agent, input)   // blocking
flow.spawn(agent, input)  // nonblocking
flow.await(handle)        // synchronization point
```

Flow IR:

```ts
type FlowNode =
  | { kind: "call"; wait: true; target; input }
  | { kind: "spawn"; wait: false; target; input }
  | { kind: "await"; handleRef; timeoutMs? }
  | { kind: "send"; target; input };
```

Node-run semantics:

- `call` completes when child invocation completes.
- `spawn` completes when child is accepted/started and returns a durable handle.
- `await` completes when child reaches terminal status.
- `send` routes through the separate `executeSend` hook and is not an alias for `executeCall`; integrations can back that hook with `sendMessageService()` for durable inbox delivery.

---

## Updated implementation plan

### Phase 1 — clarify semantics

- Keep `pam_call_agent` blocking.
- Keep `pam_run_agent` as report-oriented wrapper over blocking call, or document its direct response behavior clearly.
- Keep `pam_send_message` as async inbox message, not execution.

Status: mostly complete.

### Phase 2 — split invocation lifecycle

- `prepareInvocation()`
- `executePreparedInvocation()`
- `finalizePreparedInvocation()`
- `runBlocking()`

Status: complete and committed in `96b5b1c6`.

### Phase 3 — nonblocking spawn handle

- `BackgroundInvocation` durable state.
- `pam_spawn_agent` handle semantics.
- Transitional detached runner.

Status: complete and committed in `09a50628`.

### Phase 4 — status/await/reconciliation

- `pam_agent_status`
- `pam_await_agent`
- durable lookup by `backgroundId`, `invocationId`, `runId`
- bounded result reads from `resultRef`
- timeout without mutation
- transitional reconciliation:
  - runner metadata/heartbeat
  - `resultRef` terminal recovery
  - task/invocation terminal recovery
  - dead runner pid failure

Status: status/await committed in `69727a42`; reconciliation implemented in current uncommitted slice.

### Phase 5 — interrupt/resume over transitional detached backend

Status: implemented in current uncommitted slice.

- Added request/result types:
  - `PamInterruptAgentRequest` / `PamInterruptAgentResult`
  - `PamResumeAgentRequest` / `PamResumeAgentResult`
- Added fields to `BackgroundInvocation` for interrupt intent:
  - `interruptRequestedAt?`
  - `interruptMode?`
  - `interruptReason?`
- Added services/tools:
  - `interruptAgentService()` / `pam_interrupt_agent`
  - `resumeAgentService()` / `pam_resume_agent`
- Transitional behavior:
  - soft interrupt records intent and returns `effective: false` under the detached backend.
  - hard interrupt sends `SIGTERM` to runner pid when available and cancels durable background/task/invocation records.
  - terminal targets return `not_running` without mutating terminal state.
  - resume terminal/not-live invocation by reopening stored session path and running a linked blocking invocation.
  - live `steer`/`followUp` is explicitly deferred under detached backend.
- Tests:
  - hard interrupt cancels running detached/background record and sends signal through injectable signal function.
  - soft interrupt records durable intent without claiming effective abort.
  - interrupt terminal returns `not_running` without mutation.
  - resume with session path creates linked invocation and uses previous session binding.
  - resume without session path fails clearly.

### Phase 6 — executor abstraction

Status: implemented in current uncommitted slice.

- Added `src/core/executor/pamExecutor.ts`.
- Added `TransitionalDetachedExecutor` wrapping current spawn/status/await/interrupt/resume behavior.
- Made `src/services/dispatch.ts` public background lifecycle services route through executor selection.
- Kept public tool schemas unchanged.
- Added tests covering submit/status/await through the executor interface.

### Phase 7 — queue-owned detached worker

Status: Phase 7A/7B implemented in current uncommitted slice.

Implemented:

- Added `DetachedQueueOwner` boundary in `src/core/executor/queueOwner.ts`.
- `TransitionalDetachedExecutor.submit()` now delegates submission/acceptance to the queue-owner boundary.
- Owner boundary writes `BackgroundInvocation`, config, runner metadata, and acceptance event while preserving current public semantics.
- Added queue-owner terminal finalization helpers used by the detached runner for completed/failed results.
- Terminal background events now carry `ownerMediated: true` as a transitional handoff marker.
- Added `queue-owner.json` lease/heartbeat metadata for the transitional owner and stamped submitted backgrounds with `workerId = ownerId`.
- Hardened owner lease behavior: fresh live leases reject competing owners; stale or dead-pid leases can be taken over and emit `pam.queue_owner.lease_taken`.
- Added worker→owner handoff artifacts under `background-invocations/handoffs/` for completed/failed detached worker results.
- Added `DetachedQueueOwner.consumePendingHandoffs()` to scan and consume pending handoff artifacts.
- Detached workers spawned by the queue owner now run in handoff-only mode: they write result/handoff artifacts and a `pam.background_invocation.handoff_ready` event instead of finalizing terminal background state directly.
- `TransitionalDetachedExecutor.status()` / `await()` poll and consume pending handoffs before returning status.

Remaining:

- Replace status/await polling with a live daemon/IPC notification path.
- Add a real daemon startup/restart path around the lease.
- Keep current detached runner as compatibility/testing adapter only.

### Phase 8 — external hybrid executor daemon

- External daemon owns queue, status, await, interrupt, resume, reconciliation, durable writes.
- Active session registry maps `sessionPath -> worker` and `backgroundId -> active invocation`.
- SDK session workers create/open normal Pi sessions and expose live abort/followUp/steer.
- Enforce one live writer per session file.
- Preserve explicit policy tool allowlists/custom tools for child sessions.

### Phase 9 — flow integration

Status: implemented in current uncommitted slice.

Implemented:

- Added `flow.spawn(agent, input, options?)` returning a durable background handle.
- Added `flow.await(handle, options?)` as a synchronization point over background invocation lifecycle.
- Added durable flow node events for `spawn` and `await`.
- Added Flow IR `spawn` and `await` node kinds with validation, policy checks, budget charging, and executor hooks.
- Recorded spawn provenance through flow child invocation records, including `backgroundId`, `invocationId`, `runId`, and `taskId`.
- Preserved existing blocking `flow.call()` semantics and public PAM tool schemas.
- Kept detached fallback and daemon-backed executor paths behind existing background lifecycle services.

Validation:

- `bun test test/flow.test.ts test/flow-ir.test.ts test/invocation-runner.test.ts` passed with 49 tests.

---

### Phase 10 — flow inbox messaging

Goal: add first-class `flow.send(agent, message, options?)` as the flow-level API for durable inbox delivery.

Non-goals:

- Do not create agent execution invocations from `flow.send()`.
- Do not alter `pam_send_message` public tool semantics.
- Do not use `send` as an alias for `call`, `spawn`, or queue admission.

Acceptance criteria:

- `flow.send()` writes a durable `AgentMessage` using the existing message service.
- Flow node events distinguish `send` from `call`, `spawn`, and `await`.
- No child invocation/task/background record is created by a send-only flow operation.
- SDK type exports include the send options/result shapes.
- Tests prove the message body is persisted and no target-agent invocation is created.

Implementation slices:

1. Add `FlowRuntime.send()` and `FlowSendOptions`/`FlowSendResult` types.
2. Route implementation to `sendMessageService()` with flow provenance metadata.
3. Add durable flow node start/finish events with `nodeType: "send"`.
4. Export new flow send types from the SDK barrel.
5. Add tests in `test/flow.test.ts` for durable message creation and no invocation side effect.

Validation:

- `bun test test/flow.test.ts` passed with 17 tests.

## Next recommended work

1. Continue deferred-item closure in small slices with explicit tests.
2. Recommended Phase 11 candidates:
   - live daemon notification path replacing status/await polling;
   - broader daemon-backed tests beyond detached fake SDK fallback;
   - flow graph/projection/dashboard surfacing for spawn → await relationships.

`pam_call_agent queuePolicy=enqueue` is now enabled: dispatch admits the request through the background queue/spawn executor and blocks on await for a direct response. Keep tests in `test/invocation-runner.test.ts` and dispatch coverage aligned with that behavior.

### Phase 8 implementation status — daemon executor slice

Status: implemented in current uncommitted slice.

Implemented:

- Added versioned daemon executor protocol/client behind `PamExecutor` without changing public tool schemas.
- Added daemon process metadata, endpoint discovery, lease heartbeat, stale/dead-pid takeover, and single-owner rejection.
- Added HTTP daemon server routes for `submit`, `status`, `await`, `interrupt`, and `resume`.
- Added active session registry with `backgroundId -> active invocation` and `sessionPath -> worker` indexes, enforcing one live writer per session path.
- Extracted `SdkSessionWorkerBackend` as the model-backed SDK execution seam while preserving existing durable preparation/finalization, normal session refs, and explicit policy allowlists.
- Routed daemon live interrupt/resume through active session-worker claims when available; detached fallback remains compatibility/testing behavior.
- Added daemon restart recovery to release stale active claims and reconcile nonterminal backgrounds.

Compatibility notes:

- Public tool names and parameter schemas remain unchanged.
- `pam_spawn_agent` is executor-backed conceptually; detached runner remains the default fallback unless daemon env/discovery is enabled.
- Daemon live interrupt/resume is claim-routed, not true SDK control injection: soft interrupt records/routes intent and can return `effective: true` when a live active claim exists, but SDK `abort()` delivery is not implemented at this seam yet. Daemon resume currently starts a linked blocking reuse invocation; live `followUp`/`steer` injection remains follow-up work.
- One-live-writer safety currently uses the JSON active-session registry (`src/core/executor/activeSessionRegistry.ts`). This is a best-effort read/modify/write guard, not a transactional lock; SQLite or locked writes remain future hardening.
- `target=fork` and `queuePolicy=enqueue` are implemented at PAM's public/metadata layer as described above; adapter-level SDK fork APIs and stronger queue-owner IPC remain future hardening.
