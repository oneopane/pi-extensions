---
plan: Workspace AXI production-ready targeting, guarded package apply, check execution, and quiet output
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic shared/workspace-axi tests, quiet-output golden tests, package-manager fixture integration, cancellation/progress tests, package typechecks/tests, root local gate, and artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan evolves Workspace AXI from workspace discovery plus check/package planning into a production-ready targeted workspace service. It assumes provider parsing/planning remains in shared, Pi registration/rendering remains in `packages/workspace-axi`, and Node/Bun, Python/uv, and Zig remain the first supported providers. A default quiet mode is a product requirement: successful checks should produce concise summaries, while failures preserve bounded actionable diagnostics and explicit verbosity remains available.

> **Claim to prove:** Workspace AXI can identify one intended workspace, run and summarize known checks quietly by default, and apply reviewed package operations to exactly that workspace through stale-safe plans, without broadcasting mutations across manifests, hiding failures, losing cancellation, or flooding the agent context with successful command noise.

## Before starting

Read completely:

1. `AGENTS.md`, `TESTING.md`, `packages/shared/AGENTS.md`
2. `packages/workspace-axi/AGENTS.md`, `README.md`, `index.ts`
3. `packages/shared/src/workspace-axi/index.ts`
4. `packages/shared/test/workspace-axi.test.ts`
5. `packages/workspace-axi/test/workspace-axi.test.ts`
6. Root/package workspace manifests and lockfile conventions
7. Process AXI subprocess/cancellation patterns and shared AXI formatting helpers
8. Package-manager docs for Bun/npm/pnpm/yarn/uv and Zig package behavior
9. Pi SDK progress/cancellation/tool-rendering docs

Inspect `jj_dashboard({view:"current"})`, ownership, and path-scoped diffs before edits.

## Scope and ownership boundaries

- Shared owns provider manifests, workspace identity/graph, recipe selection/execution contracts, package plan/apply service, command validation, normalized results, and quiet-result policy inputs.
- Extension owns schemas, default quiet rendering, progress, prompt guidance, and Pi lifecycle integration.
- One package mutation targets one explicit workspace/manifest. Bulk mutation is deferred until separately designed.
- Supported mutation managers in this milestone: Bun/npm/pnpm/yarn and uv. Zig remains query/check-only unless a safe package command contract is proven.
- Rust/Go/Make/Swift/Java providers are deferred; the provider seam must support later additions.

## Confirmed implementation decisions

1. `workspace_check` defaults to `output:"quiet"` (or equivalent `verbosity:"quiet"`).
2. Quiet successful runs show aggregate status, duration, selected recipe IDs, and only warnings needed for correctness—no stdout/stderr or full recipe table by default.
3. Quiet failures show the failed recipe, exit/signal/error, and bounded diagnostic tail; successful sibling output remains suppressed.
4. `normal` preserves concise recipe/run rows; `full` includes bounded stdout/stderr for all runs. Existing `full:true` maps compatibly to full output.
5. Structured `details` remain complete and bounded regardless of text verbosity; quiet affects rendering, not truth.
6. Package apply requires one explicit stable workspace ID/path, reviewed plan ID, `confirm:true`, and current manifest/lockfile fingerprints.
7. Planless, stale, ambiguous, multi-target, unsupported-manager, or changed-lockfile apply is rejected.
8. Check execution is asynchronous, cancellable, progress-aware, and supports fail-fast/continue plus bounded controlled parallelism.
9. Provider discovery models monorepo membership and canonical workspace identities before mutation apply.
10. Shell strings remain forbidden; all commands are validated argv arrays.

## Open decisions to resolve first

- Public option naming: recommend `output:"quiet"|"normal"|"full"`; retain `full` as compatibility alias with conflict validation.
- Whether quiet success includes the command duration per recipe or aggregate only; recommend aggregate plus slowest recipe when multiple run.
- Apply plan persistence: process-local versus Pi-owned short-lived store. Prefer process-local unless phased workflow calls require persistence.
- Initial controlled parallelism default; recommend sequential for compatibility, explicit `concurrency` opt-in.

## Agent execution rules

