## 1. Summary

Overall alignment after remediation: **improved but still partial**.

The recent slice appears to have fixed the highest-risk **Pi `appendCustomEntry` adapter mismatch**, hardened Flow IR validation, added basic Flow IR executor semantics, added loop/parallel budget enforcement, and exposed `/pam` all-branch flags for key object views.

Still-highest-risk remaining deviations:

1. **Flow IR is not yet the durable execution substrate** for `createFlow()` or Ralph/RLM standard behaviors.
2. **Checkpoint resume remains event-only**, not true continuation.
3. **Pi custom entries are wired for `/pam` UI contexts but not consistently for tool/runtime paths**, which still often use `MeshStoreExecutionLog`.
4. **Attention/relation state is still MeshState-backed in important paths**, though attention/action events are now partially appended.
5. **Cross-session stitching remains metadata-only**.
6. **Flow IR executor still lacks full durable primitive semantics**: budget/policy/session/checkpoint/context/observation event integration is incomplete.

Previous `docs/ui-ux-validation_v2.md` findings are now:

- **Fixed:** F-01, F-03, F-09
- **Partially fixed:** F-04, F-05, F-08, F-10
- **Deferred/unchanged:** F-02, F-06, F-07

No code changes were made.

---

## 2. Method

Reviewed docs:

- `docs/pam_rlm_ralph_upgrade.md`
- `docs/pam_rlm_ralph_plan.md`
- `docs/ui-ux-design.md`
- `docs/pam_rlm_ralph_test_quarantine.md`
- `docs/durable-behaviors.md`
- `docs/ui-ux-validation_v2.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/session-format.md`

Inspected:

- `jj status`
- `jj log -r '::@'`
- `jj diff -r qwwyvlnr-..@ --stat/--summary`
- `jj diff -r @-..@ --stat/--summary`
- Key files under `src/kernel/**`, `src/std/**`, `src/flow.ts`, `src/registerSupport.ts`, `src/registerUi.ts`, `src/services/**`, `src/core/objects/**`, `src/sdk/index.ts`, examples, and durable tests.

Validation run:

- Targeted durable test batches: **pass**
- `bun test test`: **164 pass, 0 fail**
- `bun run selftest`: **pass**
- `bun run lint:artifacts`: **pass**
- `bun run smoke:real-sdk-events`: **skipped** per constraint.

Dirty working-copy notes:

- Implementation-relevant uncommitted remediation exists in:
  - `src/flow.ts`
  - `src/kernel/execution-log/piSessionLog.ts`
  - `src/kernel/flow-ir/{nodes,executor}.ts`
  - `src/kernel/runtime/projectors.ts`
  - `src/registerSupport.ts`
  - `src/registerUi.ts`
  - related tests
- Validation/process artifacts:
  - `.ralph/pam-ui-ux-validation-v2-remediation.md`
  - `docs/ui-ux-validation_v2.md`
  - `docs/ralph_rlm_verification_v1.md`
- Likely unrelated/local dirty files:
  - `.sisyphus/ralph-loop.local.md`
  - `session-ses_1cd4.md`
  - `../../settings.json`

---

## 3. Previous findings follow-up

| Prior ID | Status | Evidence | Remaining gap |
|---|---|---|---|
| F-01 Pi session adapter API mismatch | **Fixed** | `src/kernel/execution-log/piSessionLog.ts` now supports `appendCustomEntry`; `src/registerSupport.ts::serviceContextForPi()` checks `appendCustomEntry`; `test/execution-log.test.ts` uses a documented-shaped fake session. | Real Pi smoke not run. Tool/runtime paths still often use MeshStore. |
| F-02 Std behaviors do not lower to Flow IR | **Deferred / unchanged** | `src/std/autonomousLoop.ts`, `recursiveLoop.ts`, `rlmWorkspace.ts` still append events around trusted callbacks. `docs/durable-behaviors.md` explicitly defers full Flow IR lowering. | Architecture invariant remains incomplete. |
| F-03 Flow IR validation too weak | **Fixed for first slice** | `src/kernel/flow-ir/nodes.ts::validateFlowProgramIR()` rejects unknown kinds and malformed child shapes; `test/flow-ir.test.ts` has negative tests. | Still lacks full typecheck/policy-check pipeline. |
| F-04 Flow IR executor primitive/failure semantics incomplete | **Partially fixed** | `src/kernel/flow-ir/executor.ts` now covers branch/map/reduce/guard/context basics and emits `pam.flow.node_failed`. | Checkpoint/context/observe/call/send do not integrate durable runtime services, budgets, policy, sessions, or observation projectors. |
| F-05 Budget enforcement incomplete | **Partially fixed** | `src/flow.ts` now consumes call, loop iteration, parallel fanout/parallelism; `DurableBudgetService` logs blocked attempts. | Flow IR executor has no budget enforcement; runtime/tool/maxRuntime/tool-call dimensions remain incomplete. |
| F-06 Checkpoint resume event-only | **Deferred / unchanged** | `src/kernel/runtime/control.ts::resumeProgramRunFromCheckpoint()` appends resume metadata only. `docs/durable-behaviors.md` documents deferral. | No continuation entrypoint. |
| F-07 Cross-session stitching absent | **Deferred / unchanged** | `src/kernel/runtime/sessionContext.ts` records bindings; no multi-session index/scanner. | ProgramRun reconstruction across session files not implemented. |
| F-08 Attention/relation MeshState source of truth | **Partially fixed** | `src/services/actions.ts` now appends `pam.attention.*` and `pam.action.*`; projectors timeline them. | `deriveAttentionItems()` and `projectAttentionItem()` still use `state.attentionItems`; `RuntimeRepo.recordRelation()` still writes MeshState and MeshStore log. |
| F-09 All-branch audit underexposed | **Fixed for key commands** | `src/registerUi.ts::auditBranchServiceContext()` supports `--branch all` / `--all-branches` for inspect/topology/timeline/lineage. | Attention/completion paths remain MeshStore/default-state oriented. |
| F-10 Tests overstate Flow IR coverage | **Partially fixed** | `test/hardening-invariants.test.ts` now acknowledges trusted callbacks. | `test/std-loop.test.ts` still says “runs iterations over durable Flow IR” although implementation is direct event append. |

