## 1. Summary

Overall alignment: **partial vertical slice, not yet faithful durable architecture**.

The implementation adds a substantial durable-event foundation: event envelopes/logs, ProgramRun/NodeRun projectors, checkpoint/control/budget/session/context/observation services, standard Ralph/RLM modules, object projections/actions, UI renderers, examples, and broad tests. The Bun validation suite is green.

However, several central durable-architecture invariants are only scaffolded or bypassed by the default path. Highest-risk deviations:

1. **Pi custom entries are not the default canonical local runtime log.** `PiSessionExecutionLog` exists, but `createFlow()` and UI/action services default to `MeshStoreExecutionLog`.
2. **Active-branch semantics are implemented only in the Pi helper, not consistently honored by runtime/control/projection services.**
3. **Checkpoint/resume is not yet durable continuation.** Checkpoints and resume events exist, but no standard resume entrypoint reconstructs and continues from checkpoint/frontier state.
4. **Flow IR is scaffolding, not the execution substrate.** Standard behaviors and `createFlow()` emit events directly.
5. **ProgramRun lifecycle and budget enforcement are incomplete.** Base `createFlow()` ProgramRuns can remain running; several budget consumes use `enforce: false`.
6. **Mutating UI/action audit is incomplete.** Runtime controls append control events, but `pam.action.*`, `pam.attention.*`, and `pam.relation.recorded` are not consistently emitted.

## 2. Method

Reviewed docs:
- `docs/pam_rlm_ralph_upgrade.md`
- `docs/pam_rlm_ralph_plan.md`
- `docs/ui-ux-design.md`
- `docs/pam_rlm_ralph_test_quarantine.md`
- `docs/durable-behaviors.md`
- `.ralph/pam-durable-flow-implementation.md` noted in the second report

Inspected history/files:
- `jj status`, `jj log -r '::@'`
- `jj diff -r qwwyvlnr..zspulluq --stat`
- Changed files across the durable implementation range
- `src/kernel/**`, `src/std/**`, `src/flow.ts`, `src/services/actions.ts`, `src/services/projections.ts`, `src/core/objects/**`, `src/ui/**`, `src/sdk/index.ts`, `src/registerUi.ts`
- `examples/flows/durable-behaviors.ts`
- Durable-related tests under `test/**`

Validation commands:
- `bun test test`: **PASS**, 159 tests / 0 failures
- `PAM_FAKE_SDK_DISPATCH=1 bun run selftest`: **PASS**
- `bun run lint:artifacts`: **PASS**, checked 0
- `bun run smoke:real-sdk-events`: **SKIPPED**, no operator approval

Working copy note: `jj status` showed pre-existing `M ../../settings.json`; no code changes were made.

## 3. Findings

### F-01 — Pi custom entries are not the default canonical local runtime log

- Severity: **Critical**
- Type: **Plan deviation**
- Location:
  - `src/flow.ts`, `FlowRuntimeImpl.constructor`
  - `src/services/actions.ts`
  - `src/services/projections.ts`
  - `src/kernel/execution-log/piSessionLog.ts`
- Expected:
  - Pi session JSONL custom entries are canonical for local interactive execution.
- Actual:
  - `PiSessionExecutionLog` exists and is tested.
  - `createFlow()` defaults to `new MeshStoreExecutionLog(this.store)`.
  - UI/runtime action paths also rebuild from MeshStore-backed execution logs.
- Impact:
  - Local interactive source of truth is still PAM MeshStore, not Pi custom entries.
  - Branch/resume semantics from Pi sessions are bypassed in default usage.
- Recommended next step:
  - Add a Pi-context execution-log factory and inject `PiSessionExecutionLog` for interactive `/pam` and runtime paths; keep MeshStore for tests/non-interactive services.

### F-02 — Active-branch semantics are not honored by default runtime services

- Severity: **Major**
- Type: **Plan deviation**
- Location:
  - `src/kernel/execution-log/branch.ts`
  - `src/kernel/runtime/control.ts`
  - `src/kernel/runtime/budget.ts`
  - `src/kernel/runtime/sessionContext.ts`
  - `src/services/projections.ts`
- Expected:
  - Active branch by default; all-branch only for explicit audit.
- Actual:
  - `readPamExecutionEventsFromSession()` defaults to active branch.
  - Runtime services commonly call `log.read({ branch: "all", ... })`.
  - MeshStore projections have no branch model.
- Impact:
  - Abandoned-branch pause/cancel/checkpoint/budget events can influence active runtime state.
