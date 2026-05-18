# PAM Durable Flow / Ralph / RLM Implementation

Implement the updated PAM architecture described in:

- `docs/pam_rlm_ralph_upgrade.md`
- `docs/pam_rlm_ralph_plan.md`
- `docs/ui-ux-design.md`
- `docs/pam_rlm_ralph_test_quarantine.md`

This loop must proceed phase by phase. At the end of every phase, perform a validation pass. Continue to the next phase only if validation passes. After successful validation of each phase, use Jujutsu (`jj`) to commit that phase before continuing.

## Goals

- Implement PAM Kernel / Core Runtime primitives for durable algebraic flows.
- Implement Pi custom-entry execution logging and branch-aware projections.
- Implement ProgramRun / NodeRun / checkpoint / budget / context / observation projections.
- Implement durable Flow IR node execution incrementally.
- Implement PAM Standard Behaviors for Ralph-like loops, recursive Ralph-like loops, and RLM workspaces.
- Implement object-centric UI projection/control surfaces over durable state.
- Preserve existing agent/userspace compatibility.
- Ensure every mutating UI/control action routes through runtime services and durable events.
- Commit each validated phase with `jj commit -m ...` before moving to the next phase.

## Global rules

- Do not skip validation gates.
- Do not continue to a later phase if current phase validation fails.
- Do not commit unvalidated changes.
- Do not use interactive Jujutsu flags.
- Prefer `jj commit -m "message" [FILESETS]...` with explicit filesets when practical.
- Before each commit, inspect `jj status` and `jj diff`.
- After each commit, record the commit/change evidence in this task file.
- UI views are projections/actions over durable state, not source of truth.
- Pi custom entries are canonical local interactive durable runtime events.
- Custom messages are only for compact model-visible summaries.
- TUI/modal state must never be treated as runtime state.
- Ralph/RLM behavior must be implemented as standard behaviors over kernel primitives, not privileged runtime magic.
- Generated/model-authored behavior must lower to validated Flow IR or typed step DSL; do not execute arbitrary generated JS/Python.

## Refactor execution strategy

This is a redesign, not a purely incremental patch series.

- Prefer coherent module replacement over one-test-at-a-time patching when old internals conflict with the new architecture.
- Preserve public APIs and documented userspace behavior; do not preserve private implementation structure for its own sake.
- Compatibility shims belong at public boundaries such as `src/sdk.ts`, `src/sdk/index.ts`, `src/services.ts`, command/tool registration, and documented agent definitions.
- Do not add compatibility shims deep inside redesigned kernel/runtime modules unless needed for a planned migration boundary.
- Avoid broad file renames or aesthetic moves during functional phases.
- Use a strangler pattern: introduce new durable runtime/projector paths, route callers through them, then delete or quarantine obsolete internals.
- Each phase should produce a working vertical slice, not just broad scaffolding.

## Test strategy and quarantine policy

Tests are classified as:

- **Contract tests**: public SDK/tool/user behavior; preserve or update only if the public contract intentionally changes.
- **Architecture tests**: new durable event/projector/runtime behavior; create or rewrite as needed.
- **Migration tests**: old behavior that should remain during transition; update to new internals.
- **Legacy tests**: tests that encode obsolete private implementation details; quarantine or delete instead of patching endlessly.

When a test is quarantined or deleted:

- record the test path in `docs/pam_rlm_ralph_test_quarantine.md`
- record why it is obsolete
- record the replacement test or planned replacement
- record the phase where coverage is restored

Do not spend more than one focused pass patching a failing legacy test. If it still fights the new architecture, quarantine it and write the correct architecture test.

## Validation tiers

Phase validation is considered passing when:

1. phase-critical targeted tests pass;
2. stable public contract tests pass, unless an explicit intentional contract change is documented;
3. any remaining full-suite failures are listed as known temporary legacy failures with quarantine/replacement notes;
4. no untriaged failures remain.

Full `bun test test` must be completely green by Phase 11 before final completion.

If more than 5 tests fail after a planned cutover, stop fixing failures one by one. Categorize failures first:

- obsolete test assumption
- public contract regression
- implementation bug
- fixture/import churn
- unrelated pre-existing failure

## Rewrite boundaries

Rewrite allowed when cleaner:

- internal flow runtime modules
- internal projector/action services
- internal UI projection views
- tests that assert obsolete private runtime shape

Protected unless explicitly decided:

- `src/sdk.ts`
- `src/sdk/index.ts`
- `src/sdk/define.ts`
- `src/sdk/schema.ts`
- `src/services.ts`
- existing userspace agent definitions
- documented CLI/tool names

## Phase cut-line rules

Before starting each phase:

- declare expected files/modules to modify
- declare tests expected to be rewritten/quarantined
- declare public APIs that must remain compatible
- declare the phase-critical validation commands

Before committing each phase:

- ensure no unrelated broad cleanup is mixed in
- commit only the phase filesets where practical
- record known quarantined tests and replacement coverage

## Standard validation gate for every phase

At the end of each phase:

1. Review changes:
   - `jj status`
   - `jj diff`
2. Run applicable validation commands:
   - `bun test test`
   - `bun run selftest`
   - `bun run lint:artifacts` when artifacts/schemas/examples are touched
   - `bun run smoke:real-sdk-events` when SDK/event behavior is touched and safe to run
   - any new targeted tests added during the phase
3. If validation fails:
   - stop phase progression unless the failures are documented temporary legacy failures allowed by the validation tiers
   - categorize failures before patching individual tests
   - fix real implementation bugs or public contract regressions
   - quarantine obsolete legacy tests only with notes and replacement coverage
   - do not commit untriaged failures
   - do not proceed to next phase unless phase validation passes
4. If validation passes:
   - update this task file with evidence
   - commit phase changes with `jj commit -m "pam: <phase summary>" [FILESETS]...`
   - record the commit/change ID or `jj log -r @-` evidence
   - then continue to the next phase

## Phase 0 — Inventory and baseline

### Checklist

- [x] Read `docs/pam_rlm_ralph_upgrade.md`.
- [x] Read `docs/pam_rlm_ralph_plan.md`.
- [x] Read `docs/ui-ux-design.md`.
- [x] Read `docs/pam_rlm_ralph_test_quarantine.md`.
- [x] Inventory current runtime/store/flow/UI modules.
- [x] Identify existing tests and validation commands.
- [x] Classify tests as contract / architecture / migration / legacy.
- [x] Create rewrite/protect module list.
- [x] Decide new module cut line: `src/kernel/**` vs `src/core/durable/**` strangler path.
- [x] Define expected phase cut lines.
- [x] Run baseline validation before code changes.
- [x] Record baseline results.
- [x] Commit Phase 0 task metadata and Ralph state ignore setup.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Additional existing smoke tests if safe
- [x] Test classification recorded
- [x] Rewrite/protect list recorded
- [x] Phase cut lines recorded
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: baseline durable flow implementation task" .ralph/pam-durable-flow-implementation.md .gitignore`

### Phase 0 inventory and cut lines

#### Current module inventory

- Runtime/store source of truth today:
  - `src/store.ts`: `MeshStore` with `state.json`, `events.jsonl`, prompt snapshots, invocation manifests, replay inputs, and instance-local update queue.
  - `src/core/storage/eventLog.ts`: legacy `MeshEvent` envelope and partial replay into `MeshState`.
  - `src/core/storage/runtimeRepo.ts`: repository-backed mutations for agents, tasks, runs, invocations, flow graphs, relations, attention, artifacts, and session binding metadata.
  - `src/core/types/runtime.ts`: legacy runtime record types (`MeshRun`, `MeshTask`, `AgentInvocation`, `FlowGraphRecord`, `AttentionItem`, manifest/replay types).
- Flow/composite execution today:
  - `src/flow.ts`: public `createFlow`/`flow` API; `call`, `chain`, `parallel`, `loop`, `thread`, `forkFrom`; persists legacy flow graph snapshots and `pam.flow.*` mesh events.
  - `src/core/runtime/invocationRunner.ts`: invocation lifecycle, policy checks, manifest creation, structured output, composite dispatch.
  - `src/core/runtime/compositeExecutor.ts`: runs typed composite agents against a flow object and validates composite output.
  - `src/core/runtime/manifest.ts` and `src/services/manifests.ts`: manifest/replay snapshot storage and replay service.
- UI/projection/action layer today:
  - `src/core/objects/*`: current object ref/action/projection relation types for legacy object types.
  - `src/services/projections.ts`, `src/services/actions.ts`, `src/services/policyTrace.ts`: object inspection, derived actions, attention, topology/timeline/lineage data services.
  - `src/ui/*` and `src/registerUi.ts`: `/pam` command dispatcher, object shell/inspect/timeline/topology/lineage/policy/manifest views, renderers, completions.
  - `src/registerCoreTools.ts`, `src/registerOpsTools.ts`, `src/registerGovernanceTools.ts`: public tool registration and compact renderers.
