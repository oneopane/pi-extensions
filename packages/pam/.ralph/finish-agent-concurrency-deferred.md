# Finish Agent Concurrency Deferred Items

Implement and verify all deferred items listed in `docs/plans/agent-concurrency-deffered.md`.

## Goals
- Finish all deferred agent-concurrency items without regressing existing PAM behavior.
- Keep public semantics explicit and documented.
- Add tests for each implemented behavior.
- Update planning/docs to reflect completed work and remaining operational notes.

## Checklist
- [x] Review current code, tests, and plan docs for all deferred items.
- [x] Define and document Phase 10 in `docs/plans/agent_concurrency.md`.
- [x] Implement first-class `flow.send()` with durable inbox semantics and no invocation creation.
- [x] Implement daemon/IPC notification await with polling fallback.
- [x] Implement effective soft interrupt for daemon/live worker path while preserving detached fallback semantics.
- [x] Implement live `steer` / `followUp` routing for daemon/live worker path or clearly bounded unsupported detached fallback.
- [x] Harden production daemon as primary backend with lifecycle/recovery diagnostics and config docs.
- [x] Implement or formally specify and safely enable `pam_call_agent queuePolicy=enqueue` semantics.
- [x] Implement `target=fork` with true Pi session fork lineage and one-live-writer safety.
- [x] Implement SQLite metadata/projections or a completed migration/storage adapter path.
- [x] Update `docs/plans/agent-concurrency-deffered.md` to mark items complete or move only truly remaining follow-ups to a new plan.
- [x] Run relevant test suites and record evidence.

## Verification
- `bun test test/flow.test.ts` — passed, 17 tests, 112 assertions.
- `bun test test/daemon-server.test.ts test/daemon-client.test.ts test/daemon-recovery.test.ts` — passed, 4 tests, 25 assertions.
- `bun test test/invocation-runner.test.ts` — passed, 25 tests, 107 assertions.
- `bun test test/daemon-client.test.ts test/invocation-runner.test.ts test/daemon-server.test.ts` — passed, 28 tests, 129 assertions.
- `bun test test/sqlite-storage.test.ts test/invocation-runner.test.ts --timeout 20000` — passed, 28 tests, 124 assertions.
- `bun test test/flow.test.ts test/daemon-server.test.ts test/daemon-client.test.ts test/daemon-recovery.test.ts test/invocation-runner.test.ts test/sqlite-storage.test.ts --timeout 20000` — passed, 49 tests, 263 assertions.
- `bun test --timeout 20000` — passed, 237 tests, 1706 assertions.

## Notes
- Started from user request: “set up and start a ralph loop to finish all deferred items in @docs/plans/agent-concurrency-deffered.md”.
- Source deferred plan read: `docs/plans/agent-concurrency-deffered.md`.
- Iteration 1 completed a small Phase 10 slice:
  - Added `FlowRuntime.send()` and send result/options types in `src/flow.ts`.
  - Routed `flow.send()` to `sendMessageService()` with flow provenance metadata.
  - Added durable flow node events with `nodeType: "send"`.
  - Exported send types from `src/sdk/index.ts`.
  - Added `test/flow.test.ts` coverage that persists a message body and verifies no target-agent invocation is created.
  - Documented concrete Phase 10 in `docs/plans/agent_concurrency.md`.
- Iteration 1 continued daemon/session deferred items:
  - Added daemon in-process await waiter registry in `src/core/executor/daemonServer.ts`.
  - Daemon `await` now races notification with the existing polling await, preserving timeout/missed-notification fallback behavior.
  - Daemon status/interrupt terminal paths notify registered waiters and release active session claims.
  - Existing daemon tests verify effective live soft interrupt and live resume/follow-up routing through active session worker claims; docs now mark those daemon/live-worker slices complete while retaining detached fallback caveats.
  - Updated `docs/plans/agent-concurrency-deffered.md` statuses for flow.send, Phase 10, live resume/follow-up, soft interrupt, and daemon await notification.
- Iteration 2 completed queue/daemon productionization slices:
  - Enabled `pam_call_agent queuePolicy=enqueue` with blocking-after-queue-admission semantics in `src/services/dispatch.ts`.
  - Enqueued calls now go through `spawnAgentService()` and `awaitAgentService()`, creating durable background records while preserving direct-response `pam_call_agent` behavior.
  - Added invocation-runner coverage for enqueue admission/result/background persistence.
  - Made daemon discovery the primary executor path by default; `PAM_EXECUTOR=detached|local|off` explicitly selects detached compatibility fallback, while explicit daemon endpoints still take precedence.
  - Documented executor policy and enqueue semantics in `docs/durable-behaviors.md`.
  - Updated deferred-plan statuses for `queuePolicy=enqueue` and daemon-primary progress.
- Iteration 3 completed remaining deferred items:
  - Implemented `target=fork` in invocation preparation/call/spawn paths with required `parentInvocationId`, durable `pam.invocation.fork_prepared` provenance, distinct fork session refs, and no parent session-path reuse.
  - Added fork tests proving source validation, child lineage, distinct fork session identity, and parent session path preservation.
  - Added `test/sqlite-storage.test.ts` coverage for SQLite runtime records, transactional projection tables, indexed counts, and status snapshots.
  - Documented fork and SQLite behavior in `docs/durable-behaviors.md`.
  - Marked all deferred plan items complete in `docs/plans/agent-concurrency-deffered.md`.
  - Full test suite passed.
