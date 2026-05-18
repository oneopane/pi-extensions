## 1. Summary

Overall: **partially aligned, not complete**.

The implementation adds a substantial durable-event slice: execution log abstraction, branch-aware projection, ProgramRun/NodeRun/checkpoint/budget/context/observation/session-binding projections, standard Ralph/RLM behavior modules, durable object UI projections, runtime-backed ProgramRun controls, and compatibility tests. The full local test suite passes.

Highest-risk deviations:

1. **Pi session adapter likely does not use the documented Pi SessionManager API**, so local interactive runs may fall back to MeshStore instead of canonical Pi custom entries.
2. **Standard behaviors and `createFlow()` are not actually lowered to Flow IR**; they manually append durable events.
3. **Flow IR validation/execution is incomplete** for generated/model-authored behavior safety.
4. **Checkpoint resume is event-only, not an actual continuation mechanism.**
5. **Budget enforcement is incomplete across primitives.**
6. **Attention/relation mutable state still has MeshState as source of truth in places.**

No code changes were made.

---

## 2. Method

Reviewed docs:

- `docs/pam_rlm_ralph_upgrade.md`
- `docs/pam_rlm_ralph_plan.md`
- `docs/ui-ux-design.md`
- `docs/pam_rlm_ralph_test_quarantine.md`
- `docs/durable-behaviors.md`
- Relevant Pi session API docs: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/session-format.md`

Inspected:

- Jujutsu history from `qwwyvlnr` through `molnklwl`
- Overall diff/stat for `qwwyvlnr-..molnklwl`
- Key files under:
  - `src/kernel/**`
  - `src/std/**`
  - `src/flow.ts`
  - `src/services/actions.ts`
  - `src/services/projections.ts`
  - `src/services/context.ts`
  - `src/registerSupport.ts`
  - `src/registerUi.ts`
  - `src/sdk/index.ts`
  - `src/core/objects/**`
  - `src/core/storage/runtimeRepo.ts`
  - `examples/flows/durable-behaviors.ts`
  - durable-related tests

Validation commands run:

- `jj status`
- `jj log ...`
- `jj diff -r 'qwwyvlnr-..molnklwl' --stat --summary`
- targeted durable test batch: **46 pass**
- `bun test test`: **159 pass, 0 fail**
- `bun run selftest`: **pass**
- `bun run lint:artifacts`: **pass**

Skipped:

- `bun run smoke:real-sdk-events` — skipped per constraint; this may perform real SDK/model/session work.

Working copy was already dirty with unrelated files:
`docs/ralph_rlm_verification_v1.md`, `.sisyphus/ralph-loop.local.md`, `session-ses_1cd4.md`, and `../../settings.json`.

---

## 3. Findings

### F-01 — Pi session execution log does not match documented Pi API

- **Severity:** Critical
- **Type:** Missed requirement / Plan deviation
- **Location:** `src/registerSupport.ts`, `serviceContextForPi`; `src/kernel/execution-log/piSessionLog.ts`
- **Expected:** Pi custom entries are canonical local interactive durable runtime events. Pi docs expose `SessionManager.appendCustomEntry(customType, data?)`.
- **Actual:** `serviceContextForPi()` checks for `sessionManager.appendEntry`; `PiSessionExecutionLog` requires `appendHost.appendEntry`.
- **Impact:** In real Pi sessions, PAM may fall back to `MeshStoreExecutionLog`, meaning ProgramRun/NodeRun/checkpoint/budget/context/observation/session-binding events are not written to Pi JSONL custom entries as intended.
- **Recommended next step:** Support `appendCustomEntry` and add adapter tests against the documented SessionManager shape.

---

### F-02 — Standard behaviors do not lower to Flow IR

- **Severity:** Major
- **Type:** Plan deviation
- **Location:** `src/std/autonomousLoop.ts`, `src/std/recursiveLoop.ts`, `src/std/rlmWorkspace.ts`
- **Expected:** Ralph/RLM standard behaviors lower to ordinary Flow IR and emit ordinary execution events.
- **Actual:** They manually append durable events and execute trusted TypeScript callbacks directly.
- **Impact:** Observability exists, but validation/typechecking/policy/checkpoint semantics are not centralized through Flow IR. This weakens replayability and generated-behavior safety.
- **Recommended next step:** Introduce typed DSL/Flow IR lowering for standard behaviors; keep callback API as trusted userspace convenience if desired.

---

### F-03 — Flow IR validation is too weak for generated/model-authored behavior

- **Severity:** Major
- **Type:** Missed requirement
- **Location:** `src/kernel/flow-ir/nodes.ts`, `validateFlowProgramIR`; `src/kernel/flow-ir/executor.ts`
- **Expected:** Generated/model-authored behavior must lower to validated Flow IR or typed step DSL; arbitrary/invalid IR must be rejected.
- **Actual:** `validateFlowProgramIR()` accepts unknown node kinds. Example command returned `[]` for `{ kind: "evil" }`. Executor also treats many primitives as stubs.
- **Impact:** Invalid generated IR could be accepted as “valid,” reducing safety and making replay/policy semantics ambiguous.
- **Recommended next step:** Add exhaustive runtime validation for node kinds and node-specific shapes; add negative tests.

---

### F-04 — Flow IR executor lacks full durable primitive semantics

- **Severity:** Major
- **Type:** Incomplete requirement
- **Location:** `src/kernel/flow-ir/executor.ts`
- **Expected:** Flow IR primitives should produce durable events, check policy/budget/control, support branch/map/reduce/context/guard/checkpoint semantics.
- **Actual:** `sequence`, `parallel`, `loop`, `call/send`, `checkpoint`, `observe`, `final` have basic handling; `branch`, `map`, `reduce`, `guard`, `context` are effectively placeholders. Node failures are not reliably logged as `pam.flow.node_failed`.
- **Impact:** Flow IR is not yet a complete durable algebraic runtime.
- **Recommended next step:** Implement semantics phase-by-phase and cover each node family with tests.

---

### F-05 — Budget enforcement is incomplete across primitives

- **Severity:** Major
- **Type:** Missed requirement
- **Location:** `src/flow.ts`, `src/kernel/flow-ir/executor.ts`, `src/std/*`
- **Expected:** Every primitive checks/consumes budget: loop iterations, depth, calls, fanout, parallelism, runtime, context bytes, tool calls.
- **Actual:** `createFlow()` consumes call and usage budget; standard Ralph/RLM consume selected counters; Flow IR executor consumes no budget; `createFlow().loop()` does not consume loop budget.
- **Impact:** Runaway loops/fanout are still possible outside the standard behavior paths.
- **Recommended next step:** Make budget accounting part of kernel primitive execution, not only individual behavior helpers.

---

### F-06 — Resume from checkpoint is event-only

- **Severity:** Major
- **Type:** Incomplete requirement
- **Location:** `src/kernel/runtime/control.ts`, `DurableRuntimeControlService.resumeProgramRunFromCheckpoint`; `docs/durable-behaviors.md`
- **Expected:** Resume uses checkpoint/frontier state at safe boundaries.
- **Actual:** Resume appends `pam.program_run.resumed` with checkpoint/frontier metadata but does not reconstruct or continue Ralph/RLM/createFlow execution.
- **Impact:** UI “resume” can make a run appear resumed without doing work.
- **Recommended next step:** Either label current behavior as “mark resumed” or implement real continuation entrypoints.

---

### F-07 — Cross-session stitching is mostly absent

- **Severity:** Major
- **Type:** Incomplete requirement
- **Location:** `src/kernel/runtime/sessionContext.ts`, `src/services/projections.ts`
- **Expected:** ProgramRun can span coordinator/worker/reviewer/tester sessions; index stitches multiple Pi session JSONLs.
- **Actual:** `pam.agent_session.selected` records session metadata, but projections read one execution log context. No multi-session scanner/link reconstruction exists.
- **Impact:** Cross-session workflows are only referenced, not reconstructable.
- **Recommended next step:** Add `pam.session_link` semantics and multi-session read/index support.

---

### F-08 — Attention and relation state still use MeshState as source of truth

- **Severity:** Major
- **Type:** Plan deviation / Quality concern
- **Location:** `src/services/actions.ts`, `src/services/projections.ts`, `src/core/storage/runtimeRepo.ts`
- **Expected:** UI/control state changes like `pam.relation.recorded`, `pam.attention.acknowledged`, `pam.attention.resolved` are event-sourced durable events.
- **Actual:** Attention derivation and acknowledge/resolve mutate `state.attentionItems`; `RuntimeRepo.recordRelation()` writes `state.relations` and appends via `MeshStoreExecutionLog`, not the active Pi execution log.
- **Impact:** Deleting MeshState can lose attention/relation status even if Pi session custom entries exist.
- **Recommended next step:** Project attention/relation status from execution events; route relation recording through context-aware execution log services.

---

### F-09 — Branch-aware projection exists, but user-facing all-branch audit is underexposed

- **Severity:** Minor
- **Type:** Incomplete requirement
- **Location:** `src/kernel/execution-log/branch.ts`, `src/services/context.ts`, `src/registerUi.ts`
- **Expected:** Active branch by default; explicit all-branch audit supported.
- **Actual:** Log/projector APIs support `branch: "all"`, but `/pam inspect/topology/timeline/lineage` do not expose an obvious all-branch flag.
- **Impact:** Operators cannot easily audit abandoned-branch events through the UI.
- **Recommended next step:** Add `--branch all` or `--all-branches` for relevant `/pam` commands.

---

### F-10 — Tests overstate Flow IR coverage

- **Severity:** Minor
- **Type:** Quality concern
- **Location:** `test/std-loop.test.ts`, `test/hardening-invariants.test.ts`
- **Expected:** Tests should distinguish “ordinary durable events” from “Flow IR lowering.”
- **Actual:** `std-loop` says “runs iterations over durable Flow IR,” but `runRalphLikeLoop()` does not use Flow IR. Hardening test validates absence of `eval`, not validated DSL lowering.
- **Impact:** False confidence around a key invariant.
- **Recommended next step:** Rename tests or add real Flow IR/DSL lowering tests.

---

## 4. Invariant audit

| Invariant | Status |
|---|---|
| Durable execution events source of truth for ProgramRun/NodeRun/checkpoint/budget/context/observation/session binding | **Mostly yes in projection code**, but threatened by Pi adapter mismatch and MeshStore fallback. |
| Pi custom entries canonical local interactive runtime events | **Not confirmed / likely broken** due `appendEntry` vs `appendCustomEntry`. |
| Custom messages only compact summaries | **Mostly yes.** Observation summaries are explicit; UI sends compact `pam-object-projection`/status summaries. |
| Branch-aware projection active by default, all-branch audit | **API yes; UI incomplete.** |
| Mutating UI/control actions route through runtime services and append durable events | **ProgramRun controls yes. Attention/relation status partially bypasses.** |
| TUI/modal state never runtime state | **No contrary evidence found.** |
| Ralph/RLM standard behavior, not privileged runtime magic | **Layering yes; Flow IR lowering no.** |
| Generated/model-authored behavior lowers to validated IR/DSL; no arbitrary generated JS/Python | **No arbitrary eval found, but validated IR/DSL path incomplete.** |
| Public SDK/service barrels, `/pam` commands/tool names, userspace definitions, `createFlow` compatibility | **Preserved; tests pass.** |
| Test quarantine status | `docs/pam_rlm_ralph_test_quarantine.md` lists none; full suite passes. |

---

## 5. Missing-from-plan observations

Confirmed plan gaps / things worth adding:

1. **A real Pi SessionManager conformance test** for `appendCustomEntry`, `appendCustomMessageEntry`, `getBranch`, `getEntries`.
2. **Explicit “resume semantics” levels**: mark-resumed vs actual continuation.
3. **Negative Flow IR validation tests** for unknown kinds, malformed child arrays, invalid branch/map/reduce/context nodes.
4. **User-facing branch audit controls** for `/pam inspect`, `/pam timeline`, `/pam topology`, `/pam lineage`.
5. **Event-source rebuild test after deleting MeshState** for attention/relation state.
6. **Clear trust boundary docs** for TypeScript callbacks vs model-authored DSL/IR.

---

## 6. Acceptance checklist

Before considering the durable implementation complete:

- [ ] Pi adapter writes via documented `appendCustomEntry`.
- [ ] Tests prove Pi custom entries are used in interactive contexts.
- [ ] Standard Ralph/RLM behavior lowers to validated Flow IR or typed DSL, or docs clearly define callbacks as trusted-only.
- [ ] Flow IR validator rejects unknown/malformed nodes.
- [ ] Flow IR executor covers branch/map/reduce/guard/context/checkpoint/failure events.
- [ ] Budget accounting is enforced for all durable primitives.
- [ ] Resume either performs real continuation or is renamed/documented as event-only.
- [ ] Attention/relation acknowledgements are rebuildable from durable events.
- [ ] Cross-session ProgramRun reconstruction is implemented or explicitly out of MVP acceptance.
- [ ] `/pam` exposes all-branch audit.
- [ ] Full `bun test test`, `bun run selftest`, and `bun run lint:artifacts` stay green.
- [ ] Real SDK/model smoke remains skipped unless operator-approved.
