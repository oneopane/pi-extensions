# UI/UX Validation v4

## Summary

Overall v3 remediation status: **improved, but still partial**.

The implementation does materially improve the v3 state: ambient Pi execution-log scoping is now present for registered PAM tools and `/pam` commands, `createFlow()` can inherit that ambient log, Flow IR durable primitive coverage is much stronger, attention/relation projections are more event-backed, resume is clearly labeled event-only, and the documented cross-session / standard-behavior deferrals are explicit.

Remaining strict-validation concerns:

1. **Flow IR is still not the execution substrate** for `createFlow()` or standard Ralph/RLM behaviors.
2. **`createFlow()` reusable-run semantics still allow a completed ProgramRun to be reopened**, rather than preventing terminal events before future work.
3. **Resume remains explicitly event-only**, which is acceptable only as a documented deferral, not a true fix.
4. **Relation and completion-cache paths still bypass the ambient/Pi execution log** in important cases.
5. **Flow IR typecheck/policy-check is lightweight**, not a full generated-behavior safety pipeline.
6. **Attention/relation rebuildability is improved but not fully source-of-truth clean**; MeshState remains a cache/mutation path in several places.

No real SDK/model smoke was run.

---

## Method

Read primary source-of-truth docs:

- `docs/ui-ux-validation_v3.md`
- `.ralph/ui-ux-validation-v3-implementation.md`
- `docs/durable-behaviors.md`

Inspected implementation and tests, especially:

- `src/services/context.ts`
- `src/registerSupport.ts`
- `src/registerCoreTools.ts`
- `src/registerOpsTools.ts`
- `src/registerUi.ts` feedback command branches
- `src/registerUi.ts`
- `src/flow.ts`
- `src/kernel/flow-ir/nodes.ts`
- `src/kernel/flow-ir/executor.ts`
- `src/kernel/runtime/*`
- `src/kernel/execution-log/meshStoreLog.ts`
- `src/services/projections.ts`
- `src/services/actions.ts`
- `src/core/storage/runtimeRepo.ts`
- relevant tests for flow IR, flow, attention, relations, lineage, durable objects, service context, and standard loops.

Also checked working-copy status and searched for remaining direct `MeshStoreExecutionLog`, `serviceContext(store())`, Flow IR policy/typecheck, relation, attention, and standard-behavior references.

---

## Finding-by-finding validation

| ID | v4 status | Evidence | Remaining strict gap |
|---|---|---|---|
| R-01 — Pi execution-log scoping for tools/runtime paths | **Partially fixed** | `src/services/context.ts` adds ambient `AsyncLocalStorage`; `withPamToolServiceContext()` scopes registered tools and `/pam` commands; `createFlow()` inherits ambient `executionLog`; tests cover `createFlow()` writing checkpoint events into a fake Pi session. | Some paths still bypass ambient/Pi logs: `RuntimeRepo.recordRelation()` always uses `new MeshStoreExecutionLog(this.store)`, and `refreshPamCompletionCache()` reads durable refs from `MeshStoreExecutionLog` even when a Pi log exists. Real Pi smoke was not run. |
| R-02 — Flow IR executor as kernel semantic runtime | **Partially fixed** | `executeFlowProgramIR()` now uses durable runtime services for checkpoint, context, observation, session binding, budget allocation/consumption, control checks, branch events, and loop events. | It remains an integration executor, not the central runtime substrate. `createFlow()` and standard behaviors still append events directly. `call`/`send` remain callback-driven and do not inherently dispatch through the same typed invocation/runtime semantics as `createFlow()`. |
| R-03 — `createFlow()` ProgramRun terminal/resume semantics | **Partially fixed** | `FlowRuntimeImpl.startNodeRun()` emits `pam.program_run.resumed` before appending later work after a terminal event; projectors clear stale `completedAt` on resumed; tests assert resume precedes later node events. | The event log can still contain `pam.program_run.completed` followed by later work under the same ProgramRun. This is better projected, but not the stronger invariant “terminal means no later work.” |
| R-04 — Resume continuation | **Deferred explicitly** | UI action label is `Mark resumed (event-only)`; action metadata includes `resumeSemantics: control-state-only`; `FlowRuntime.resume()` writes `continuesExecution: false`; `docs/durable-behaviors.md` documents this. | No true stack/frontier reconstruction or Ralph/RLM continuation entrypoint exists. This is a documented deferral, not a fix. |
| R-05 — Attention/relation rebuildability from durable events | **Partially fixed** | `pam.attention.created` exists; `deriveAttentionItems()` writes and projects `pam.attention.*`; attention projection can rebuild after cache deletion. Relation projections merge `pam.relation.recorded` with MeshState and derived relations; lineage rebuilds from durable relation events in MeshStore-backed tests. | Attention actions still mutate `state.attentionItems`; action enablement reads MeshState first. `RuntimeRepo.recordRelation()` still mutates `state.relations` and appends durable relation events only to MeshStore, not the ambient Pi log, so Pi-session-only views can miss event-only relation rebuilds if cache is gone. |
| R-06 — Cross-session ProgramRun stitching | **Deferred explicitly** | `docs/durable-behaviors.md` states cross-session stitching is outside this MVP; session binding events record metadata and projectors expose bindings. | No multi-session JSONL scanner/reconciler or true coordinator/worker/reviewer/tester stitching exists. |
| R-07 — Generated behavior safety/typecheck/policy | **Partially fixed** | `typecheckFlowProgramIR()` and `policyCheckFlowProgramIR()` exist; executor rejects invalid IR/policy before execution; tests cover output-schema failure, denied targets, fresh-session denial, node/fanout/loop policy bounds. Docs mark standard callbacks trusted-only. | Typecheck is lightweight and mostly static-final-value based; dynamic call/sequence outputs are not strongly typechecked against output schemas. RLM remains trusted TypeScript callback-based; model-authored typed step DSL is deferred. |
| R-08 — Underused event families | **Fixed for named v3 cases** | `pam.branch.evaluated` is emitted by Flow IR branch nodes; Flow IR loops, `createFlow().loop()`, and standard loops emit `pam.loop.iteration_started/completed`; durable projectors timeline these events. | No major remaining gap for the specific v3 branch/loop event-family complaint. |
| R-09 — Missing planned standard behaviors | **Deferred explicitly** | `docs/durable-behaviors.md` explicitly says `pam.std.rlm.mapReduceContext`, `pam.std.review.implementWithReview`, and `pam.std.debug.investigateFailure` are outside the MVP/export surface. `src/std/index.ts` still exports only current loop/RLM helpers. | Behaviors remain unimplemented. This is a documented deferral, not a fix. |