- Implement through phase-scoped workflows when consumed by `/workflow-implement-plan`.
- The primary agent/session orchestrates: launches workflows, reviews phase reports, asks approvals, performs phase-level Jujutsu commits after validation, and decides continuation.
- Research, edits, tests, validation, review, failure analysis, repair, and synthesis happen inside workflows.
- Execute file-changing work in dependency order. Parallelize only read-only research or disjoint provider/formatter work after contracts freeze.
- Do not begin dependent steps/phases until prerequisites pass or are explicitly deferred.
- After each step, validate, update docs/decision records when status/risk changes, and inspect `jj status` and diff.
- Each phase invokes an independent validation agent, allows one ordinary and one semantic/safety repair, and returns a phase report.
- After validation, only the primary orchestrator commits explicit phase filesets and starts a fresh working change.
- Workflow subagents never commit; do not commit mid-phase, skip validation, or collapse phases.
- Stop and report after repair exhaustion.

## Ground rule for every step and phase

1. Build synthetic monorepos in temporary directories; never run package mutations against this repository as a test.
2. Quiet-mode tests must assert both concise text and complete structured details.
3. Validate with `cd packages/shared && bun test test/workspace-axi.test.ts`, `bun run test:workspace-axi`, workspace/shared source and test typechecks.
4. Use injectable executors/fake package managers for deterministic mutation/check tests; add availability-aware real CLI integration only where useful.
5. Thread AbortSignal through recipe execution and package apply; emit bounded progress.
6. Independent validators inspect targeting, stale plans, lockfile changes, quiet failure diagnostics, bounds, cancellation, and command safety.
7. Final acceptance runs `bun run test:local-gate` and hygiene.
8. Phase reports include changed files, commands/results, output-size comparisons, skipped CLI tests, decisions, diff, and `jj status`.

## Forbidden shortcuts

- No package command applied to every discovered manifest.
- No apply without explicit workspace target and reviewed plan ID.
- No treating `confirm:true` as permission to apply a newly generated unseen plan.
- No hiding failure diagnostics in quiet mode.
- No printing successful stdout/stderr by default.
- No making structured details incomplete merely to quiet text output.
- No synchronous `spawnSync` for production checks.
- No arbitrary package/check shell strings.
- No stale plan after manifest/lockfile/manager changes.
- No new provider inferred from fragile regex without fixtures.
- No workflow subagent commits, skipped independent validation, or one giant run.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-workspace-contract-fixtures` | pending | none | provider/output research only | decision, monorepo fixtures, types/red tests | workspace/output/plan contracts |
| 2 | `step-2-workspace-identity-graph` | pending | Step 1 | provider adapters after types freeze | shared discovery/model/tests | stable explicit targets and graph |
| 3 | `step-3-workspace-check-runner-quiet` | pending | Steps 1–2 | formatter/runner disjoint after result freeze | async runner, renderers, schemas/tests | quiet-by-default cancellable checks |
| 4 | `step-4-workspace-package-apply` | pending | Step 2 | manager adapters disjoint | plan store/apply/providers/schemas/tests | stale-safe single-target mutations |
| 5 | `step-5-workspace-acceptance` | pending | Steps 3–4 | review only | docs/E2E/provider matrix | production closure |

## Phase execution groups

Each phase workflow implements the phase, invokes an independent validation agent, runs a bounded repair loop if validation fails, and returns a phase report. The primary orchestrator commits the validated phase with Jujutsu before launching the next.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and fixtures | Step 1 | Freeze workspace identity, output, check, and plan/apply semantics | decision/red fixtures accepted | `workspace-axi: define production workflow contracts` |
| Phase 1 — Workspace model | Step 2 | Build stable explicit identities and monorepo graph | discovery/ambiguity fixtures pass | `workspace-axi: model explicit workspace targets` |
| Phase 2 — Checks and package apply | Steps 3–4 | Add quiet async checks and guarded single-target apply | output, cancellation, stale-plan, manager tests pass | `workspace-axi: add quiet checks and guarded package apply` |
| Phase 3 — Acceptance | Step 5 | Close docs, integrations, provider matrix, root gates | final review/local gate pass | `workspace-axi: document and validate production workflows` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `workspace_axi_production_readiness`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with implementation agent(s), independent validation agent, repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-workspace-contract-fixtures`
  - Phase 1: `step-2-workspace-identity-graph`
  - Phase 2: `step-3-workspace-check-runner-quiet`, `step-4-workspace-package-apply`
  - Phase 3: `step-5-workspace-acceptance`