- Public/sdk boundaries today:
  - `src/sdk.ts`, `src/sdk/index.ts`, `src/sdk/define.ts`, `src/sdk/schema.ts`, `src/sdk/types.ts`, `src/services.ts`, `src/services/index.ts`, `src/registerUi.ts`, tool registration files.

#### Baseline validation results

- `bun test test`: PASS, 116 tests across 27 files, 0 failures.
- `bun run selftest`: PASS, JSON output included `"ok": true`.
- `bun run smoke:real-sdk-events`: SKIPPED as unsafe without explicit operator approval; script exits unless `PAM_REAL_SDK_EVENT_SMOKE=1` because it performs a real SDK/model/session call. No SDK/event behavior changed in Phase 0.

#### Test classification

- Contract tests to preserve: `test/public-surface.test.ts`, `test/typed-sdk.test.ts`, `test/registry.test.ts`, `test/policy-enforcement.test.ts`, `test/structured-output.test.ts`, `test/structured-refs.test.ts`, `test/invocation-manifest.test.ts`, `test/replay-input.test.ts`, `test/resources-discover.test.ts`, `test/session-search.test.ts`, `test/run-wizard.test.ts`.
- Architecture tests already present for object UI/projection layer: `test/object-ref.test.ts`, `test/projections.test.ts`, `test/actions.test.ts`, `test/attention.test.ts`, `test/relation.test.ts`, `test/manifest-projection.test.ts`, `test/policy-trace.test.ts`, `test/timeline-projection.test.ts`, `test/topology-projection.test.ts`, `test/lineage-projection.test.ts`, `test/renderers.test.ts`, `test/completions.test.ts`, `test/store.test.ts`.
- Migration tests to update as durable Flow IR takes over internals: `test/flow.test.ts`, `test/composite.test.ts`, `test/invocation-manifest.test.ts`, `test/replay-input.test.ts`, `test/policy-trace.test.ts`, and projection tests that currently derive from `MeshState`/legacy `FlowGraphRecord`.
- Legacy candidates, not quarantined yet: individual assertions in `test/flow.test.ts` and `test/composite.test.ts` that encode `state:flowGraphs:<id>` snapshot behavior; individual store/event-log replay assertions that depend on `MeshEvent` private shape. These remain passing and will be quarantined only if they fight the durable event-sourced architecture after replacement coverage exists.

#### Rewrite/protect list

- Protected public contracts: `src/sdk.ts`, `src/sdk/index.ts`, `src/sdk/define.ts`, `src/sdk/schema.ts`, `src/services.ts`, `src/services/index.ts`, documented `/pam` command/tool names, existing userspace agent definitions, schema helpers, and current `createFlow`/typed agent imports.
- Rewrite/strangler targets: new durable event/log/projector/runtime modules; internals of `src/flow.ts`; internals of `src/core/runtime/*`; internals of projection/action services after durable projectors exist; UI view internals when they can render durable projections.
- Compatibility shims belong at public barrels, service/tool registration, command dispatch, and documented agent definitions; avoid shims inside new kernel modules.

#### Module cut-line decision

- Use `src/kernel/**` for the new durable algebraic runtime and event/projector infrastructure.
- Keep `src/core/**` as the legacy Mesh/runtime implementation during the strangler migration.
- Route public calls from `src/flow.ts`, services, and tool/UI registration through `src/kernel/**` incrementally, then retire legacy internals where practical.
- Do not use `src/core/durable/**` for the new design; that would blur the replacement boundary and encourage deep compatibility shims.

#### Expected phase cut lines

- Phase 1 expected files/modules: `src/kernel/events/*`, `src/kernel/execution-log/*`, likely `test/execution-log.test.ts` or equivalent architecture tests, and minimal public-boundary exports only if needed. No legacy tests expected to be quarantined.
- Phase 2 expected files/modules: `src/kernel/events/projectors.ts`, `src/kernel/runtime/*` projection types/indexes, object-ref compatibility extensions, projector/index tests. Projection tests may become migration tests if they route through new projectors.
- Phase 3 expected files/modules: `src/kernel/flow-ir/*`, targeted changes in `src/flow.ts` and `src/core/runtime/invocationRunner.ts`, flow/composite migration tests. Legacy flow graph snapshot assertions may be quarantined only after NodeRun coverage exists.
- Phases 4-7 expected files/modules: kernel runtime services for checkpoints/control, budgets, sessions/context handles, observations, plus targeted architecture tests. Public APIs remain compatible.
- Phases 8A-8C expected files/modules: `src/std/**`, examples/tests for Ralph-like and RLM-like standard behaviors. No privileged runtime hooks.
- Phases 9A-9D expected files/modules: durable object ref/projection/action extensions and `src/ui/**` renderer/autocomplete polish. Mutating actions must route through runtime services/events.
- Phases 10-11 expected files/modules: examples/docs/tests/hardening; full suite must be green by Phase 11.

#### Phase 1 pre-start declaration

- Expected modifications: create `src/kernel/events/types.ts`, `src/kernel/events/schemas.ts` (or combined validation helpers), `src/kernel/execution-log/types.ts`, in-memory test backend, Pi-session custom-entry backend adapter, and branch-selection helpers. Add targeted architecture tests for append/read/replay/idempotency/branch filtering.
- Expected rewritten/quarantined tests: none in Phase 1.
- Public APIs to preserve: SDK barrels, `createFlow`, service barrels, slash/tool names, existing userspace definitions.
- Phase-critical validation commands: targeted event/log tests; `bun test test`; `bun run selftest`; `jj status`; `jj diff`.

### Verification evidence

- Phase 0 docs read and inventory recorded above.
- Baseline validation passed: `bun test test` (116 pass, 0 fail) and `bun run selftest` (`ok: true`).
- Real SDK smoke intentionally skipped as unsafe without `PAM_REAL_SDK_EVENT_SMOKE=1`.
- Review evidence before Phase 0 commit: `jj status` showed only `.ralph/pam-durable-flow-implementation.md` and `.gitignore`; generated `.ralph/*.state.json` is ignored/untracked. `jj diff` reviewed the task metadata and ignore-rule change.
- Phase 0 committed with `jj commit -m "pam: baseline durable flow implementation task" .ralph/pam-durable-flow-implementation.md .gitignore`. Evidence after commit: `jj log -r @-` reported change `qwwyvlnrvrssponxwsqqxswqmpxmvzqw`, description `pam: baseline durable flow implementation task`; `jj status` was clean. The evidence note was then squashed into the same Jujutsu change, so the stable evidence identifier is the change ID.

## Phase 1 — Execution event schema and log abstraction

### Checklist

- [x] Define PAM execution event envelope with stable event IDs and schema versions.
- [x] Define event type families for ProgramRun, NodeRun, checkpoints, budgets, contexts, observations, session binding, relations, attention, and actions.
- [x] Implement `PamExecutionLog` interface.
- [x] Implement Pi session custom-entry log backend for local interactive execution.
- [x] Implement branch-aware read/projection rules.
- [x] Add tests for append/read/replay/idempotency/branch filtering.
- [x] Preserve compatibility with existing store/runtime paths.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Targeted event/log tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add execution event log foundation" <phase filesets>`

### Verification evidence

- Implemented new durable runtime cut-line under `src/kernel/**` with event/schema helpers and execution log abstractions:
  - `src/kernel/events/types.ts`, `src/kernel/events/schemas.ts`, `src/kernel/events/index.ts`.
  - `src/kernel/execution-log/types.ts`, `memoryLog.ts`, `branch.ts`, `piSessionLog.ts`, `index.ts`.
  - `src/kernel/index.ts`.
- Added `test/execution-log.test.ts` covering required event families, append/read/filter/idempotency, active-branch vs all-branch replay, and Pi custom-entry backend behavior.
- Compatibility preserved: no existing SDK, service, tool, command, or legacy runtime paths were changed in Phase 1.
- Validation passed:
  - `bun test test/execution-log.test.ts`: PASS, 4 tests.
  - `bun test test`: PASS, 120 tests across 28 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; `src/realSdkEventSmoke.ts` requires explicit `PAM_REAL_SDK_EVENT_SMOKE=1` for an operator-approved model/session call.
- Review evidence before commit: `jj status` showed only new `src/kernel/**` files, `test/execution-log.test.ts`, and this task file; `jj diff --stat` showed 11 files changed.
- Phase 1 committed with `jj commit -m "pam: add execution event log foundation" .ralph/pam-durable-flow-implementation.md src/kernel test/execution-log.test.ts`. Evidence after commit: `jj log -r @-` reported change `rquprvtzkovusoyqtxqlysqmmrzykmkm`, description `pam: add execution event log foundation`; `jj status` was clean. This evidence note was squashed into the same Jujutsu change; stable evidence identifier is the change ID.

## Phase 2 — ProgramRun / NodeRun projections and index

### Checklist