---

## Acceptance checklist status

| Checklist item | v4 status |
|---|---|
| Pi custom entries are used by `/pam`, tools, and interactive `createFlow()` paths. | **Partial.** Main wrappers and ambient inheritance are present; relation/completion-cache and some runtime-store paths still use MeshStore directly. |
| `createFlow()` and standard Ralph/RLM behaviors lower to Flow IR or a typed DSL, or are explicitly trusted-only APIs. | **Partial / deferred.** Standard behaviors are documented as trusted callbacks; `createFlow()` is still its own direct-event runtime, not Flow IR-lowered. |
| Flow IR checkpoint/context/observe/call/send integrate runtime services and durable events. | **Partial.** Durable services are wired, but call/send are callback stubs rather than full typed invocation/runtime semantics. |
| Flow IR has validation + typecheck + policy-check coverage. | **Partial.** Coverage exists but is lightweight. |
| ProgramRun lifecycle cannot be terminal while later nodes append under the same run. | **Partial.** Reopen/resume event mitigates stale projections, but earlier terminal events remain in the same run history. |
| Resume can reconstruct and continue from checkpoint/frontier, or UI labels it event-only. | **Pass as documented deferral.** UI/docs/metadata label event-only semantics. |
| Budget enforcement covers calls, loop iterations, depth, fanout, parallelism, context bytes, runtime, observations, and tool calls. | **Partial.** Calls/loop/parallel/context/observation coverage improved; runtime wall-clock/tool-call dimensions are incomplete, and Flow IR loop budget appears to double-count loop nodes plus iterations. |
| Attention and relation state rebuild from durable events. | **Partial.** Attention and lineage are more event-backed; MeshState and MeshStore-only relation paths remain. |
| Cross-session ProgramRun stitching works or is explicitly outside MVP. | **Pass as explicit deferral.** |
| Missing standard behaviors are implemented or clearly deferred. | **Pass as explicit deferral.** |
| Full tests, selftest, artifact lint remain green. | **Pass.** See command results below. |
| Real SDK/model smoke remains skipped unless operator-approved. | **Pass/skipped.** No approval was given. |

---

## New regressions or inconsistencies

1. **`/pam audit live` appears broken.** `src/registerUi.ts` calls `showRunService(...)` inside `handleAudit()` but does not import `showRunService`. This path is not covered by current tests and will likely throw a `ReferenceError` when used.
2. **Completion cache ignores ambient/Pi durable logs.** `src/ui/completions.ts` reads durable objects using `new MeshStoreExecutionLog(ctx.store)` instead of `executionLogForContext(ctx)`, so Pi-session-only ProgramRuns/NodeRuns can be absent from completions.
3. **Relation events are not ambient/Pi-scoped.** `RuntimeRepo.recordRelation()` always appends `pam.relation.recorded` to MeshStore. If UI context reads from Pi custom entries and `state.relations` is cleared, event-only relation rebuild can fail in real Pi contexts despite passing MeshStore tests.
4. **Flow IR loop budget likely double-counts.** `executeNode()` consumes `budgetDeltaFor(loop)` before loop execution, and then also consumes `{ loopIterations: 1 }` for each iteration. This can prematurely exhaust loop budgets.
5. **Flow IR typecheck language overclaims if described as full schema validation.** Current typecheck checks static `final` node values against `outputSchema`; it does not strongly validate dynamic callback outputs or dataflow types.

---

## Verification commands and results

- `bun test test` — **passed**: 173 pass, 0 fail.
- `bun run selftest` — **passed**: output reported `{ "ok": true, ... }`.
- `bun run lint:artifacts` — **passed**: `{ "ok": true, "checked": 0, "results": [] }`.
- `bun run smoke:real-sdk-events` — **skipped**; no explicit approval was given.

---

## Remaining recommended next steps

1. Fix the missing `showRunService` import or remove/cover `/pam audit live`.
2. Replace direct `MeshStoreExecutionLog` use in completion/relation paths with `executionLogForContext(ctx)` or a context-aware repo/service layer.
3. Decide whether `createFlow()` ProgramRuns are reopenable sessions or immutable runs; if immutable, stop appending later work under completed ProgramRuns.
4. Correct Flow IR loop budget accounting and add a regression test for exact loop-budget consumption.
5. Expand Flow IR type/dataflow checking if it is intended to be a generated/model-authored behavior safety boundary.
6. Keep documented deferrals explicit until implemented: true checkpoint continuation, cross-session stitching, typed RLM/model-authored DSL, and missing planned standard behaviors.