- Recommended next step:
  - Make branch mode explicit in service context; default UI/runtime/control to active branch.

### F-03 — Durable checkpoint/resume continuation is not implemented

- Severity: **Critical**
- Type: **Missed requirement**
- Location:
  - `src/kernel/runtime/control.ts`
  - `src/std/autonomousLoop.ts`
  - `src/std/recursiveLoop.ts`
  - `src/std/rlmWorkspace.ts`
- Expected:
  - Resume reconstructs checkpoint/frontier state and continues at safe boundaries.
- Actual:
  - Checkpoints are logged.
  - `resumeProgramRun()` appends `pam.program_run.resumed`.
  - There is no continuation API that resumes Ralph/RLM/Flow execution from checkpoint state.
- Impact:
  - The system is inspectable and controllable, but not durably resumable in the intended continuation sense.
- Recommended next step:
  - Add resumable program descriptors/frontier snapshots and standard behavior resume entrypoints.

### F-04 — Flow IR is scaffolding, not the execution substrate

- Severity: **Major**
- Type: **Plan deviation**
- Location:
  - `src/kernel/flow-ir/nodes.ts`
  - `src/flow.ts`
  - `src/std/autonomousLoop.ts`
  - `src/std/rlmWorkspace.ts`
- Expected:
  - `createFlow()` and standard behaviors lower to validated durable Flow IR.
- Actual:
  - `FlowProgramIR` and `validateFlowProgramIR()` exist.
  - No Flow IR executor/lowering path is present.
  - `createFlow()` and std behaviors emit ad hoc node events directly.
- Impact:
  - Durable graph semantics are fragmented and not validated through one substrate.
- Recommended next step:
  - Implement a Flow IR executor and route chain/parallel/loop/std behaviors through it.

### F-05 — `createFlow()` ProgramRun lifecycle remains open-ended/inaccurate

- Severity: **Major**
- Type: **Quality concern / Missed requirement**
- Location:
  - `src/flow.ts`
  - `src/kernel/runtime/projectors.ts`
- Expected:
  - ProgramRun status reflects actual durable lifecycle.
- Actual:
  - `createFlow()` appends `pam.program_run.started`.
  - Successful call/chain/parallel/loop paths generally do not append `pam.program_run.completed`.
  - Standard loop exhaustion is encoded as `pam.program_run.completed`, so base status becomes `succeeded`; “exhausted” is only in output/specialized sections.
- Impact:
  - ProgramRuns can appear perpetually running or semantically succeeded when exhausted.
- Recommended next step:
  - Define explicit lifecycle semantics and add terminal ProgramRun events/tests.

### F-06 — Budget enforcement is incomplete and often disabled

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/kernel/runtime/budget.ts`
  - `src/kernel/runtime/sessionContext.ts`
  - `src/std/autonomousLoop.ts`
  - `src/std/rlmWorkspace.ts`
  - `src/flow.ts`
- Expected:
  - Every primitive checks/consumes budget; exhaustion creates inspectable events/attention.
- Actual:
  - `flow.call` enforces call budget.
  - Ralph/RLM/context operations often consume with `enforce: false`.
  - No dedicated budget-exhaustion event is appended on blocked attempts.
- Impact:
  - Budget projections are useful accounting, but not reliable control across all primitives.
- Recommended next step:
  - Define enforceable dimensions per primitive and reserve `enforce:false` for explicit telemetry-only events.

### F-07 — Mutating UI/action events are not consistently durable/audited

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/services/actions.ts`
  - `src/core/storage/runtimeRepo.ts`
  - `src/kernel/events/types.ts`
- Expected:
  - Mutating actions route through runtime services and append durable action/attention/relation events.
- Actual:
  - ProgramRun checkpoint/pause/resume/cancel use `DurableRuntimeControlService`.
  - Attention acknowledge/resolve mutates MeshState directly.
  - `pam.action.requested/completed/failed`, `pam.attention.acknowledged/resolved`, and `pam.relation.recorded` are declared but not consistently emitted.
- Impact:
  - Operator action audit trail is incomplete and not fully rebuildable from events.
- Recommended next step:
  - Wrap all object actions in durable action events and migrate attention/relation mutations to event-sourced projectors.