- [x] Implement ProgramRun projector from execution events.
- [x] Implement NodeRun projector from execution events.
- [x] Implement checkpoint, budget, context handle, observation, and agent session binding projections.
- [x] Implement rebuildable index structures.
- [x] Add branch-aware index rebuild tests.
- [x] Add object ref compatibility for new projected runtime objects.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Targeted projector/index tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: project durable program and node runs" <phase filesets>`

### Verification evidence

- Implemented durable runtime projections and indexes in `src/kernel/runtime/types.ts`, `src/kernel/runtime/projectors.ts`, and `src/kernel/runtime/index.ts`.
- Added rebuildable `DurableExecutionIndex` maps for `programRunsById`, `nodeRunsById`, `nodeRunsByProgramRun`, `checkpointsByRun`, `contextHandlesByRun`, `sessionBindingsByRun`, `budgetLedgersById`, `budgetBySubtree`, `observationsById`, `objectsByRef`, and `timelineByRef`.
- Extended core object ref grammar for durable-flow objects: `programRun`, `nodeRun`, `checkpoint`, `budgetLedger`, `contextHandle`, `observation`, `agentSessionBinding`, plus future loop/workspace refs.
- Added `test/durable-projections.test.ts` for ProgramRun/NodeRun/checkpoint/budget/context/observation/session-binding projection and active-branch index rebuild behavior. Updated `test/object-ref.test.ts` for durable object refs.
- Validation passed:
  - `bun test test/durable-projections.test.ts test/object-ref.test.ts`: PASS, 7 tests.
  - `bun test test`: PASS, 122 tests across 29 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 2 did not touch SDK/model event execution and the smoke requires explicit operator approval.
- Review evidence before commit: `jj status` showed only durable runtime/object-ref projection files, tests, and this task file. `jj diff --stat` showed 9 files changed including task evidence.
- Phase 2 committed with `jj commit -m "pam: project durable program and node runs" .ralph/pam-durable-flow-implementation.md src/core/objects src/kernel test/durable-projections.test.ts test/object-ref.test.ts`. Evidence after commit: `jj log -r @-` reported change `knnomuwkusowrxqumvpwvpkztvpwnqty`, description `pam: project durable program and node runs`; `jj status` was clean. This evidence note was squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 3 pre-start declaration

- Expected modifications: introduce `src/kernel/flow-ir/*` node/program definitions and an incremental executor or adapter; route `src/flow.ts` call/chain/parallel/loop paths to emit durable ProgramRun/NodeRun events while preserving existing `createFlow` behavior and legacy flow graph snapshots during migration.
- Expected rewritten/quarantined tests: none planned at Phase 3 start. `test/flow.test.ts` and `test/composite.test.ts` are migration tests; only legacy assertions about private `FlowGraphRecord` shape should be quarantined if they fight durable NodeRun coverage.
- Public APIs to preserve: `createFlow`, `flow.call`, `chain`, `parallel`, `loop`, typed composite agent definitions, SDK barrels, service barrels, slash/tool names.
- Phase-critical validation commands: new/updated Flow IR targeted tests; existing `test/flow.test.ts` and `test/composite.test.ts`; `bun test test`; `bun run selftest`; `bun run smoke:real-sdk-events` only if SDK/model event behavior is changed and explicitly safe.

## Phase 3 — Durable Flow IR nodes

### Checklist

- [x] Define durable Flow IR node types.
- [x] Emit node started/completed/failed events for call/send/sequence/parallel/map/reduce/branch/loop/guard/context/observe/checkpoint/final where implemented.
- [x] Link CallNode/SendNode to existing invocations/manifests/artifacts.
- [x] Preserve existing flow.call behavior.
- [x] Add tests for existing flows producing NodeRun projections.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Flow IR targeted tests
- [x] `bun run smoke:real-sdk-events` if SDK event behavior changed and safe
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: persist durable flow ir node runs" <phase filesets>`

### Verification evidence

- Defined durable Flow IR node/program types and validation helper in `src/kernel/flow-ir/nodes.ts` with kernel exports.
- Added `MeshStoreExecutionLog` in `src/kernel/execution-log/meshStoreLog.ts` as a non-Pi/test fallback backend that stores PAM execution events inside legacy `MeshStore` events without changing public runtime/store APIs.
- Routed existing `src/flow.ts` paths through durable event emission while preserving legacy behavior:
  - `flow.call` emits durable `pam.program_run.started` and call `pam.flow.node_started/completed/failed` events.
  - `chain` emits `sequence.step` node runs while preserving graph snapshots.
  - `parallel` emits `parallel.call` node runs while preserving settled/race/quorum behavior.
  - `loop` emits `loop.iteration` node runs while preserving loop history/exhaustion behavior.
  - call node completion links to invocation/run/task/manifest metadata where available.
- Added `test/flow.test.ts` coverage proving existing `flow.call` produces durable ProgramRun/NodeRun projections through `MeshStoreExecutionLog` and `buildDurableExecutionIndex`.
- Validation passed:
  - `bun test test/flow.test.ts test/durable-projections.test.ts`: PASS, 13 tests.
  - `bun test test`: PASS, 123 tests across 29 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - `bun run smoke:real-sdk-events`: SKIPPED as unsafe without `PAM_REAL_SDK_EVENT_SMOKE=1`; Phase 3 changed flow event logging but targeted coverage used fake SDK dispatch.
- Review evidence before commit: `jj status` showed only `src/flow.ts`, kernel execution-log/flow-ir exports, `test/flow.test.ts`, and this task file. `jj diff --stat` showed 8 files changed including task evidence.
- Phase 3 committed with `jj commit -m "pam: persist durable flow ir node runs" .ralph/pam-durable-flow-implementation.md src/flow.ts src/kernel test/flow.test.ts`. Evidence after commit: `jj log -r @-` reported change `nrpzosvyppqsztymxpokyttrvmpzroyw`, description `pam: persist durable flow ir node runs`; `jj status` was clean. This evidence note was squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 4 pre-start declaration

- Expected modifications: kernel runtime control types/services for checkpoint creation and pause/resume/cancel events; flow runtime safe-boundary checks; subtree cancellation projection/service helpers. Likely files: `src/kernel/runtime/control.ts` (or similar), `src/flow.ts`, targeted tests.
- Expected rewritten/quarantined tests: none planned. Existing cancellation tests remain migration coverage and must keep passing.
- Public APIs to preserve: `createFlow`, current cancellation best-effort behavior, SDK/service/tool/command barrels.
- Phase-critical validation commands: checkpoint/control targeted tests; existing `test/flow.test.ts`; `bun test test`; `bun run selftest`.

## Phase 4 — Checkpoint, pause/resume/cancel, and subtree control

### Checklist

- [x] Implement explicit checkpoint event creation.
- [x] Implement pause/resume/cancel runtime state transitions.
- [x] Ensure runtime honors durable pause/cancel state at safe boundaries.
- [x] Implement subtree cancellation for nested ProgramRuns/NodeRuns.
- [x] Add tests for checkpoint/resume boundaries and cancellation.
- [x] Ensure no arbitrary JS stack resume is attempted.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Checkpoint/control targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add checkpoint and flow control events" <phase filesets>`

### Verification evidence

- Implemented runtime-backed durable control services in `src/kernel/runtime/control.ts` and exported them through `src/kernel/runtime/index.ts` / `src/kernel/index.ts`.
- Added explicit checkpoint creation and pause/resume/cancel transition append helpers over `PamExecutionLog`; no arbitrary JS stack resume is attempted — `resume` only appends durable state, and flow execution resumes only by reaching later safe boundaries/new calls.
- Added subtree cancellation over projected ProgramRun/NodeRun indexes. It appends `pam.program_run.cancelled` for descendant ProgramRuns and `pam.flow.node_failed` with `status: "cancelled"` for running descendant NodeRuns.
- Updated durable NodeRun projection to project cancelled node failures as `status: "cancelled"` and to avoid treating late resume/pause as reviving a cancelled ProgramRun.
- Routed `src/flow.ts` through `DurableRuntimeControlService` for `checkpoint`, `pause`, `resume`, and `cancel`, and added safe-boundary checks before durable node starts while preserving existing best-effort active-call cancellation semantics.
- Added `test/durable-control.test.ts` for checkpoint/projection transitions and subtree cancellation. Updated `test/flow.test.ts` with checkpoint + pause/resume safe-boundary coverage.
- Validation passed:
  - `bun test test/durable-control.test.ts test/flow.test.ts`: PASS, 14 tests.
  - `bun test test`: PASS, 126 tests across 30 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 4 did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/flow.ts`, `src/kernel/runtime/control.ts`, `src/kernel/runtime/index.ts`, `src/kernel/runtime/projectors.ts`, `test/durable-control.test.ts`, `test/flow.test.ts`, and this task file. `jj diff --stat` showed 7 files changed including task evidence.
- Phase 4 committed with `jj commit -m "pam: add checkpoint and flow control events" .ralph/pam-durable-flow-implementation.md src/flow.ts src/kernel/runtime/control.ts src/kernel/runtime/index.ts src/kernel/runtime/projectors.ts test/durable-control.test.ts test/flow.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `zmkqmxqnsktsvursnupskysxrrskwmyx`, description `pam: add checkpoint and flow control events`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 5 pre-start declaration