- `parallel-safe-work`: read-only package-manager/output research; provider adapters after types freeze; quiet formatter and executor internals in disjoint files; final docs/test-gap review.
- `parallel-unsafe-work`: workspace IDs/graph, result types, plan hashing/store, extension schemas, compatibility mapping.
- `global-validation`: workspace/shared tests and typechecks; `bun run test:local-gate`; hygiene.
- `global-stop-conditions`: mutation target remains ambiguous; quiet mode hides failures; plan cannot bind lockfiles; cancellation leaves package manager running; ownership overlaps unrelated work.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-workspace-contract-fixtures` | 1 | Phase 0 | none | current shared/extension sources/tests | decision, fixtures, staged types/tests | red targeting/output/apply tests | research only | option/plan semantics unclear |
| `step-2-workspace-identity-graph` | 2 | Phase 1 | Step 1 | discovery/parsers/lockfiles | model/discovery/provider tests | nested/ambiguous monorepo fixtures | provider adapters only | stable target cannot be formed |
| `step-3-workspace-check-runner-quiet` | 3 | Phase 2 | Steps 1–2 | current workspaceCheck/formatCheck | async runner, result/renderer/schema/tests | quiet golden, abort/progress tests | disjoint runner/renderer | failure output hidden |
| `step-4-workspace-package-apply` | 4 | Phase 2 | Step 2 | current package plans/manager docs | plan/store/apply/provider/schema/tests | stale/single-target/rollback tests | manager adapters only | apply can affect wrong workspace |
| `step-5-workspace-acceptance` | 5 | Phase 3 | Steps 3–4 | all changes/docs | README/integration tests | CLI fixtures/local gate/hygiene | review only | docs/runtime mismatch |

### Workflow conversion notes

- Initial manifest extraction returns current phase objectives, target files, compatibility decisions, validation, ownership, and stop conditions.
- Run one `/workflow-implement-plan` workflow per phase; in Phase 2 freeze shared results before any parallel runner/renderer/provider work.
- Use `parallel(...)` for read-only package-manager research, provider fixture analysis, and independent output review.
- Use sequential `for ... of` for workspace identity, plan contracts/store, extension schemas, and compatibility migration.
- Validators check Phase 0 semantics/red tests; Phase 1 explicit identity/ambiguity; Phase 2 quiet truthfulness, cancellation, and mutation safety; Phase 3 docs/integration/root closure.
- Repair localized defects only; stop on targeting, stale-plan, failure-visibility, command-safety, or cancellation uncertainty.
- Final synthesis compares old/new successful output size, verifies failure evidence, tests, skipped CLIs, docs, hygiene, and ownership.
- Workflow subagents never commit; only the primary orchestrator commits validated phases.
- Workflows write approved implementation files unless explicitly converted review-only.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- approval policy: approve output option and plan-store decisions before implementation; approve any new provider
- fresh-session execution: fresh implementation and validation sessions per phase
- phase checkpoints: workspace/result schema versions, output samples, changed files, tests, risks
- phase commit policy: primary orchestrator only, explicit filesets, fresh change per phase
- max iterations: implementation plus one ordinary and one semantic/safety repair

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-workspace-contract-fixtures` | `packages/shared/src/workspace-axi/index.ts`, `packages/workspace-axi/index.ts` | current tests/manager docs | red fixtures/decision review | semantics unclear |
| `step-2-workspace-identity-graph` | `packages/shared/src/workspace-axi/index.ts:493-520` | root/package workspace manifests | monorepo ambiguity tests | target unstable |
| `step-3-workspace-check-runner-quiet` | `packages/shared/src/workspace-axi/index.ts:527-550`, `packages/workspace-axi/index.ts:55-80` | process cancellation helpers | quiet golden/abort tests | failures hidden |
| `step-4-workspace-package-apply` | `packages/shared/src/workspace-axi/index.ts:552-610` | package manager docs/storage helpers | stale-plan/single-target tests | wrong target possible |
| `step-5-workspace-acceptance` | `packages/workspace-axi/README.md`, all changed tests | TESTING/package scripts | local gate/hygiene | closure gaps |

## Phase 0 — Baseline, output, and mutation decisions

# Step 1 — Freeze workspace identity, quiet output, execution, and plan/apply contracts

## Objective ID

`step-1-workspace-contract-fixtures`

## Description

Define stable workspace identity, explicit targeting, quiet/normal/full output, check execution, package plan/apply, staleness, cancellation, progress, and manager capability semantics with deterministic monorepo fixtures.

## Dependencies

Current providers, test harnesses, and package-manager argv behavior.

## Parallelization and edit-safety

Read-only output/package-manager research may parallelize; contract/fixture writes are serialized.

## Inputs / files to read

