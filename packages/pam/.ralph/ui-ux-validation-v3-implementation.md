# UI/UX Validation v3 Implementation

Implement all remaining findings and acceptance criteria from `docs/ui-ux-validation_v3.md`.

## Goals
- Make Pi custom entries canonical for `/pam`, tool execution, and interactive `createFlow()` paths.
- Move `createFlow()` and standard Ralph/RLM behavior execution toward Flow IR or an explicitly typed/trusted DSL with durable semantics.
- Complete Flow IR durable primitive integration for checkpoint, context, observe, call, send, budgets, policy, sessions, and observations.
- Fix ProgramRun lifecycle semantics so terminal events cannot precede later work in the same run.
- Clarify or implement checkpoint resume continuation semantics.
- Make attention and relation projections rebuildable from durable events.
- Implement or explicitly scope cross-session ProgramRun stitching.
- Add missing validation/typecheck/policy coverage and keep tests/selftest/artifact lint green.

## Checklist
- [x] Read and map `docs/ui-ux-validation_v3.md` findings R-01 through R-09 to code locations.
- [x] Audit current working copy and active jj state before editing.
- [x] R-01: ensure Pi session execution log/custom entries are used by `/pam`, tools, and interactive `createFlow()` paths where Pi context exists.
- [x] R-02/R-04: route Flow IR checkpoint/context/observe/call/send through durable runtime services where available.
- [x] R-02/R-05: integrate Flow IR executor with budget, policy, session, context, and observation semantics.
- [x] R-03: define and implement ProgramRun lifecycle/finalization semantics for reusable `FlowRuntime` vs one-shot runs.
- [x] R-04: implement true resume continuation or rename/label current resume as event-only/control-state resume.
- [x] R-05: make attention state project primarily from `pam.attention.*` events and MeshState cache-only.
- [x] R-05: make relation state project primarily from durable relation events and MeshState cache-only.
- [x] R-06: implement cross-session stitching/indexing or explicitly mark it outside MVP in docs and UI semantics.
- [x] R-07: add Flow IR validation, typecheck, and policy-check coverage for generated/model-authored behaviors; keep trusted-only APIs explicit if needed.
- [x] R-08: emit/project underused event families such as `pam.branch.evaluated` and loop iteration events, or mark them deferred.
- [x] R-09: implement missing standard behaviors or clearly defer them in docs and exported APIs.
- [x] Update docs to reflect implemented behavior and any explicit deferrals.
- [x] Add/adjust tests for each changed invariant and regression.
- [x] Run targeted tests for changed areas.
- [x] Run `bun test test`.
- [x] Run `bun run selftest`.
- [x] Run `bun run lint:artifacts`.
- [x] Keep real SDK/model smoke skipped unless operator explicitly approves.