- Expected modifications: durable budget runtime/service helpers for allocation and consumption; projector enrichment for ledger thresholds/exhaustion; integration points in `src/flow.ts` and/or invocation policy surfaces where primitive cost/usage is available; targeted attention generation for budget exhaustion or near-exhaustion if a projection hook exists.
- Expected rewritten/quarantined tests: none planned. Existing policy-enforcement tests remain contract coverage and must keep passing.
- Public APIs to preserve: typed SDK barrels, `createFlow`/flow control additions, policy/tool names, and existing policy-enforcement behavior.
- Phase-critical validation commands: budget/policy targeted tests; existing `test/policy-enforcement.test.ts` and `test/flow.test.ts`; `bun test test`; `bun run selftest`; real SDK smoke only if SDK/model execution behavior changes and is explicitly safe.

## Phase 5 — Budget ledger and policy integration

### Checklist

- [x] Implement budget event schema and ledger projection.
- [x] Track budget deltas per primitive where available.
- [x] Propagate scoped budgets to child ProgramRuns/NodeRuns.
- [x] Integrate budget exhaustion with policy/runtime blocking.
- [x] Add budget-by-subtree projection.
- [x] Add attention item generation for budget exhaustion/nearly exhausted.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Budget/policy targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add durable budget ledger" <phase filesets>`

### Verification evidence

- Implemented `DurableBudgetService`, `DurableBudgetExceededError`, budget allocation/consumption helpers, usage normalization, and budget attention derivation in `src/kernel/runtime/budget.ts` with kernel exports.
- Enriched `BudgetLedgerProjection` with scope, parent ledger, remaining, percent-used, status, threshold, exhausted and near-exhausted keys. Projector now computes per-ledger status and `budgetBySubtree` aggregates across descendant ProgramRuns/NodeRuns.
- Integrated flow runtime budgets through additive `createFlow({ budget, budgetLedgerId })` options. `call` nodes consume `calls: 1` at safe boundaries before invocation, record SDK usage deltas when available, and return a `blocked` flow result on budget exhaustion without dispatching a child invocation.
- Added budget attention candidates and bridged them into existing attention derivation/projections for exhausted or near-exhausted durable budget ledgers.
- Extended attention item kind union with `budget-near-exhausted` and `budget-exhausted`.
- Added `test/durable-budget.test.ts` covering allocation/consumption/projection thresholds, runtime blocking, usage normalization, budget-by-subtree aggregation, and attention generation. Updated `test/flow.test.ts` with budget-safe-boundary blocking coverage.
- Validation passed:
  - `bun test test/durable-budget.test.ts test/durable-projections.test.ts test/flow.test.ts test/policy-enforcement.test.ts`: PASS, 23 tests.
  - `bun test test/flow.test.ts test/durable-budget.test.ts test/durable-projections.test.ts test/attention.test.ts`: PASS, 24 tests.
  - `bun test test`: PASS, 131 tests across 31 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 5 used fake SDK/architecture coverage and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/core/types/runtime.ts`, `src/flow.ts`, `src/kernel/runtime/budget.ts`, `src/kernel/runtime/index.ts`, `src/kernel/runtime/projectors.ts`, `src/kernel/runtime/types.ts`, `src/services/projections.ts`, `test/durable-budget.test.ts`, `test/flow.test.ts`, and this task file. `jj diff --stat` showed 10 files changed including task evidence.
- Phase 5 committed with `jj commit -m "pam: add durable budget ledger" .ralph/pam-durable-flow-implementation.md src/core/types/runtime.ts src/flow.ts src/kernel/runtime/budget.ts src/kernel/runtime/index.ts src/kernel/runtime/projectors.ts src/kernel/runtime/types.ts src/services/projections.ts test/durable-budget.test.ts test/flow.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `vttzuvmnqvosknptwsrsqxsnnnrylltp`, description `pam: add durable budget ledger`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 6 pre-start declaration

- Expected modifications: kernel runtime session/context service helpers for `pam.agent_session.selected` and `pam.context_handle.*` events; metadata support for fresh/continue/fork/auto session modes; context handle operations for search/slice/chunk/peek; budget integration for context reads; possibly flow/invocation session selection event emission where safe.
- Expected rewritten/quarantined tests: none planned. Existing `test/session-search.test.ts`, `test/invocation-manifest.test.ts`, and projection tests remain contract/migration coverage and must keep passing.
- Public APIs to preserve: SDK barrels, `pam_session_search`/`pam_session_excerpt` tool behavior, current agent session binding records, `createFlow`, policy/tool names, and existing userspace definitions.
- Phase-critical validation commands: new session/context targeted tests; existing `test/session-search.test.ts`, `test/flow.test.ts`, and `test/invocation-manifest.test.ts`; `bun test test`; `bun run selftest`.

## Phase 6 — Session binding and context handles

### Checklist

- [x] Implement agent session binding events and projection.
- [x] Support fresh/continue/fork/auto mode metadata.
- [x] Make RLM child calls default to fresh sessions/contexts in standard behavior design.
- [x] Implement ContextHandle object model.
- [x] Implement context search/slice/chunk/peek events and projections.
- [x] Ensure context operations are budgeted/logged.
- [x] Keep session mutation actions disabled unless safe metadata exists.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Session/context targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add session binding and context handles" <phase filesets>`

### Verification evidence

- Implemented `DurableSessionContextService` in `src/kernel/runtime/sessionContext.ts` with durable append helpers for `pam.agent_session.selected`, context handle creation, and context search/slice/chunk/peek operations.
- Added `pam.context_handle.peeked` to the stable event family and exported session/context helpers through the kernel runtime index.
- Extended context/session projections with operation result refs, chunks, metadata, forked session provenance, session path/file compatibility, context timelines, and session-binding object timelines.
- Integrated flow calls with durable agent session selection events after SDK-backed invocation results, preserving existing session records and public flow behavior.
- Added `defaultRlmChildSessionSelection()` as the standard-behavior default for future RLM child calls: fresh sessions/contexts by default rather than active-session mutation.
- Context operations now append operation events and budget context reads/bytes via durable budget events. No session mutation action was added; existing session actions remain read/show-path only unless safe metadata exists.
- Added `test/session-context.test.ts` covering fresh/continue/fork/auto session modes, RLM fresh-child default, context create/search/slice/chunk/peek projections, and budgeted context reads. Updated `test/flow.test.ts` to assert flow calls produce session binding projections.
- Validation passed:
  - `bun test test/session-context.test.ts test/durable-projections.test.ts test/flow.test.ts test/session-search.test.ts test/invocation-manifest.test.ts`: PASS, 28 tests.
  - `bun test test/session-context.test.ts`: PASS, 2 tests after the RLM default helper addition.
  - `bun test test`: PASS, 133 tests across 32 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 6 used fake SDK/architecture coverage and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/flow.ts`, `src/kernel/events/types.ts`, `src/kernel/runtime/index.ts`, `src/kernel/runtime/projectors.ts`, `src/kernel/runtime/sessionContext.ts`, `src/kernel/runtime/types.ts`, `test/flow.test.ts`, `test/session-context.test.ts`, and this task file. `jj diff --stat` showed 9 files changed including task evidence.
- Phase 6 committed with `jj commit -m "pam: add session binding and context handles" .ralph/pam-durable-flow-implementation.md src/flow.ts src/kernel/events/types.ts src/kernel/runtime/index.ts src/kernel/runtime/projectors.ts src/kernel/runtime/sessionContext.ts src/kernel/runtime/types.ts test/flow.test.ts test/session-context.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `rwuxtslzsxptzwyvuzkkpmoqpqzwmwmn`, description `pam: add session binding and context handles`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 7 pre-start declaration

- Expected modifications: observation envelope helpers/services for `pam.observation.created`, projector enrichment for compact vs expanded observation data, optional custom-message summary helper for model-visible summaries, and tests for raw output refs vs summaries. Likely files: `src/kernel/runtime/observation.ts`, projection types/projectors, possibly renderers/services when compact display is needed.
- Expected rewritten/quarantined tests: none planned. Existing durable projection and renderer tests remain architecture/migration coverage and must keep passing.
- Public APIs to preserve: SDK barrels, flow API, service/tool names, existing observation event type, and current artifact/context ref behavior.
- Phase-critical validation commands: observation targeted tests; existing `test/durable-projections.test.ts`, `test/renderers.test.ts`, and `test/flow.test.ts`; `bun test test`; `bun run selftest`.

## Phase 7 — Observation envelopes

### Checklist