Before starting list and representative root/npm/pnpm/Bun/uv/Zig manifests.

## Outputs / files to change

Decision record, synthetic monorepo/fake executor fixtures, red tests, staged types.

## Decision context

Checks synchronously print successful output and recipe tables; package plans target every detected manifest and cannot apply.

## Recommendation

Adopt explicit workspace IDs plus `output:"quiet"|"normal"|"full"`, async executor contracts, and reviewed stale-safe single-target package plans.

## Execution steps

1. Specify canonical workspace ID/path/manifest and ambiguity behavior.
2. Specify quiet success/failure text and complete structured details.
3. Define compatibility for `full`, defaults, limits, and output conflicts.
4. Define check statuses, durations, cancellation, progress, fail-fast, and concurrency.
5. Define package plan fields, TTL, fingerprints, supported manager actions, apply verification, and partial failure.
6. Create nested/polyglot/ambiguous fixtures and fake executors/managers.
7. Add red tests for noisy success, hidden-failure prevention, broadcast plans, stale lockfiles, and cancellation.
8. Record decisions.

## Acceptance criteria

- Quiet output has exact reviewed examples and remains truthful.
- Stable target and plan contracts are explicit.
- Red tests reproduce current noise/broadcast/deferred-apply gaps.
- No arbitrary commands or bulk mutation enter scope.

## Stop conditions

- Public quiet/full compatibility cannot be additive.
- A stable workspace identity cannot survive ordinary manifest changes.
- Manager apply/rollback semantics remain unclear.

## Validation evidence

- [ ] Decision record:
- [ ] Quiet output examples/red tests:
- [ ] Monorepo target fixtures:
- [ ] Plan/cancel red tests:
- [ ] Typechecks/diff/`jj status`:

## Phase 1 — Explicit workspace identity and graph

# Step 2 — Implement canonical workspace targets and monorepo relationships

## Objective ID

`step-2-workspace-identity-graph`

## Description

Model discovered manifests as stable explicit workspace targets with membership/manager/lockfile relationships and deterministic ambiguity handling.

## Dependencies

Step 1 identity contract.

## Parallelization and edit-safety

Shared model/discovery serialized; provider parsing may be disjoint after types freeze.

## Inputs / files to read

Current manifest discovery/parsers and monorepo manager conventions.

## Outputs / files to change

Shared model/discovery/provider modules, query results/formatters/schemas/tests.

## Decision context

Current detection returns a flat manifest list, so later operations loop across all manifests.

## Recommendation

Return canonical workspace records with ID, provider, manifest, directory, manager root, lockfiles, parent/member relationships, and mutation capability.

## Execution steps

1. Decompose provider parsing/discovery.
2. Create canonical IDs and explicit selectors.
3. Detect package-manager workspace membership and lockfile ownership.
4. Model polyglot same-directory manifests without conflation.
5. Reject ambiguous path/provider/ID selectors with candidates.
6. Update query output and next steps to include IDs.
7. Add nested, root/member, duplicate-name, symlink, skipped-dir, and polyglot tests.

## Acceptance criteria

- Every operation resolves zero, one, or an explicit ambiguity—never an implicit list for mutation.
- Lockfile/manager ownership is known for supported targets.
- Query output gives reusable target IDs.
- Existing basic discovery remains compatible.

## Stop conditions

- Manager workspace semantics cannot be represented safely.
- Canonicalization crosses repository root or follows unsafe links.

## Validation evidence

- [ ] Identity/member tests:
- [ ] Ambiguity/symlink tests:
- [ ] Query/schema compatibility:
- [ ] Shared/package validation:
- [ ] Independent review and `jj status`:

## Phase 2 — Quiet checks and guarded package apply

# Step 3 — Implement asynchronous checks with quiet output by default

## Objective ID

`step-3-workspace-check-runner-quiet`

## Description

Replace synchronous check execution with a cancellable progress-aware runner and render successful checks quietly by default while preserving bounded failure diagnostics and structured details.

## Dependencies

Steps 1–2 result/target contracts.

## Parallelization and edit-safety

Runner and renderer may be developed in disjoint files after result types freeze; schema/compatibility integration serialized.

## Inputs / files to read

Current `workspaceCheck`, `formatCheck`, process execution helpers, Pi progress API.

## Outputs / files to change

Shared async runner/result types/tests; extension schemas/renderers/prompts/tests; README examples.

## Decision context

Current `formatCheck` always prints recipe tables plus every run’s stdout/stderr, so passing typechecks flood context.