### F-08 — RLM workspace is callback-based, not typed step DSL / Flow IR lowering

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/std/rlmWorkspace.ts`
- Expected:
  - Model-authored behavior lowers to validated typed steps or Flow IR; no arbitrary generated code.
- Actual:
  - RLM accepts a trusted TypeScript `step()` callback.
  - No `DecompositionStep` validator/lowering exists.
  - It logs metadata but does not perform typed call/send/reduce/map over a validated DSL.
- Impact:
  - RLM is not yet safe adaptive model-authored decomposition.
- Recommended next step:
  - Add typed RLM step DSL/validator and lower steps to Flow IR/runtime services.

### F-09 — RLM workspace lacks pause/cancel safe-boundary checks

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/std/rlmWorkspace.ts`
- Expected:
  - Pause/cancel honored at frontier/step boundaries.
- Actual:
  - Queue loop does not call `DurableRuntimeControlService.assertRunnable()`.
  - RLM status type excludes paused/cancelled.
- Impact:
  - Controls may not stop RLM frontier work.
- Recommended next step:
  - Add control boundary checks before each item and tests for pause/cancel.

### F-10 — Several planned standard behaviors are absent

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/std/index.ts`
  - `src/std/**`
- Expected:
  - Initial std behaviors include `pam.std.rlm.mapReduceContext`, `pam.std.review.implementWithReview`, and `pam.std.debug.investigateFailure`.
- Actual:
  - Implemented: Ralph-like loop, recursive helpers, RLM workspace.
  - Missing: map/reduce context, review behavior, debug behavior.
- Impact:
  - Standard behavior library is smaller than planned.
- Recommended next step:
  - Implement or explicitly defer these in the phase plan.

### F-11 — Durable object ref surface is broader than projection support

- Severity: **Major**
- Type: **Quality concern / Plan deviation**
- Location:
  - `src/core/objects/ref.ts`
  - `src/core/objects/types.ts`
  - `src/services/projections.ts`
  - `src/registerUi.ts`
- Expected:
  - Public refs should be inspectable or not public.
- Actual:
  - `loopRun` and `recursiveWorkspace` parse/autocomplete as refs.
  - `inspectPamObject()` does not project them.
  - Dedicated `/pam loop`, `/pam rlm`, `/pam budget`, `/pam context` command story is absent/deferred.
- Impact:
  - Users can receive valid-looking refs that fail inspection.
- Recommended next step:
  - Alias these refs to specialized ProgramRun projections or remove them from public grammar until supported.

### F-12 — Declared event families are not emitted/projected

- Severity: **Major**
- Type: **Missed requirement**
- Location:
  - `src/kernel/events/types.ts`
  - `src/kernel/runtime/projectors.ts`
  - `src/std/autonomousLoop.ts`
  - `src/services/actions.ts`
- Expected:
  - Declared event families back runtime semantics.
- Actual:
  - Declared but not meaningfully emitted/projected:
    - `pam.branch.evaluated`
    - `pam.loop.iteration_started`
    - `pam.loop.iteration_completed`
    - `pam.relation.recorded`
    - `pam.attention.acknowledged`
    - `pam.attention.resolved`
    - `pam.action.requested/completed/failed`
- Impact:
  - Schema implies stronger durable semantics than implementation provides.
- Recommended next step:
  - Implement emitters/projectors or mark/remove deferred event types.

### F-13 — Model-visible observation summaries are helper-only

- Severity: **Minor**
- Type: **Missed requirement**
- Location:
  - `src/kernel/runtime/observation.ts`
  - `src/registerUi.ts`
- Expected:
  - Compact model-visible summaries become `custom_message` only when needed.
- Actual:
  - `modelVisibleObservationMessage()` exists.
  - No runtime path appends/sends it through Pi.
- Impact:
  - Observation compaction exists, but custom-message bridge is incomplete.
- Recommended next step:
  - Wire explicit opt-in observation summary emission through Pi message APIs.

### F-14 — Docs/public SDK examples are inconsistent

- Severity: **Minor**
- Type: **Quality concern**
- Location:
  - `docs/durable-behaviors.md`
  - `examples/flows/durable-behaviors.ts`
  - `src/sdk/index.ts`
- Expected:
  - Docs/examples match actual public exports.
- Actual:
  - Docs imply `InMemoryPamExecutionLog` is imported from public SDK.
  - `src/sdk/index.ts` exports standard behaviors but not kernel logs.
  - Example imports kernel primitives from `../../src/kernel`.
- Impact:
  - Users following docs may hit missing exports.
- Recommended next step:
  - Fix docs or intentionally export selected kernel helpers.

### F-15 — Cross-session durable reconstruction is metadata-only

- Severity: **Major**
- Type: **Plan gap / Missed requirement**
- Location:
  - `src/kernel/execution-log/piSessionLog.ts`
  - `src/kernel/runtime/sessionContext.ts`
  - `src/std/rlmWorkspace.ts`
- Expected:
  - ProgramRun can span coordinator/worker/reviewer/tester sessions and stitch session logs.
- Actual:
  - Session binding events record `sessionId/sessionFile`.
  - No projector/index scans multiple Pi session files and stitches child session custom entries.
  - RLM “fresh session” default is metadata binding, not actual child session creation.
- Impact:
  - Multi-session durable graph reconstruction is not actually implemented yet.
- Recommended next step:
  - Add cross-session index inputs and explicit session-link events with entry IDs.

## 4. Invariant Audit

| Invariant | Status | Notes |
|---|---|---|
| Durable execution events source of truth | **Partial** | Projectors exist; default log/lifecycle incomplete. |
| Pi custom entries canonical local runtime events | **Fail** | Pi log exists but is not default/wired into interactive runtime. |
| Custom messages only compact summaries | **Partial pass** | Durable replay ignores `custom_message`; observation summary emission not integrated. |
| Active-branch default + all-branch audit | **Partial/fail** | Pi helper supports it; runtime/control services use MeshStore or `branch:"all"`. |
| Runtime-backed mutating controls | **Partial** | ProgramRun controls use runtime services; attention/relation/action audit incomplete. |
| TUI/modal state never runtime state | **Pass observed** | No evidence of TUI state treated as runtime state. |
| Ralph/RLM standard behavior, not privileged runtime magic | **Partial pass** | Lives in `src/std`; bypasses Flow IR and RLM DSL expectations. |
| Generated/model-authored behavior lowers to validated IR/DSL | **Partial/fail** | No arbitrary generated JS/Python observed; no validated model-authored DSL/lowering. |
| Public SDK/service barrels, `/pam` names, userspace, `createFlow` compatibility | **Mostly pass** | Existing surface tested; several new planned commands/behaviors absent. |
| Test quarantine status | **Pass** | Quarantine doc says none; full suite green. Real SDK smoke skipped. |

## 5. Missing-From-Plan Observations

The original plan should likely add or clarify:

1. A concrete Pi `SessionManager` adapter contract for append/read/branch APIs.
2. Runtime branch-mode policy: active by default, all-branch audit only.
3. ProgramRun lifecycle semantics for one-shot flows vs long-lived flow sessions.
4. Checkpoint payload/resume descriptor requirements.
5. Payload-level event schemas, not just envelope validation.
6. Cross-session indexing strategy: session files, entry IDs, branch leaves per session.
7. Action audit event requirements for every mutating control.
8. Budget enforcement versus telemetry-only budget accounting.
9. Public/private export policy for kernel primitives used by docs/examples.
10. Definition of “Flow IR complete”: scaffold, lowering, executor, or full standard behavior substrate.

## 6. Acceptance Checklist

- [ ] Interactive Pi runtime defaults to `PiSessionExecutionLog`.
- [ ] UI/runtime/control projections default to active branch; all-branch audit is explicit.
- [ ] Checkpoint resume reconstructs and continues from checkpoint/frontier state.
- [ ] Flow IR has an executor/lowering path used by `createFlow()` and standard behaviors.
- [ ] `createFlow()` appends accurate terminal ProgramRun events.
- [ ] ProgramRun terminal status distinguishes success, failure, cancellation, and exhaustion correctly.
- [ ] Budget enforcement covers loop iterations, depth, calls, fanout, context reads, observations, and tool calls.
- [ ] Budget exhaustion appends durable events and derives attention.
- [ ] All mutating object actions append `pam.action.*`.
- [ ] Attention and relation mutations append durable events and are rebuildable.
- [ ] RLM supports validated typed step DSL or Flow IR fragments.
- [ ] RLM honors pause/cancel at safe boundaries.
- [ ] Missing standard behaviors are implemented or explicitly deferred.
- [ ] `loopRun` / `recursiveWorkspace` refs inspect correctly or are removed from public grammar.
- [ ] `/pam loop`, `/pam rlm`, `/pam budget`, `/pam context` story is implemented or documented as deferred.
- [ ] Cross-session event stitching works or is clearly out of scope.
- [ ] Docs/examples match actual public exports.
- [ ] Real Pi custom-entry smoke is run only with operator approval and documented afterward.