- [x] Define ObservationEnvelope schema.
- [x] Store observation metadata as custom entries/events.
- [x] Store model-visible summaries as custom messages only when needed.
- [x] Store raw outputs as artifacts/context refs.
- [x] Add compact/expanded projection/rendering support.
- [x] Add tests for observation compaction and context cleanliness.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] Observation targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add observation envelopes" <phase filesets>`

### Verification evidence

- Implemented `DurableObservationService` and observation envelope helpers in `src/kernel/runtime/observation.ts`, exported through the kernel runtime index.
- Observation payloads are metadata/ref envelopes: summaries, model-visible summaries, refs, artifact refs, context refs, raw output refs, child invocation IDs, omitted bytes, confidence, cost delta, and metadata. Raw output bodies are intentionally not part of the durable observation payload.
- Added `modelVisibleObservationMessage()` so compact model-visible custom messages are produced only when `modelVisibleSummary` is explicitly present; otherwise observations remain durable custom-entry/event metadata only.
- Extended `ObservationEnvelopeProjection` with `modelVisibleSummary`, `artifactRefs`, `contextRefs`, and `rawOutputRefs`; projector now normalizes refs, indexes observation objects, and adds observation/program timelines.
- Added compact/expanded observation rendering helpers (`renderObservationCompact`, `renderObservationExpanded`) for later UI/object projection integration.
- Added `test/observation.test.ts` covering metadata-only observation storage, raw-output refs, explicit model-visible summary messages, compact/expanded rendering, and payload normalization without raw output fields. Updated `test/durable-projections.test.ts` for raw output refs.
- Validation passed:
  - `bun test test/observation.test.ts test/durable-projections.test.ts test/renderers.test.ts test/flow.test.ts`: PASS, 23 tests.
  - `bun test test`: PASS, 137 tests across 33 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 7 did not change real SDK/model execution behavior and used architecture coverage.