## Recommendation

Default quiet rendering: one summary line/block for all-pass, no successful output; on failure include only failed/cancelled recipes and bounded diagnostic tails. `normal`/`full` remain explicit.

## Execution steps

1. Introduce async injectable executor with process-tree cancellation and duration.
2. Add sequential default plus explicit bounded concurrency and fail-fast/continue policy.
3. Emit progress without dumping command output.
4. Implement quiet/normal/full renderers and compatibility mapping.
5. Keep bounded stdout/stderr in structured details; define capture head/tail policy.
6. Add golden tests for all-pass, mixed, warning-only, timeout, signal, cancellation, truncation, and zero recipes.
7. Measure output character reduction for representative passing typecheck; set an acceptance target (for example ≥80% versus current output).
8. Update prompt guidance.

## Acceptance criteria

- Quiet is default.
- Passing typecheck output omits stdout/stderr and redundant recipe rows.
- Failure output remains actionable and bounded.
- Structured details retain complete bounded run evidence.
- Abort stops child processes and returns cancelled status.
- Output-size target and package tests pass.

## Stop conditions

- Quiet rendering can conceal a non-zero status, timeout, signal, truncation, or warning required for correctness.
- Child cancellation cannot be made reliable.

## Validation evidence

- [ ] Quiet golden tests:
- [ ] Failure/truncation tests:
- [ ] Structured details parity:
- [ ] Abort/progress tests:
- [ ] Output-size comparison:
- [ ] Package validation/review/`jj status`:

# Step 4 — Implement reviewed single-target package mutation apply

## Objective ID

`step-4-workspace-package-apply`

## Description

Turn package plans into guarded single-target apply operations for supported managers, bound to workspace/manifest/lockfile state and followed by verification.

## Dependencies

Step 2 workspace model and Step 1 plan contract.

## Parallelization and edit-safety

Manager adapters may be disjoint after contract freeze; plan store, schemas, and apply orchestration serialized.

## Inputs / files to read

Current package argv builders, manager docs, shared storage/path helpers, workspace IDs.

## Outputs / files to change

Shared plan/store/apply/provider adapters/tests, extension schema/prompt/formatter, README.

## Decision context

Current operations generate commands for every detected manifest and always report `applyDeferred:true`.

## Recommendation

Require `workspaceId`/explicit target for mutation; dry-run stores exact argv and fingerprints; confirm applies the same plan, verifies exit and expected manifest/lockfile diff, and returns concise results.

## Execution steps

1. Require one target for add/remove/update; keep list queries multi-workspace.
2. Generate plan ID from root/target/action/packages/group/manager/version/manifest+lockfile hashes/argv.
3. Store bounded short-lived plans and reject stale/foreign/changed plans.
4. Implement Bun/npm/pnpm/yarn/uv adapters with argv-only execution and AbortSignal.
5. Verify manager executable/version before apply.
6. Capture pre/post manifest/lockfile state and report changed files.
7. Define failure and rollback guidance without automatic destructive rollback.
8. Keep Zig apply unsupported with explicit capability status.
9. Add multi-manifest, stale, changed lockfile, unsupported group, timeout, cancellation, partial write, and successful fake-manager tests.

## Acceptance criteria

- Mutation can affect only the reviewed target.
- Confirm never regenerates an unseen plan.
- Manifest/lockfile/manager changes invalidate the plan.
- Supported manager commands and groups are tested.
- Failures/cancellation return truthful changed-state evidence.
- Zig and unsupported actions fail explicitly.

## Stop conditions

- Manager behavior can mutate outside the selected manager root without detectable policy.
- Post-failure state cannot be inventoried truthfully.
- Plan persistence weakens command/path safety.

## Validation evidence

- [ ] Single-target/broadcast refusal tests:
- [ ] Plan/staleness tests:
- [ ] Manager adapter tests:
- [ ] Failure/cancellation/change inventory:
- [ ] Independent safety review:
- [ ] Package validation and `jj status`:

## Phase 3 — Documentation and acceptance

# Step 5 — Complete provider, integration, documentation, and acceptance closure

## Objective ID

`step-5-workspace-acceptance`

## Description

Align runtime, schemas, prompt guidance, docs, provider capability reporting, integration tests, and repository-wide validation.

## Dependencies

Steps 3–4 complete.

## Parallelization and edit-safety

Read-only docs/provider/test-gap reviews may parallelize after edits stop; fixes serialized.

## Inputs / files to read