---

## 4. New or remaining findings

### R-01 — Interactive UI uses Pi logs, but tool/runtime defaults still use MeshStore

- **Severity:** Major
- **Type:** Plan deviation
- **Location:** `src/flow.ts::FlowRuntimeImpl.constructor`, `src/registerCoreTools.ts`, `src/services/context.ts`
- **Expected:** Pi custom entries are canonical local interactive runtime events.
- **Actual:** `/pam` UI contexts use `serviceContextForPi()`, but many tools use `serviceContext(store())`; `pam_run_typed` / `pam_run_composite` call `createFlow({ store })`, which defaults to `MeshStoreExecutionLog`.
- **Impact:** Durable runtime events from common interactive tool paths may not land in Pi session JSONL.
- **Next step:** Provide a session-aware execution-log factory for tools and `createFlow()` when running inside Pi.

### R-02 — Flow IR executor is still not the kernel semantic runtime

- **Severity:** Major
- **Type:** Plan deviation
- **Location:** `src/kernel/flow-ir/executor.ts`
- **Expected:** primitives produce graph-evolution events with checkpoint, budget, policy, context, observation, session semantics.
- **Actual:** executor emits node start/complete/fail, but checkpoint/context/observe/call/send are callback/stub driven.
- **Impact:** Generated/model-authored IR can execute, but not with full durable kernel semantics.
- **Next step:** Route IR primitives through `DurableRuntimeControlService`, `DurableBudgetService`, `DurableSessionContextService`, and `DurableObservationService`.

### R-03 — `createFlow()` ProgramRun lifecycle can produce terminal events before later work

- **Severity:** Major
- **Type:** Quality concern / Plan deviation
- **Location:** `src/flow.ts::finishProgramRun`, `thread()`, `forkFrom()`
- **Expected:** ProgramRun lifecycle accurately represents a run’s frontier and terminal state.
- **Actual:** top-level calls append `pam.program_run.completed`; the same flow can later add more nodes/events.
- **Impact:** projections can show a ProgramRun as succeeded even though more work is appended later.
- **Next step:** Define whether `FlowRuntime.flowId` is a long-lived flow session or one ProgramRun; emit terminal events only at finalization.

### R-04 — Resume remains “mark resumed,” not continuation

- **Severity:** Critical
- **Type:** Missed requirement
- **Location:** `src/kernel/runtime/control.ts`
- **Expected:** resume reconstructs checkpoint/frontier and continues execution.
- **Actual:** `resumeProgramRunFromCheckpoint()` appends `pam.program_run.resumed` with checkpoint/frontier metadata only.
- **Impact:** UI can indicate resumed state without doing work.
- **Next step:** Add resumable descriptors and standard behavior resume entrypoints, or rename current action as control-state resume only.

### R-05 — Attention/relation status is not rebuildable solely from durable events

- **Severity:** Major
- **Type:** Plan deviation
- **Location:** `src/services/projections.ts::deriveAttentionItems`, `projectAttentionItem`; `src/core/storage/runtimeRepo.ts::recordRelation`
- **Expected:** attention/relation mutations are event-sourced and rebuildable.
- **Actual:** attention is persisted/projected from `state.attentionItems`; relation recording mutates `state.relations`.
- **Impact:** deleting MeshState can still lose operator attention/relation state.
- **Next step:** Make `pam.attention.*` and `pam.relation.recorded` primary projections; keep MeshState as cache only.

### R-06 — Cross-session ProgramRun stitching is not implemented

- **Severity:** Major
- **Type:** Missed requirement / Deferred feature
- **Location:** `src/kernel/runtime/sessionContext.ts`, `src/std/rlmWorkspace.ts`
- **Expected:** ProgramRuns can span coordinator/worker/reviewer/tester sessions and be reconstructed.
- **Actual:** session binding events record metadata; no multi-session JSONL scanner/stitcher exists. RLM “fresh session” is metadata, not actual child session creation.
- **Impact:** multi-agent durable graph reconstruction remains incomplete.
- **Next step:** Add session-link events with entry IDs plus multi-session index inputs.