- Review evidence before commit: `jj status` showed only `src/kernel/runtime/index.ts`, `src/kernel/runtime/observation.ts`, `src/kernel/runtime/projectors.ts`, `src/kernel/runtime/types.ts`, `test/durable-projections.test.ts`, `test/observation.test.ts`, and this task file. `jj diff --stat` showed 7 files changed including task evidence.
- Phase 7 committed with `jj commit -m "pam: add observation envelopes" .ralph/pam-durable-flow-implementation.md src/kernel/runtime/index.ts src/kernel/runtime/observation.ts src/kernel/runtime/projectors.ts src/kernel/runtime/types.ts test/durable-projections.test.ts test/observation.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `uumyslmrvlszxlrumypposzrkvnmypor`, description `pam: add observation envelopes`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 8A pre-start declaration

- Expected modifications: create a standard behavior namespace, likely `src/std/**`, implementing a Ralph-like loop behavior over existing durable runtime primitives (ProgramRun/NodeRun events, checkpoints, observations, budgets, and control service). Add task/checklist artifact representation as refs/metadata rather than UI state.
- Expected rewritten/quarantined tests: none planned. Existing `test/flow.test.ts`, durable runtime tests, and public SDK tests must remain green.
- Public APIs to preserve: SDK barrels, `createFlow`, service/tool names, and current userspace agent definitions. Any standard behavior export should be additive.
- Phase-critical validation commands: standard loop targeted tests; existing durable control/budget/observation tests; `bun test test`; `bun run selftest`.

## Phase 8A — Standard behavior foundation and Ralph-like loop

### Checklist

- [x] Create standard behavior module namespace.
- [x] Implement one Ralph-like autonomous loop behavior over Flow IR.
- [x] Support iteration checkpointing, reflection cadence, completion guard, and task/checklist artifact.
- [x] Support pause/resume/cancel/status at checkpoint boundaries.
- [x] Add targeted tests for checkpoint-per-iteration behavior.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Standard loop targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add standard autonomous loop behavior" <phase filesets>`

### Verification evidence

- Created additive standard behavior namespace `src/std/**` with `src/std/autonomousLoop.ts` and `src/std/index.ts`.
- Implemented `runRalphLikeLoop()` as a Ralph-like autonomous loop over durable kernel primitives: ProgramRun events, `std.ralph.iteration` / `std.ralph.reflection` NodeRun events, checkpoint creation, observation envelopes, budget consumption, and runtime control status checks.
- The behavior accepts typed host callbacks (`step`, optional `reflect`, optional `shouldComplete`) rather than generated arbitrary JS/Python. Generated/model-authored behavior can later lower into this typed step boundary instead of privileged runtime magic.
- Supports task/checklist artifact metadata via durable checkpoint metadata and ProgramRun input/output; no TUI/modal state is used as runtime state.
- Supports checkpoint-per-iteration, reflection cadence, completion guard, loop exhaustion, and pause/cancel/status at checkpoint boundaries via `DurableRuntimeControlService`. Added `createRalphLikeLoopController()` for runtime-backed pause/resume/cancel/status actions.
- Exported standard loop helpers additively through `src/sdk/index.ts` while preserving existing SDK exports.
- Added `test/std-loop.test.ts` covering checkpoint-per-iteration behavior, observations/reflection, budgeted loop iterations, completion guard, pause/cancel boundaries, and additive SDK export surface.
- Validation passed:
  - `bun test test/std-loop.test.ts test/durable-control.test.ts test/durable-budget.test.ts test/observation.test.ts`: PASS, 13 tests.
  - `bun test test`: PASS, 140 tests across 34 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 8A added standard behavior code over in-memory/log primitives and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/sdk/index.ts`, `src/std/autonomousLoop.ts`, `src/std/index.ts`, `test/std-loop.test.ts`, and this task file. `jj diff --stat` showed 5 files changed including task evidence.
- Phase 8A committed with `jj commit -m "pam: add standard autonomous loop behavior" .ralph/pam-durable-flow-implementation.md src/sdk/index.ts src/std/autonomousLoop.ts src/std/index.ts test/std-loop.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `mouxzvzuysovxozprpurrnmvmxuroqwp`, description `pam: add standard autonomous loop behavior`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 8B pre-start declaration

- Expected modifications: extend `src/std/**` with recursive loop helpers that allow a parent Ralph-like loop to spawn child ProgramRun/LoopRun instances over the same durable log, inherit scoped budgets, reduce child observations into parent state, and expose subtree pause/cancel semantics through existing control services.
- Expected rewritten/quarantined tests: none planned. Existing `test/std-loop.test.ts`, durable control/budget/observation tests, and public SDK tests must remain green.
- Public APIs to preserve: SDK barrels and standard loop exports from Phase 8A; any recursive behavior export should be additive.
- Phase-critical validation commands: recursive loop targeted tests; existing standard loop/durable control/budget/observation tests; `bun test test`; `bun run selftest`.

## Phase 8B — Recursive Ralph-like loops

### Checklist

- [x] Allow a parent loop to spawn child ProgramRun/LoopRun instances.
- [x] Propagate inherited scoped budgets.
- [x] Reduce child observations into parent loop state.
- [x] Support pause/cancel subtree semantics.
- [x] Create attention for stalled/failed child loops.
- [x] Add targeted recursive loop tests.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Recursive loop targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add recursive loop behavior" <phase filesets>`

### Verification evidence

- Extended `runRalphLikeLoop()` with additive parent ProgramRun and parent budget-ledger metadata so standard child loops project as durable child ProgramRuns and inherit scoped budgets without changing existing Phase 8A callers.
- Added `src/std/recursiveLoop.ts` with recursive standard behavior helpers:
  - `spawnRecursiveRalphChildLoop()` runs a child Ralph-like loop over the same durable log with `parentProgramRunId`, inherited budget allocation, and parent reduction observation.
  - `reduceChildLoopObservations()` reduces child observation summaries/refs into parent-consumable state.
  - `cancelRecursiveLoopSubtree()` routes subtree cancellation through `DurableRuntimeControlService.cancelSubtree()`.
  - `deriveRecursiveLoopAttentionCandidates()` creates attention candidates for failed or stalled child loops from durable projections.
- Updated ProgramRun projector semantics so parent ProgramRun IDs are filled when a started event arrives after placeholder budget/observation events, and cancellation remains terminal against later completion events.
- Exported recursive standard behavior helpers additively through `src/std/index.ts` and `src/sdk/index.ts`.
- Added `test/recursive-loop.test.ts` covering child ProgramRun spawning, inherited budget ledger propagation, child-observation reduction into parent observations/state, subtree cancellation for paused child loops, failed-child attention candidates, and SDK export availability.
- Validation passed:
  - `bun test test/recursive-loop.test.ts test/std-loop.test.ts test/durable-control.test.ts`: PASS, 8 tests.
  - `bun test test`: PASS, 143 tests across 35 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 8B added standard behavior code over durable logs/projections and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/kernel/runtime/projectors.ts`, `src/sdk/index.ts`, `src/std/autonomousLoop.ts`, `src/std/index.ts`, `src/std/recursiveLoop.ts`, `test/recursive-loop.test.ts`, and this task file. `jj diff --stat` showed 7 files changed including task evidence.
- Phase 8B committed with `jj commit -m "pam: add recursive loop behavior" .ralph/pam-durable-flow-implementation.md src/kernel/runtime/projectors.ts src/sdk/index.ts src/std/autonomousLoop.ts src/std/index.ts src/std/recursiveLoop.ts test/recursive-loop.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `pwzmmkpqsvnnrsunmmlzuqnooskuynvv`, description `pam: add recursive loop behavior`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 8C pre-start declaration

- Expected modifications: add an RLM workspace standard behavior module under `src/std/**` that models workspace decomposition/frontier state over durable ProgramRun/NodeRun/context/observation/budget primitives. Child calls/work items should default to fresh contexts/sessions using Phase 6 helpers.
- Expected rewritten/quarantined tests: none planned. Existing standard loop/recursive loop tests, durable session/context/budget/observation tests, and public SDK tests must remain green.
- Public APIs to preserve: SDK barrels and existing standard behavior exports; RLM workspace export should be additive.
- Phase-critical validation commands: RLM workspace targeted tests; existing recursive/standard loop and session/context tests; `bun test test`; `bun run selftest`.

## Phase 8C — RLM workspace MVP

### Checklist

- [x] Implement RLM workspace/decomposition behavior over context handles and typed steps.
- [x] Make child calls default to fresh contexts/sessions.
- [x] Support frontier projection.
- [x] Support observation/reduction pipeline.
- [x] Budget recursive depth/calls/fanout/context reads.
- [x] Add targeted RLM workspace tests.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] RLM workspace targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add rlm workspace behavior" <phase filesets>`

### Verification evidence

- Added `src/std/rlmWorkspace.ts` implementing the RLM workspace MVP as an additive standard behavior over durable ProgramRun/NodeRun/context/session/observation/budget primitives.
- `runRlmWorkspace()` processes a typed `step` callback boundary and records each work item as a `std.rlm.step` NodeRun with a durable context handle, fresh child session binding via `defaultRlmChildSessionSelection()`, context peek/read budget events, observations for frontier/completion/failure, and recursive call/depth/fanout budget counters.
- `projectRlmWorkspace()` rebuilds a workspace/frontier projection from durable observation metadata and `DurableExecutionIndex`, keeping completed/failed items terminal while preserving pending frontier when execution exhausts `maxCalls`.
- Child work items default to fresh contexts/sessions and all step IO is expressed as typed payloads/refs; no generated arbitrary JS/Python is executed by the behavior.
- Added additive SDK exports for `runRlmWorkspace`, `projectRlmWorkspace`, and RLM workspace types.
- Added `test/rlm-workspace.test.ts` covering decomposition/frontier processing, fresh sessions, context handles, observation refs, budgeted calls/fanout/context reads, preserved frontier on max-call exhaustion, and SDK export availability.
- Validation passed:
  - `bun test test/rlm-workspace.test.ts test/recursive-loop.test.ts test/std-loop.test.ts test/session-context.test.ts`: PASS, 11 tests.
  - `bun test test`: PASS, 146 tests across 36 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 8C added standard behavior code over durable logs/projections and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/sdk/index.ts`, `src/std/index.ts`, `src/std/rlmWorkspace.ts`, `test/rlm-workspace.test.ts`, and this task file. `jj diff --stat` showed 5 files changed including task evidence.
- Phase 8C committed with `jj commit -m "pam: add rlm workspace behavior" .ralph/pam-durable-flow-implementation.md src/sdk/index.ts src/std/index.ts src/std/rlmWorkspace.ts test/rlm-workspace.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `kpquzvtnxtrsvvlyswpuvprqqzowrqyw`, description `pam: add rlm workspace behavior`; `jj status` was clean. Stable evidence identifier is the change ID.

#### Phase 9A pre-start declaration

- Expected modifications: extend projection/action services for durable-flow objects (`programRun`, `nodeRun`, `checkpoint`, `budgetLedger`, `contextHandle`, `observation`, `agentSessionBinding`) using `MeshStoreExecutionLog` + `DurableExecutionIndex`; add safe runtime-backed action runner foundation for pause/resume/cancel/checkpoint where applicable; add message fallback projections before TUI polish.
- Expected rewritten/quarantined tests: none planned. Existing object ref/projection/action tests become migration coverage and must remain green; new durable object projection/action tests should cover kernel-backed objects.
- Public APIs to preserve: `/pam` commands/tool names, `services` and `sdk` barrels, existing object refs/actions for legacy runtime objects.
- Phase-critical validation commands: durable object projection/action targeted tests; existing `test/object-ref.test.ts`, `test/projections.test.ts`, `test/actions.test.ts`; `bun test test`; `bun run selftest`.

## Phase 9A — Object ref, projection, and action foundation

### Checklist

- [x] Implement extended PamObjectRef grammar/parsing for durable-flow objects.
- [x] Implement core PamObjectProjection services.
- [x] Implement PamObjectAction derivation and safe action runner foundation.
- [x] Ensure mutating actions call runtime services and append events.
- [x] Add message fallback before TUI polish.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Object ref/projection/action targeted tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add durable object projection foundation" <phase filesets>`

### Verification evidence

- Extended the object projection/action services to load `MeshStoreExecutionLog` events into `DurableExecutionIndex` and inspect durable-flow refs for `programRun`, `nodeRun`, `checkpoint`, `budgetLedger`, `contextHandle`, `observation`, and `agentSessionBinding`.
- Added durable object sections, relations, timelines, list/search support, and event-ref fallback so current `pam-object-projection` messages can render durable objects before later TUI polish.
- Added runtime-backed actions for durable ProgramRun checkpoint/pause/resume/cancel and NodeRun cancel. Mutating actions route through `DurableRuntimeControlService` over `MeshStoreExecutionLog` and append durable PAM events.
- Added `test/durable-object-projections.test.ts` covering durable object inspection, list/search, session action metadata, and runtime-backed action execution/event appends.
- Validation passed:
  - `bun test test/durable-object-projections.test.ts test/projections.test.ts test/actions.test.ts`: PASS, 18 tests.
  - `bun test test/projections.test.ts test/actions.test.ts test/object-ref.test.ts`: PASS, 21 tests.
  - `bun test test`: PASS, 148 tests across 37 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Real SDK smoke skipped; Phase 9A changed projection/action services over durable logs and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/core/objects/types.ts`, `src/services/actions.ts`, `src/services/projections.ts`, `test/durable-object-projections.test.ts`, and this task file. `jj diff --stat` showed 5 files changed including task evidence.
- Phase 9A committed with `jj commit -m "pam: add durable object projection foundation" .ralph/pam-durable-flow-implementation.md src/core/objects/types.ts src/services/actions.ts src/services/projections.ts test/durable-object-projections.test.ts`. Evidence after commit: `jj log -r @-` reported change `zprpsvxxnzmkpqltrrukmqpzoktwktx`, description `pam: add durable object projection foundation`; `jj status` was clean. This evidence note will be squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 9B pre-start declaration

- Expected modifications: enhance topology/timeline/lineage projection services for durable ProgramRun and NodeRun trees using `DurableExecutionIndex.timelineByRef`, node parent/child edges, child ProgramRun relations, invocation/manifest links, and budget/context/observation relation traversal. Likely files: `src/services/projections.ts`, topology/timeline/lineage tests, and possibly UI view helpers if message projection surfaces need richer tree lines.
- Expected rewritten/quarantined tests: none planned. Existing topology/timeline/lineage tests remain migration coverage and must stay green; new durable topology/timeline/lineage tests should cover ProgramRun/NodeRun traversal.
- Public APIs to preserve: `/pam topology`, `/pam timeline`, `/pam lineage`, object projection message format, service barrels, SDK barrels, existing legacy run/flow graph projections.
- Phase-critical validation commands: durable topology/timeline/lineage targeted tests; existing `test/topology-projection.test.ts`, `test/timeline-projection.test.ts`, `test/lineage-projection.test.ts`, and `test/durable-object-projections.test.ts`; `bun test test`; `bun run selftest`.

## Phase 9B — ProgramRun / NodeRun topology and timeline

### Checklist

- [x] Implement topology view/projection for ProgramRun and NodeRun.
- [x] Implement timeline view/projection for ProgramRun and NodeRun.
- [x] Implement lineage relation traversal for core durable-flow objects.
- [x] Add tests for ProgramRun/NodeRun topology and timeline.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Topology/timeline/lineage targeted tests
- [x] Manual smoke of projection outputs if available
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add durable flow topology and timeline" <phase filesets>`

### Verification evidence

- Added durable ProgramRun/NodeRun topology tree projection through `topologyProjectionService`, rendering node parent/child trees, invocation/manifest links, and child ProgramRuns from `DurableExecutionIndex`.
- Enriched durable timelines with projected object refs from event payloads so `/pam timeline` surfaces include ProgramRun, NodeRun, checkpoint, budget, context, observation, session, invocation, manifest, artifact, and raw-output refs where present.
- Added durable lineage edge derivation from runtime projections for ProgramRun child runs, ProgramRun→NodeRun containment, NodeRun child/invocation/manifest links, checkpoint/budget/context/observation/session relations, and observation/context artifact refs.
- Added `test/durable-topology-timeline.test.ts` covering ProgramRun and NodeRun topology trees, durable timeline ordering/ref exposure, and lineage traversal across ProgramRun, NodeRun, context, and observation relations. Existing topology/timeline/lineage tests remained green.
- Validation passed:
  - `bun test test/durable-topology-timeline.test.ts test/durable-object-projections.test.ts test/topology-projection.test.ts test/timeline-projection.test.ts test/lineage-projection.test.ts`: PASS, 12 tests.
  - `bun test test`: PASS, 151 tests across 38 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Manual smoke by projection-output tests: `topologyTreeLines`, `timelineLines`, and `lineageLines` rendered durable projection outputs with expected durable refs.
  - Real SDK smoke skipped; Phase 9B changed projection services over durable logs and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/services/projections.ts`, `test/durable-topology-timeline.test.ts`, and this task file. `jj diff --stat` showed 3 files changed including task evidence.
- Phase 9B committed with `jj commit -m "pam: add durable flow topology and timeline" .ralph/pam-durable-flow-implementation.md src/services/projections.ts test/durable-topology-timeline.test.ts`. Evidence after commit: `jj log -r @-` reported change `uyuxootywvwosuqzmqnwruwrzllnrtu`, description `pam: add durable flow topology and timeline`; `jj status` was clean. This evidence note will be squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 9C pre-start declaration

- Expected modifications: add loop/RLM specialized projection helpers over durable ProgramRun/NodeRun/observation metadata, likely extending `src/services/projections.ts` and/or adding a small service module. Specialized views should surface Ralph loop iteration/checkpoint/reflection status, RLM workspace frontier/completed/failed state using `projectRlmWorkspace`, budget/context/observation inspector sections, and runtime-backed controls already introduced in Phase 9A.
- Expected rewritten/quarantined tests: none planned. Existing standard loop, recursive loop, RLM workspace, durable object, topology/timeline/lineage, and projection/action tests must stay green.
- Public APIs to preserve: `/pam inspect`, `/pam topology`, `/pam timeline`, `/pam lineage`, current projection message format, service barrels, SDK barrels, and standard behavior exports.
- Phase-critical validation commands: loop/RLM projection targeted tests; existing `test/std-loop.test.ts`, `test/recursive-loop.test.ts`, `test/rlm-workspace.test.ts`, `test/durable-object-projections.test.ts`, and durable topology/timeline tests; `bun test test`; `bun run selftest`.

## Phase 9C — Loop and RLM specialized views

### Checklist

- [x] Implement loop status/control projections.
- [x] Implement RLM workspace/frontier/observation projections.
- [x] Implement budget/context/artifact inspectors needed by loops/RLM.
- [x] Ensure control actions remain runtime-backed.
- [x] Add tests for loop/RLM specialized projections.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Loop/RLM projection targeted tests
- [x] Manual smoke of loop/RLM views if available
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: add loop and rlm workspace views" <phase filesets>`

### Verification evidence

- Added specialized durable ProgramRun sections for Ralph-like loops: `Loop status`, `Loop iterations`, `Loop reflections`, `Loop checkpoints`, `Loop budget summary`, and `Loop artifact refs`. The sections derive task/checklist/checkpoint state from durable ProgramRun/NodeRun/checkpoint/observation/budget projections rather than UI state.
- Added specialized RLM workspace sections using `projectRlmWorkspace()`: `RLM workspace`, `RLM frontier`, `RLM completed`, `RLM failed`, `RLM observations`, `RLM context inspectors`, `RLM budget summary`, and `RLM artifact refs`.
- Reused existing Phase 9A runtime-backed ProgramRun controls; no new mutating UI state or direct state mutation paths were added.
- Added `test/loop-rlm-projections.test.ts` covering Ralph loop status/checkpoints/reflections/budget/artifacts/control actions and RLM workspace frontier/completed/context/budget/artifact/topology projections.
- Validation passed:
  - `bun test test/loop-rlm-projections.test.ts test/std-loop.test.ts test/recursive-loop.test.ts test/rlm-workspace.test.ts test/durable-object-projections.test.ts test/durable-topology-timeline.test.ts`: PASS, 16 tests.
  - `bun test test`: PASS, 153 tests across 39 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Manual smoke by projection-output tests: specialized loop/RLM sections and durable topology output rendered with expected refs and state.
  - Real SDK smoke skipped; Phase 9C changed projection services over durable logs and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/services/projections.ts`, `test/loop-rlm-projections.test.ts`, and this task file. `jj diff --stat` showed 3 files changed including task evidence.
- Phase 9C committed with `jj commit -m "pam: add loop and rlm workspace views" .ralph/pam-durable-flow-implementation.md src/services/projections.ts test/loop-rlm-projections.test.ts`. Evidence after commit: `jj log -r @-` reported change `vkvuvusumlqonpsrxzxmkqqorurrtz`, description `pam: add loop and rlm workspace views`; `jj status` was clean. This evidence note will be squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 9D pre-start declaration

- Expected modifications: renderer/autocomplete/UI polish for durable object projection outputs. Likely files: `src/ui/renderers.ts`, `src/ui/completions.ts`, object shell/inspect/topology/timeline helpers if needed, and renderer/completion tests. Add compact tool renderers for durable Flow/standard behavior outputs only where public message types exist.
- Expected rewritten/quarantined tests: none planned. Existing renderer, completion, object projection, durable loop/RLM, topology/timeline/lineage, and public-surface tests must stay green.
- Public APIs to preserve: `/pam` commands/tool names, `pam-object-projection` message format, existing object ref aliases, service and SDK barrels.
- Phase-critical validation commands: renderer/autocomplete targeted tests; existing `test/renderers.test.ts`, `test/completions.test.ts`, `test/projections.test.ts`, `test/loop-rlm-projections.test.ts`; `bun test test`; `bun run selftest`.

## Phase 9D — Renderers, autocomplete, and UI polish

### Checklist

- [x] Implement `pam-object-projection` renderer.
- [x] Add compact tool renderers for durable flow outputs.
- [x] Add object ref autocomplete.
- [x] Polish attention-first `/pam` object shell where practical.
- [x] Ensure UI polish does not introduce runtime state outside durable events.

### Validation gate

- [x] `bun test test` or documented legacy quarantine notes plus phase-critical tests
- [x] `bun run selftest`
- [x] Renderer/autocomplete targeted tests
- [x] Manual smoke of `/pam inspect`, timeline/topology, loop/RLM views if available
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: polish durable flow ui" <phase filesets>`

### Verification evidence

- Polished `pam-object-projection` rendering with durable-object badges and compact highlights for loop/RLM/topology/budget/context/observation sections while preserving the existing message format.
- Added compact tool-result extraction for durable-flow identifiers (`programRunId`, `nodeRunId`, checkpoints, budgets, contexts, observations, session bindings, and RLM `workspaceId`).
- Extended autocomplete and browse type support to durable object refs by rebuilding completions from `MeshStoreExecutionLog` + `DurableExecutionIndex` in addition to legacy Mesh state.
- Kept UI/browser/search surfaces projection-only; no TUI/modal state was introduced as runtime state and no new mutating UI paths were added.
- Hardened RLM workspace projection ID recovery from durable events/observation metadata for cases where placeholder ProgramRun projection state precedes the started event.
- Updated `test/renderers.test.ts` and `test/completions.test.ts` to cover durable projection rendering, compact durable tool summaries, durable object ref completions, and durable browse types.
- Validation passed:
  - `bun test test/renderers.test.ts test/completions.test.ts test/projections.test.ts test/loop-rlm-projections.test.ts`: PASS, 17 tests.
  - `bun test test`: PASS, 153 tests across 39 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - Manual smoke by renderer/autocomplete tests: `pam-object-projection`, compact tool renderers, durable ref completions, and loop/RLM projection output rendered with expected durable refs/state.
  - Real SDK smoke skipped; Phase 9D changed UI render/autocomplete/projection polish only and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `src/registerUi.ts`, `src/services/projections.ts`, `src/ui/completions.ts`, `src/ui/objectList.ts`, `src/ui/renderers.ts`, `test/completions.test.ts`, `test/renderers.test.ts`, and this task file. `jj diff --stat` showed 8 files changed including task evidence.
- Phase 9D committed with `jj commit -m "pam: polish durable flow ui" .ralph/pam-durable-flow-implementation.md src/registerUi.ts src/services/projections.ts src/ui/completions.ts src/ui/objectList.ts src/ui/renderers.ts test/completions.test.ts test/renderers.test.ts`. Evidence after commit: `jj log -r @-` reported change `pwvmsrtrrlwmkxkwtmrltknpvwutwow`, description `pam: polish durable flow ui`; `jj status` was clean. This evidence note will be squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 10 pre-start declaration

- Expected modifications: add/update docs and examples for durable kernel primitives, standard Ralph-like loops, recursive loops, and RLM workspaces; migrate or add representative composite/durable examples without breaking existing userspace definitions. Likely files: `examples/**`, `docs/**`, README references if present, and possibly artifact lint inputs.
- Expected rewritten/quarantined tests: none planned. Existing userspace/public SDK/composite tests must stay green. Example smoke or documentation lint should be added/run if examples/artifacts are touched.
- Public APIs to preserve: existing userspace agent definitions, SDK barrels, service barrels, `/pam` commands/tool names, `createFlow`, and standard behavior exports.
- Phase-critical validation commands: example smoke tests if added; `bun test test`; `bun run selftest`; `bun run lint:artifacts` if examples/artifacts/docs requiring lint are changed; targeted public-surface/composite/standard behavior tests.

## Phase 10 — Userspace migration and examples

### Checklist

- [x] Migrate representative existing composite examples to durable programs where practical.
- [x] Add examples for userspace agents using kernel primitives.
- [x] Add examples importing standard behaviors.
- [x] Add examples for Ralph-like loop and RLM workspace.
- [x] Ensure existing userspace agent definitions remain compatible.
- [x] Update docs and README references.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] `bun run lint:artifacts` if examples/artifacts changed
- [x] Example smoke tests
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: migrate examples to durable behaviors" <phase filesets>`

### Verification evidence

- Added `examples/flows/durable-behaviors.ts` with four runnable, model-free examples:
  - `durableKernelProgramExample()` manually uses kernel execution-log/control/observation primitives and rebuilds an index.
  - `ralphLikeLoopExample()` imports and runs the SDK-exported Ralph-like standard behavior.
  - `recursiveRalphExample()` demonstrates a parent loop spawning/reducing a child ProgramRun.
  - `rlmWorkspaceExample()` demonstrates RLM workspace decomposition with context handles, observations, fresh session defaults, and budgets.
- Preserved existing userspace examples (`examples/agents/*`, `examples/flows/flow-algebra.ts`, `examples/policies/*`) and added `test/examples-smoke.test.ts` to import them without execution side effects while smoke-running only the model-free durable examples.
- Added `docs/durable-behaviors.md` documenting kernel primitives, standard behaviors, RLM workspace usage, and projection/control invariants.
- Updated `README.md` to mention durable ProgramRun/NodeRun primitives, standard behavior examples, and links to the new durable examples/doc.
- Validation passed:
  - `bun test test/examples-smoke.test.ts test/public-surface.test.ts test/composite.test.ts test/std-loop.test.ts test/rlm-workspace.test.ts`: PASS, 17 tests.
  - `bun test test`: PASS, 155 tests across 40 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - `bun run lint:artifacts`: PASS, JSON output included `"ok": true`, `checked: 0`.
  - Real SDK smoke skipped; Phase 10 examples are model-free or import-only and did not require an operator-approved real model/session call.
- Review evidence before commit: `jj status` showed only `README.md`, `docs/durable-behaviors.md`, `examples/flows/durable-behaviors.ts`, `test/examples-smoke.test.ts`, and this task file. `jj diff --stat` showed 5 files changed including task evidence.
- Phase 10 committed with `jj commit -m "pam: migrate examples to durable behaviors" .ralph/pam-durable-flow-implementation.md README.md docs/durable-behaviors.md examples/flows/durable-behaviors.ts test/examples-smoke.test.ts`. Evidence after commit: `jj log -r @-` reported change `nsksxtvqkxrpupqrpnsqnvslovmzsso`, description `pam: migrate examples to durable behaviors`; `jj status` was clean. This evidence note will be squashed into the same Jujutsu change; stable evidence identifier is the change ID.

#### Phase 11 pre-start declaration

- Expected modifications: final hardening and audit updates across docs/tests. Likely files: audit docs, additional invariant tests if gaps are found, task file final evidence. Audit focus: branch-aware projection behavior, custom entry vs custom message usage, runtime-backed mutating UI actions, no privileged runtime bypass in standard behaviors, and documentation coverage.
- Expected rewritten/quarantined tests: none planned. No legacy quarantines are currently recorded as unresolved; full suite must remain green.
- Public APIs to preserve: all SDK/service barrels, `/pam` commands/tool names, examples/userspace definitions, and documented durable object refs/actions.
- Phase-critical validation commands: `bun test test`; `bun run selftest`; `bun run lint:artifacts`; real SDK smoke only if operator-approved/safe; targeted hardening tests added during audit; `jj status`; `jj diff`; final `jj log -r ::@` review.

## Phase 11 — Hardening, docs, and final audit

### Checklist

- [x] Add or update tests for all major event/projector/runtime invariants.
- [x] Audit branch-aware projection behavior.
- [x] Audit custom entry vs custom message usage.
- [x] Audit all mutating UI actions for runtime-backed events.
- [x] Audit standard behaviors for no privileged runtime bypass.
- [x] Update docs for SDK/program authoring, standard behaviors, UI commands, and migration notes.
- [x] Run full validation suite.
- [x] Perform final `jj status` / `jj diff` review.
- [x] Commit final hardening/doc changes.

### Validation gate

- [x] `bun test test`
- [x] `bun run selftest`
- [x] `bun run lint:artifacts`
- [x] `bun run smoke:real-sdk-events` if safe/applicable
- [x] Manual smoke for representative durable flow, Ralph loop, RLM workspace, and object UI
- [x] `jj status`
- [x] `jj diff`
- [x] `jj commit -m "pam: harden durable flow runtime" <phase filesets>`

### Verification evidence

- Added `test/hardening-invariants.test.ts` covering final architecture invariants:
  - Active Pi-session branch projection excludes abandoned durable runtime events while `branch: "all"` can still audit them.
  - Durable replay reads `custom` entries and ignores model/UI `custom_message` summaries.
  - Durable object mutating actions are funneled through `MeshStoreExecutionLog` + `DurableRuntimeControlService`, not direct UI/TUI state mutation.
  - Standard behavior sources avoid arbitrary generated-code execution paths (`eval`, `new Function`, `node:vm`, `child_process`) and remain typed callback boundaries.
- Updated `docs/durable-behaviors.md` with SDK/program-authoring guidance, durable `/pam` object commands, migration notes, and final projection/custom-entry/custom-message invariants.
- Quarantine audit: `docs/pam_rlm_ralph_test_quarantine.md` still lists no quarantined or deleted tests.
- Validation passed:
  - `bun test test/hardening-invariants.test.ts`: PASS, 4 tests.
  - `bun test test/hardening-invariants.test.ts test/execution-log.test.ts test/durable-projections.test.ts test/durable-object-projections.test.ts test/std-loop.test.ts test/recursive-loop.test.ts test/rlm-workspace.test.ts test/observation.test.ts`: PASS, 25 tests.
  - `bun test test`: PASS, 159 tests across 41 files, 0 failures.
  - `bun run selftest`: PASS, JSON output included `"ok": true`.
  - `bun run lint:artifacts`: PASS, JSON output included `"ok": true`, `checked: 0`.
  - Manual smoke by representative example/projection/UI tests in the full suite: durable examples, Ralph loop, recursive loop, RLM workspace, object projections, topology/timeline/lineage, renderers, and completions all passed.
  - Real SDK smoke skipped; final hardening did not change real SDK/model execution and `smoke:real-sdk-events` remains unsafe without explicit `PAM_REAL_SDK_EVENT_SMOKE=1` operator approval.
- Review evidence before commit: `jj status` showed only `docs/durable-behaviors.md`, `test/hardening-invariants.test.ts`, and this task file. `jj diff --stat` showed 3 files changed including task evidence.
- Phase 11 committed with `jj commit -m "pam: harden durable flow runtime" .ralph/pam-durable-flow-implementation.md docs/durable-behaviors.md test/hardening-invariants.test.ts`. Evidence after commit and evidence-note squash: `jj log -r @-` reported change `zspulluq`, description `pam: harden durable flow runtime`; `jj status` was clean. Stable evidence identifier is the change ID.

## Final completion checklist

- [x] All phases completed.
- [x] Every phase has validation evidence.
- [x] Every phase has a corresponding Jujutsu commit after successful validation.
- [x] No uncommitted implementation changes remain except intentional follow-up notes.
- [x] `docs/pam_rlm_ralph_test_quarantine.md` has no unresolved quarantines without replacement coverage or documented follow-up.
- [x] Full `bun test test` is green by Phase 11/final completion.
- [x] `jj log -r ::@` reviewed.
- [x] Final summary prepared.
- [x] Output `<promise>COMPLETE</promise>` only after the above is true.

## Notes

- Ralph loop completed through Phase 11 with all validation gates green and all phase commits recorded.
- Real SDK smoke remains intentionally skipped unless explicitly operator-approved with `PAM_REAL_SDK_EVENT_SMOKE=1`.