All changed files, README/AGENTS/TESTING, package scripts/manifests.

## Outputs / files to change

README, integration fixtures/tests, decision/plan status, testing docs if justified.

## Decision context

Users and agents need to understand quiet defaults, how to request full output, explicit targets, plan expiry, and unsupported providers/actions.

## Recommendation

Document concise examples for pass/fail/full checks and plan/apply package operations; add a provider/status diagnostic and deterministic ExtensionAPI integration.

## Execution steps

1. Update README and prompt guidance with quiet default and verbosity examples.
2. Add fake ExtensionAPI tests for schema/default/cancellation/progress.
3. Add availability-aware real Bun/uv/Zig check fixtures and fake package-manager apply tests.
4. Verify shell interception points to supported equivalents.
5. Run targeted/root gates, hygiene, and independent semantic/safety review.
6. Record deferred providers and rollback/migration guidance.

## Acceptance criteria

- Quiet default is documented and tested.
- Runtime, schemas, formatters, and structured details agree.
- Package apply docs require explicit target/plan/confirm.
- No fixture mutates the repository or leaves artifacts.
- Local gate/hygiene and final review pass.

## Stop conditions

- Docs imply bulk apply or hide provider limitations.
- Root failures caused by this work remain unresolved.
- Successful output remains noisy without explicit verbosity.

## Validation evidence

- [ ] Extension/CLI fixture tests:
- [ ] Quiet docs/examples review:
- [ ] Package/root validation:
- [ ] Hygiene/skipped CLIs:
- [ ] Final ownership/diff/`jj status`:

## Suggested implementation order summary

1. Freeze explicit workspace, quiet output, async execution, and plan/apply contracts.
2. Build canonical workspace identities and monorepo relationships.
3. Add cancellable checks with quiet successful output by default.
4. Add stale-safe single-target package mutation apply.
5. Close provider diagnostics, docs, integration tests, and repository acceptance.

## Agent prompt for phased execution

Implement `docs/plans/workspace-axi-production-readiness-plan.md` one phase at a time via `/workflow-implement-plan`. Keep the primary session orchestration-only, use temporary synthetic monorepos and fake managers, independently validate quiet failure visibility and target safety, and let only the primary orchestrator commit validated explicit filesets.

## Agent prompt for dynamic workflow execution

Convert this plan into one workflow per phase. Use `parallel(...)` for read-only manager research or disjoint runner/renderer/provider work after contracts freeze; serialize workspace identity, plan store, and schemas. Validators must compare output sizes, inspect structured-details parity, cancellation, explicit targeting, stale plans, and changed-state reporting. Subagents never commit.

## Non-goals

- Bulk package mutation across workspaces.
- Arbitrary shell checks or package commands.
- Automatic destructive rollback.
- Rust/Go/Swift/Java/Make providers in this milestone.
- Zig package mutation without an accepted safe CLI contract.
- Remote CI orchestration or replacing package managers.
- Suppressing failure evidence in quiet mode.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Quiet mode hides failure | bad decisions | golden failure/timeout/signal/truncation tests |
| Structured details lose evidence | downstream breakage | text/details parity tests |
| Ambiguous target | wrong package mutated | stable ID + explicit ambiguity error |
| Stale plan | unintended dependency change | manifest/lockfile/manager fingerprints |
| Package manager partial write | inconsistent workspace | pre/post inventory and truthful failure |
| Cancellation leaves process | leaked manager/check | async tree termination tests |
| Monorepo manager root wrong | wrong lockfile/workspace | membership/lockfile fixtures |
| Compatibility break from output option | callers fail | additive `full` mapping and schema tests |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Contracts and option naming accepted | Decision record | pending |
| Stable explicit workspace IDs | Discovery fixtures | pending |
| Ambiguity fails with candidates | Selector tests | pending |
| Quiet is default | Schema/renderer tests | pending |
| Passing checks suppress noise | Golden/output-size tests | pending |
| Failures remain actionable | Failure golden tests | pending |
| Structured details remain complete | Parity tests | pending |
| Checks cancel and report progress | Abort/integration tests | pending |
| Package apply targets one workspace | Broadcast-refusal tests | pending |
| Apply requires reviewed plan | Plan tests | pending |
| Stale manifest/lockfile invalidates | Fingerprint tests | pending |
| Supported managers are verified | Adapter fixtures | pending |
| Docs/schemas/runtime agree | Independent review | pending |
| Package/root gates and hygiene pass | Command evidence | pending |