### R-07 — Generated behavior safety lacks full typecheck/policy-check pipeline

- **Severity:** Major
- **Type:** Missed requirement
- **Location:** `src/kernel/flow-ir/nodes.ts`, `src/std/rlmWorkspace.ts`
- **Expected:** generated/model-authored behavior lowers to validated IR or typed step DSL, then typechecked/policy-checked.
- **Actual:** validation rejects malformed IR, but RLM remains trusted callback-based; no typed decomposition DSL exists.
- **Impact:** safe adaptive model-authored RLM behavior is not yet available.
- **Next step:** Implement typed RLM step DSL and policy/type checks before execution.

### R-08 — Some event families remain declared but underused/unprojected

- **Severity:** Minor
- **Type:** Quality concern
- **Location:** `src/kernel/events/types.ts`, `src/kernel/runtime/projectors.ts`
- **Actual:** `pam.branch.evaluated` is declared but not emitted; `pam.loop.iteration_*` is emitted by Ralph but not meaningfully projected except via accompanying node events.
- **Impact:** schema suggests stronger semantics than UI/projectors expose.
- **Next step:** emit/project these or mark them deferred.

### R-09 — Missing planned standard behaviors remain deferred

- **Severity:** Minor / Major depending on release scope
- **Type:** Missed requirement / documented deferral
- **Location:** `src/std/index.ts`, `docs/durable-behaviors.md`
- **Expected:** `pam.std.rlm.mapReduceContext`, `pam.std.review.implementWithReview`, `pam.std.debug.investigateFailure`.
- **Actual:** only loop, recursive loop helpers, and RLM workspace are exported.
- **Impact:** plan’s behavior library is incomplete.
- **Next step:** keep deferral explicit or implement before declaring full phase completion.

---

## 5. Invariant audit

| Invariant | Status |
|---|---|
| Durable events source of truth for ProgramRun/NodeRun/checkpoint/budget/context/observation/session binding | **Mostly for durable projection slice; incomplete for attention/relation and some tool paths.** |
| Pi custom entries canonical local runtime events | **Partial.** Adapter/UI fixed; tool/runtime defaults still often MeshStore. |
| Custom messages only compact summaries | **Pass observed.** Observation summaries are explicit/helper-only; no raw ledgers pushed as model context. |
| Branch-aware projections active by default + all-branch audit | **Mostly fixed.** Pi read/projectors default active; `/pam inspect/topology/timeline/lineage` support all-branch flags. |
| Mutating controls route through runtime services and durable events | **Partial.** ProgramRun controls and action audit improved; attention/relation still MeshState-backed. |
| TUI/modal state not runtime state | **Pass observed.** |
| Ralph/RLM as standard behavior, not privileged runtime magic | **Layering pass; substrate partial.** They live in `src/std`, but do not lower to Flow IR. |
| Generated/model-authored behavior safety | **Partial/fail.** No eval found; no full typed DSL/policy/typecheck path yet. |
| Public API compatibility | **Pass observed.** Tests preserve SDK/service barrels, `/pam` commands, `createFlow()`, userspace definitions. |
| Test quarantine | **Pass.** Quarantine doc lists none; full suite green. |
| Real SDK/model smoke | **Skipped** as required. |

---

## 6. Missing-from-plan observations

Items the plan should clarify before final acceptance:

1. How Pi session context is injected into **tool execution** and public `createFlow()` calls.
2. ProgramRun lifecycle model for reusable `FlowRuntime` vs one-shot ProgramRun.
3. Resume levels: “control-state resumed” vs “continued execution.”
4. Required payload schemas per event type, not just envelope validation.
5. Cross-session index contract: session files, active leaves, entry IDs, reconciliation.
6. Which event families are mandatory vs reserved/deferred.
7. Public/private export policy for kernel helpers used in examples/tests.
8. Whether attention acknowledgement is global, branch-scoped, session-scoped, or operator-scoped.

---

## 7. Acceptance checklist

Before considering the durable architecture complete:

- [ ] Pi custom entries are used by `/pam`, tools, and interactive `createFlow()` paths.
- [ ] `createFlow()` and standard Ralph/RLM behaviors lower to Flow IR or a typed DSL, or are explicitly trusted-only APIs.
- [ ] Flow IR checkpoint/context/observe/call/send integrate runtime services and durable events.
- [ ] Flow IR has validation + typecheck + policy-check coverage.
- [ ] ProgramRun lifecycle cannot be terminal while later nodes append under the same run.
- [ ] Resume can reconstruct and continue from checkpoint/frontier, or UI labels it as event-only.
- [ ] Budget enforcement covers calls, loop iterations, depth, fanout, parallelism, context bytes, runtime, observations, and tool calls.
- [ ] Attention and relation state rebuild from durable events.
- [ ] Cross-session ProgramRun stitching works or is explicitly outside MVP.
- [ ] Missing standard behaviors are implemented or clearly deferred.
- [ ] Full tests, selftest, artifact lint remain green.
- [ ] Real SDK/model smoke remains skipped unless operator-approved.