## Verification
- Initial source document read: `docs/ui-ux-validation_v3.md`.
- Setup command: `mkdir -p .ralph && ls .ralph`.
- Task file created: `.ralph/ui-ux-validation-v3-implementation.md`.
- Iteration 1 audit: `jj status` showed existing dirty implementation files plus this new `.ralph` task; active working copy `nuuyzlvy`, parent `molnklwl`.
- Iteration 1 mapping: `rg -n "appendCustomEntry|serviceContextForPi|serviceContext\\(|createFlow\\(|MeshStoreExecutionLog|resumeProgramRunFromCheckpoint|deriveAttentionItems|projectAttentionItem|recordRelation|pam\\.branch\\.evaluated|pam\\.loop\\.iteration|mapReduceContext|implementWithReview|investigateFailure" src test docs` located primary code targets in `src/registerCoreTools.ts`, `src/registerUi.ts`, `src/registerSupport.ts`, `src/services/context.ts`, `src/flow.ts`, `src/kernel/flow-ir/executor.ts`, `src/services/projections.ts`, `src/core/storage/runtimeRepo.ts`, and `src/std/autonomousLoop.ts`.
- Iteration 1 R-01 implementation: added ambient `ServiceContext` execution-log scoping in `src/services/context.ts`; added `withPamToolServiceContext()` in `src/registerSupport.ts`; wrapped core/ops/governance tool executions and `/pam` slash-command handlers so existing `serviceContext(store())` calls inherit Pi session logs when a Pi context is present; updated `src/flow.ts` so `createFlow({ store })` uses the ambient execution log unless an explicit `executionLog`/`piSessionLog` is provided.
- Iteration 1 R-01 tests: added `test/service-context.test.ts` covering ambient service log inheritance and `createFlow()` checkpoint events landing in a fake Pi session under tool scope.
- Iteration 1 targeted verification: `bun test test/service-context.test.ts test/execution-log.test.ts test/public-surface.test.ts` passed (13 pass, 0 fail).
- Iteration 2 Flow IR durable services: updated `src/kernel/flow-ir/executor.ts` to construct/use durable runtime services for checkpoint (`DurableRuntimeControlService`), context (`DurableSessionContextService`), observation (`DurableObservationService`), call/send session binding, runtime pause/cancel assertions, and budget allocation/consumption for calls, sends, parallel, loop iterations, context operations, and observations. Added optional executor service injection plus `budget`/`budgetLedgerId` options.
- Iteration 2 ProgramRun lifecycle: updated `src/flow.ts` so reusable `FlowRuntime` instances reopen a previously terminal run with `pam.program_run.resumed` before appending later node work, then emit a new terminal event after that work. Updated `src/kernel/runtime/projectors.ts` to clear stale `completedAt` when a run resumes.
- Iteration 2 tests: extended `test/flow-ir.test.ts` for durable checkpoint/context/observation/session/budget primitive events and IR budget enforcement; extended `test/flow.test.ts` to verify a reusable flow emits `program_run.resumed` before later node events.
- Iteration 2 targeted verification: `bun test test/flow-ir.test.ts test/flow.test.ts` passed (20 pass, 0 fail); broader targeted batch `bun test test/service-context.test.ts test/execution-log.test.ts test/public-surface.test.ts test/flow-ir.test.ts test/flow.test.ts` passed (33 pass, 0 fail).
- Iteration 3 R-05 attention: added `pam.attention.created` to known durable event families; `deriveAttentionItems()` now writes creation/auto-resolution events and rebuilds/caches attention from `pam.attention.*` events. `projectAttentionItem()` can project from durable attention events even if `state.attentionItems` is empty.
- Iteration 3 R-05 relations: relation projections now merge `pam.relation.recorded` events with the MeshState cache and derived relations, so lineage/topology can rebuild persisted semantic relation edges from durable events when the relation cache is empty. `RuntimeRepo.recordRelation()` now includes `createdAt` in the durable event payload.
- Iteration 3 R-04: operator object-action resume is explicitly labeled `Mark resumed (event-only)` and writes `resumeSemantics: control-state-only` / `continuesExecution: false` metadata. `FlowRuntime.resume()` writes the same control-state-only metadata.
- Iteration 3 R-08: Flow IR branch nodes now emit `pam.branch.evaluated`; Flow IR loops and `createFlow().loop()` emit `pam.loop.iteration_started` / `pam.loop.iteration_completed`; durable projectors include these events in ProgramRun/NodeRun timelines.
- Iteration 3 tests: added attention-cache deletion rebuild coverage, relation-cache deletion lineage rebuild coverage, event-only resume label/metadata assertion, branch/loop event assertions.
- Iteration 3 targeted verification: `bun test test/attention.test.ts test/lineage-projection.test.ts test/relation.test.ts test/execution-log.test.ts test/durable-object-projections.test.ts test/flow-ir.test.ts test/flow.test.ts` passed (39 pass, 0 fail).
- Iteration 4 R-02/R-05/R-07: added Flow IR typecheck/policy-check helpers in `src/kernel/flow-ir/nodes.ts` and wired `executeFlowProgramIR()` to reject IR failing output-schema final-value checks or policy bounds/allowlists before execution. Policy supports node kind allow/deny, target allow/deny, fresh-session denial, max node count, max loop iterations, and max parallel fanout.
- Iteration 4 R-07/F-10: renamed the misleading `test/std-loop.test.ts` case to describe trusted callback durable events rather than durable Flow IR lowering.
- Iteration 4 R-06/R-09 docs: updated `docs/durable-behaviors.md` to explicitly mark cross-session stitching outside MVP, label standard behaviors as trusted TypeScript callback APIs, and mark planned behaviors (`pam.std.rlm.mapReduceContext`, `pam.std.review.implementWithReview`, `pam.std.debug.investigateFailure`) outside the current MVP/export surface.
- Iteration 4 R-04 docs: updated `docs/durable-behaviors.md` to document `Mark resumed (event-only)` semantics.
- Iteration 4 targeted verification: `bun test test/flow-ir.test.ts test/std-loop.test.ts test/durable-object-projections.test.ts` passed (12 pass, 0 fail).
- Iteration 5 full verification: `bun test test` passed (173 pass, 0 fail).
- Iteration 5 selftest initially exposed a MeshStore replay bug from `MeshStoreExecutionLog.append()` passing `runId: undefined`, which overrode the default `runId` in `createMeshEvent()` and made replay reject `pam.execution.event` mesh records. Fixed `src/kernel/execution-log/meshStoreLog.ts` to omit `runId` when unavailable.
- Iteration 5 selftest after fix: `bun run selftest` passed (`ok: true`).
- Iteration 5 artifact lint: `bun run lint:artifacts` passed (`ok: true`, checked 0).
- Iteration 5 regression check after selftest fix: `bun test test/execution-log.test.ts test/service-context.test.ts` passed (7 pass, 0 fail).
- Real SDK/model smoke remained skipped; no operator approval was given.

## Notes
- This loop is intentionally broad and may require multiple passes.
- Preserve public API compatibility for SDK/service barrels, `/pam` commands, `createFlow()`, and userspace definitions.
- Record commands, test outputs, decisions, and blockers here each iteration.
- Real SDK/model smoke must remain skipped unless the operator approves it.
- Initial likely first implementation target: R-01 session-aware `ServiceContext`/tool execution factory, because many `registerCoreTools`/`registerOpsTools` handlers still call `serviceContext(store())` and `createFlow({ store })` without Pi execution log injection.
- R-01 implemented via ambient async context rather than mass-changing every handler, preserving public service signatures while making tool/command runtime code session-aware.
- R-02/R-05 still needs a dedicated policy/typecheck pass; Flow IR now has budgets/session/context/observation/control semantics, but generated behavior policy/type safety is not complete.
- R-04 intentionally resolves by labeling current resume semantics as event-only/control-state-only rather than attempting continuation in this slice.
- Final validation found and fixed a replay correctness issue in MeshStore-backed durable execution event records with no run/program causality.
