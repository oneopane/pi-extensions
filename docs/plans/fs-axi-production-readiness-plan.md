---
plan: FS AXI production-ready bounded inspection, continuation, and guarded mutations
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic shared/fs-axi tests, extension lifecycle tests, mutation safety fixtures, package typechecks/tests, root local gate, and generated-artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan evolves FS AXI from a primarily read-only MVP into a production-ready filesystem capability while preserving repository-relative path safety, protected knowledge-base boundaries, bounded output, and FFF fallback semantics. It assumes the current shared core remains headless, `packages/fs-axi` owns Pi registration/lifecycle, and generic content edits remain owned by `read`/`edit`/`write` rather than being duplicated here.

> **Claim to prove:** FS AXI can inspect large and unusual files efficiently, continue every bounded search truthfully, and apply a deliberately small set of filesystem operations through stale-safe plan/confirm semantics without escaping the workspace, following unsafe links, overwriting unexpectedly, or bypassing protected-domain tools.

## Before starting

Read completely:

1. `AGENTS.md`
2. `TESTING.md`
3. `packages/shared/AGENTS.md`
4. `packages/fs-axi/AGENTS.md`
5. `packages/fs-axi/README.md`
6. `packages/fs-axi/index.ts`
7. `packages/fs-axi/fff-search.ts`
8. `packages/shared/src/fs-axi/index.ts`
9. `packages/shared/src/fs-axi/fff.ts`
10. `packages/shared/src/axi/index.ts`
11. `packages/shared/test/fs-axi.test.ts`
12. `packages/fs-axi/test/fs-axi.test.ts`
13. `packages/fs-axi/test/fff-search.test.ts`
14. `packages/fs-axi/test/fff-search-native.test.ts`
15. `packages/fs-axi/test/fff-search-tool-native.test.ts`
16. Relevant protected-root guards in `packages/obsidian-axi/index.ts` and `packages/logseq/`
17. Pi SDK lifecycle/tool cancellation docs under `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/`

Before edits, inspect `jj_dashboard({view:"current"})` and `jj_changes({mode:"ownership"})`; stop if FS/shared paths overlap unrelated work.

## Scope and ownership boundaries

- `packages/shared/src/fs-axi` owns path resolution, inspection/search/mutation contracts, planning, execution primitives, and formatting-independent results.
- `packages/fs-axi` owns Pi schemas, FFF lifecycle, protected-root coordination, progress updates, and agent guidance.
- Content editing remains outside `fs_mutate`.
- Obsidian and Logseq roots remain protected; FS AXI must not become a bypass.
- This milestone supports only `mkdir`, `touch`, `copy`, `move`, and `remove` with explicit policies. Permissions, ownership, links, archives, mounts, and arbitrary shell operations are deferred.

## Confirmed implementation decisions

1. Read-only calls remain the default and never require confirmation.
2. Mutation uses a two-stage plan/apply contract; `dryRun:true` returns an opaque plan ID and exact inventory.
3. Apply requires `confirm:true` plus the reviewed plan ID; planless apply is rejected.
4. Plans bind canonical root, action, paths, source identity/metadata, destination state, recursion, overwrite policy, and expiry.
5. Overwrite is false by default; recursive removal requires an inventory and stronger confirmation semantics.
6. Symlinks are treated as links for mutation and never followed outside the root.
7. FFF remains an optimization. Fallback behavior must preserve query semantics and truthful totals.
8. All text modes are bounded; large range/tail inspection uses streaming/seeking rather than whole-file reads.
9. Protected-domain roots are denied before planning and again before apply.

## Open decisions to resolve first

- Whether plans are process-local or persisted under Pi-owned state for cross-call/reload apply; prefer process-local unless lifecycle evidence requires persistence.
- Exact overwrite vocabulary (`error`, `replace-file`) and whether directory replacement remains deferred.
- Cursor implementation for fallback engines: process-local snapshots versus stateless query offsets. It must expose invalidation/staleness truthfully.

## Agent execution rules

- Consume this plan through phase-scoped workflows when using `/workflow-implement-plan`.
- The primary agent/session is the orchestrator: launch workflows, review phase reports, request approvals, perform phase-level Jujutsu commits after validation, and decide whether to continue.
- Research, edits, validation, independent review, failure analysis, repair, and synthesis happen inside workflows.
- Execute file-changing steps in dependency order. Parallelize only read-only work or explicitly disjoint implementation after contracts are frozen.
- Do not begin dependent work until prerequisite acceptance passes or a deferral is recorded.
- After every step, run narrow validation, update docs/decision records when risks or milestones change, and inspect `jj status` and path-scoped diffs.
- Each phase workflow invokes an independent validation agent, permits one ordinary repair and at most one safety-focused repair, and returns a phase report.
- After a phase passes, the primary orchestrator reviews ownership/diff, commits explicit phase filesets with Jujutsu, and starts a fresh working change.
- Workflow subagents never commit; do not commit mid-phase or advance an unvalidated phase.
- Stop and report if validation still fails after the repair ceiling.

## Ground rule for every step and phase

1. Use synthetic temporary roots; never test destructive behavior against the repository.
2. Add red-capable tests before production mutation behavior.
3. Validate shared changes with `cd packages/shared && bun test test/fs-axi.test.ts`, `bun run typecheck:shared`, and `bun run typecheck:test:shared`.
4. Validate extension changes with `bun run test:fs-axi`, `bun run typecheck:fs-axi`, and `bun run typecheck:test:fs-axi`.
5. Final acceptance runs `bun run test:local-gate` and `bash scripts/check-generated-artifacts.sh`.
6. Independent validation checks realpath containment, symlink races, stale plans, overwrite refusal, cancellation, bounds, protected roots, and truthful truncation—not only happy paths.
7. Phase reports list changed files, commands/results, skipped tests, safety findings, decision records, important diff summary, and `jj status`.
8. Repair loops rerun the independent validator. Safety-contract uncertainty is a stop condition, not a repair-by-guessing case.

## Forbidden shortcuts

- No direct mutation without a reviewed plan ID.
- No recursive delete based only on a path string.
- No `rm`, `cp`, or `mv` shell construction.
- No containment check only before planning; revalidate immediately before apply.
- No following symlinks into or through destinations.
- No silent overwrite, partial-success claim, or exact-total claim from a bounded scan.
- No raw FFF cursor exposure or fallback restart disguised as continuation.
- No whole-file reads for large tail/range modes.
- No bypass of Obsidian/Logseq protections.
- No workflow subagent commits, skipped independent validation, or one unreviewable all-phase run.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-fs-contract-spikes` | pending | none | read-only spikes only | decision record, fixtures, shared types | frozen plan/cursor/inspection contracts |
| 2 | `step-2-streaming-inspection` | pending | Step 1 | no | shared inspect core/tests | streaming large-file inspection |
| 3 | `step-3-unified-continuation` | pending | Step 1 | disjoint after types freeze | shared search, FFF adapter, tests | truthful all-engine continuation |
| 4 | `step-4-guarded-mutations` | pending | Steps 1–2 | no | shared mutation service, extension schemas/tests | stale-safe mutation plan/apply |
| 5 | `step-5-fs-acceptance` | pending | Steps 2–4 | review analysis only | docs, integration tests | production closure evidence |

## Phase execution groups

Each phase workflow implements its steps, invokes an independent validation agent, runs the bounded repair loop if needed, and returns a phase report. The primary orchestrator commits the validated phase with Jujutsu before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and spikes | Step 1 | Freeze safety, cursor, streaming, and plan/apply semantics | decision accepted; red tests demonstrate current gaps | `fs-axi: define production safety contracts` |
| Phase 1 — Read path | Steps 2–3 | Implement streaming inspection and unified continuation | shared/extension tests and semantic review pass | `fs-axi: improve bounded reads and continuation` |
| Phase 2 — Mutation service | Step 4 | Implement guarded plan/apply filesystem operations | adversarial mutation suite and independent safety review pass | `fs-axi: add guarded filesystem mutations` |
| Phase 3 — Acceptance | Step 5 | Close docs, lifecycle tests, compatibility, and hygiene | local gate and final review pass | `fs-axi: document and validate production workflows` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `fs_axi_production_readiness`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with implementation agent(s), independent validation agent, repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-fs-contract-spikes`
  - Phase 1: `step-2-streaming-inspection`, `step-3-unified-continuation`
  - Phase 2: `step-4-guarded-mutations`
  - Phase 3: `step-5-fs-acceptance`
- `parallel-safe-work`:
  - Read-only cursor, symlink-race, and streaming API research.
  - Step 2 and Step 3 implementation only after shared contracts freeze and files are decomposed into disjoint modules.
  - Independent docs/test-gap analysis after production edits stop.
- `parallel-unsafe-work`:
  - Path containment and mutation-plan contracts.
  - Shared result types and formatter/schema changes.
  - Mutation apply and protected-root integration.
- `global-validation`:
  - `bun run test:fs-axi`
  - `bun run typecheck:fs-axi`
  - `bun run typecheck:test:fs-axi`
  - `bun run test:shared`
  - `bun run typecheck:shared`
  - `bun run test:local-gate`
  - `bash scripts/check-generated-artifacts.sh`
- `global-stop-conditions`:
  - Realpath/symlink safety cannot be proven across plan/apply.
  - Protected roots can be mutated through FS AXI.
  - Fallback continuation cannot preserve truthful semantics.
  - Required paths overlap unrelated changes.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-fs-contract-spikes` | 1 | Phase 0 | none | shared/extension FS sources and tests | decision record, fixtures, staged types | red tests, typechecks, contract review | research only | safety/cursor contract unresolved |
| `step-2-streaming-inspection` | 2 | Phase 1 | Step 1 | shared inspect implementation | shared inspect modules/tests | large sparse/binary/encoding fixtures | after contract freeze | bounds or portability unclear |
| `step-3-unified-continuation` | 3 | Phase 1 | Step 1 | FFF manager and fallback search | search/cursor modules/tests | engine-equivalence and stale-cursor tests | disjoint files only | fallback lies about continuation |
| `step-4-guarded-mutations` | 4 | Phase 2 | Steps 1–2 | path/storage guards and plan contract | mutation modules, schemas, tests | adversarial plan/apply suite | no | containment or atomicity unsafe |
| `step-5-fs-acceptance` | 5 | Phase 3 | Steps 2–4 | all changed files/docs | README/tests/decision status | package/root gates and hygiene | analysis only | docs/runtime mismatch |

### Workflow conversion notes

- Initial manifest extraction should return only the current phase objectives, ownership, files, validation, and stop conditions.
- `/workflow-implement-plan` runs one workflow per phase in table order.
- Use `parallel(...)` for read-only platform/cursor/symlink research and independent reviews.
- Use sequential `for ... of` implementation for shared contracts, path safety, mutation plans, and schemas.
- Validators check Phase 0 contract/red tests; Phase 1 bounds and engine equivalence; Phase 2 adversarial mutation safety; Phase 3 docs and full gates.
- Run repair only for localized defects; stop on unresolved containment, overwrite, protected-root, or stale-plan semantics.
- Final synthesis verifies tests, safety evidence, decisions, skipped platform checks, hygiene, and ownership.
- Workflow subagents do not commit. Only the primary orchestrator commits after successful phase validation.
- Resulting workflows write approved implementation files; review-only conversion must be explicitly requested.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- approval policy: approve Phase 0 decisions and any mutation-scope expansion before implementation
- fresh-session execution: fresh implementation and validation sessions per phase
- phase checkpoints: persist contract version, changed files, tests, safety findings, and stop reason
- phase commit policy: primary orchestrator only, explicit filesets, fresh change after each phase
- max iterations: one implementation, one ordinary repair, one safety repair per phase

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-fs-contract-spikes` | `packages/shared/src/fs-axi/index.ts`, `packages/fs-axi/index.ts`, `packages/fs-axi/fff-search.ts` | FS tests, protected-root guards | red fixtures and decision review | contract unresolved |
| `step-2-streaming-inspection` | `packages/shared/src/fs-axi/index.ts:595-647` | shared AXI helpers | sparse/large/binary tests | unbounded reads remain |
| `step-3-unified-continuation` | `packages/fs-axi/fff-search.ts`, `packages/shared/src/fs-axi/fff.ts` | fallback search tests | continuation equivalence | totals/cursors misleading |
| `step-4-guarded-mutations` | `packages/shared/src/fs-axi/index.ts:649-675`, `packages/fs-axi/index.ts:230-280` | Obsidian/Logseq protections | adversarial mutation suite | path race unsafe |
| `step-5-fs-acceptance` | `packages/fs-axi/README.md`, all changed tests | `TESTING.md` | local gate/hygiene | closure gaps remain |

## Phase 0 — Baseline and decisions

# Step 1 — Freeze production contracts and red-capable spikes

## Objective ID

`step-1-fs-contract-spikes`

## Description

Define exact inspection, continuation, mutation-plan, overwrite, recursion, protected-root, cancellation, and error semantics before implementation.

## Dependencies

Current FS core, FFF manager, shared path guards, and synthetic temporary-root fixtures.

## Parallelization and edit-safety

Read-only platform/spike work may parallelize; contract and shared-type writes are serialized.

## Inputs / files to read

The complete Before starting list, especially shared FS types and all FFF tests.

## Outputs / files to change

A focused decision record under `docs/decisions/`, red-capable fixtures/tests, and staged internal interfaces if required.

## Decision context

Current mutations are preview-only, fallback searches cannot continue, and text inspection reads whole files.

## Recommendation

Adopt versioned opaque plans and cursors, typed status/error results, and streaming inspection contracts with no safety regression.

## Execution steps

1. Specify supported/unsupported operations and overwrite/recursive rules.
2. Define plan contents, hash, TTL, stale checks, and apply result semantics.
3. Define cursor scope, snapshot/invalidation behavior, and known versus lower-bound totals.
4. Define binary/encoding/permission/change-during-read statuses.
5. Add tests that fail on current preview-only mutation, fallback continuation, and large whole-file reads.
6. Review protected-root integration and symlink attack cases.
7. Record accepted decisions and rejected alternatives.

## Acceptance criteria

- Contracts are explicit and independently reviewed.
- Red tests demonstrate each production gap.
- No design permits content editing or protected-root bypass.
- Affected typechecks pass.

## Stop conditions

- Cross-call plan storage or cursor semantics remain ambiguous.
- Safe recursive deletion cannot be bounded.
- Protected-root detection has no reusable enforcement seam.

## Validation evidence

- [ ] Decision record:
- [ ] Red tests:
- [ ] Symlink/protected-root review:
- [ ] Typechecks:
- [ ] Important diff and `jj status`:

## Phase 1 — Bounded read path

# Step 2 — Implement streaming and typed file inspection

## Objective ID

`step-2-streaming-inspection`

## Description

Replace whole-file range/tail reads with bounded streaming/seeking and add truthful handling for binary, encoding, permissions, and concurrent changes.

## Dependencies

Step 1 inspection contract.

## Parallelization and edit-safety

Serialized in shared inspect modules; extension formatter work follows result-type freeze.

## Inputs / files to read

`packages/shared/src/fs-axi/index.ts`, shared AXI truncation helpers, existing inspect tests.

## Outputs / files to change

Shared inspect modules/types/tests and extension schemas/formatting only if additive options are needed.

## Decision context

The current implementation reads every allowed text file before slicing requested lines.

## Recommendation

Use bounded byte scanning with explicit scan budgets; preserve accurate line numbers where knowable and report approximation/truncation otherwise.

## Execution steps

1. Decompose inspection from the monolithic shared module.
2. Implement bounded head/range/tail readers.
3. Add binary/NUL and encoding detection policy.
4. Detect metadata changes during reads and warn/fail according to contract.
5. Thread AbortSignal/progress where scans can be long.
6. Add sparse, huge-line, CRLF, Unicode, binary, permission, and race fixtures.

## Acceptance criteria

- Large range/tail requests do not load the complete file.
- Output and scan work are bounded and cancellable.
- Binary/encoding/error statuses are truthful.
- Existing behavior remains compatible for ordinary UTF-8 files.

## Stop conditions

- Accurate requested ranges require unbounded work without an explicit degraded result.
- Platform behavior cannot be tested deterministically.

## Validation evidence

- [ ] Streaming work-counter tests:
- [ ] Binary/encoding/race tests:
- [ ] Cancellation tests:
- [ ] Shared/package validation:
- [ ] Diff and `jj status`:

# Step 3 — Unify search continuation across engines

## Objective ID

`step-3-unified-continuation`

## Description

Provide opaque, query-bound continuation for supported FFF, rg, and TypeScript fallback paths with truthful totals and invalidation.

## Dependencies

Step 1 cursor contract.

## Parallelization and edit-safety

May proceed beside Step 2 only in disjoint modules after contracts freeze.

## Inputs / files to read

FFF manager/adapters, fallback content/path search, all search tests.

## Outputs / files to change

Search planner, cursor manager/adapters, result formatters, extension lifecycle, and tests.

## Decision context

A first FFF page can continue; fallback requests must restart and may produce different ordering.

## Recommendation

Use one process-scoped cursor service that records engine/query/root fingerprints and bounded pending state, rejecting stale/foreign cursors explicitly.

## Execution steps

1. Freeze deterministic fallback ordering.
2. Add paged fallback execution without rescanning unbounded results where possible.
3. Bind tokens to root, query, options, engine, and generation.
4. Bound cursor count/age/memory and lifecycle cleanup.
5. Add engine-equivalence, invalidation, root-change, cancellation, and total-relation tests.
6. Update prompts/docs to describe cursor lifetime.

## Acceptance criteria

- Every advertised continuation either works or fails explicitly.
- No cursor restarts silently.
- Totals and `hasMore` remain truthful.
- Cursor state is bounded and destroyed on lifecycle changes.

## Stop conditions

- Stable fallback order cannot be defined.
- Cursor state can grow without a hard bound.

## Validation evidence

- [ ] Cross-engine paging tests:
- [ ] Stale/foreign cursor tests:
- [ ] Lifecycle/memory-bound evidence:
- [ ] Package validation:
- [ ] Diff and `jj status`:

## Phase 2 — Guarded filesystem mutations

# Step 4 — Implement stale-safe plan/apply mutations

## Objective ID

`step-4-guarded-mutations`

## Description

Implement guarded application for mkdir, touch, copy, move, and remove with exact preconditions, protected-root checks, and bounded reporting.

## Dependencies

Step 1 contract and Step 2 metadata/identity primitives.

## Parallelization and edit-safety

Serialized; path resolution, plan store, execution, schemas, and safety tests are tightly coupled.

## Inputs / files to read

Shared path/storage utilities, current mutation preview, protected-domain guards, Pi tool confirmation patterns.

## Outputs / files to change

Shared mutation plan/store/executor modules, `packages/fs-axi/index.ts`, tests, README, and decision addenda.

## Decision context

Current `confirm` is ignored and no operation is applied.

## Recommendation

Dry-run creates a bounded immutable plan; confirm applies exactly that plan after revalidation and returns per-operation verification.

## Execution steps

1. Implement plan generation and bounded inventory.
2. Implement state fingerprints and expiry.
3. Revalidate canonical root, source/destination, links, protected roots, and overwrite immediately before apply.
4. Implement operations with atomic primitives where available and explicit partial-failure semantics otherwise.
5. Require enhanced confirmation for recursive removal.
6. Add race, symlink, stale, collision, permission, cross-device move, cancellation, and no-op tests.
7. Update shell guidance and docs.

## Acceptance criteria

- Planless, stale, foreign-root, expired, and changed-source applies fail.
- No operation escapes root or protected domains.
- Overwrite and recursion are explicit.
- Partial failures are never reported as total success.
- Adversarial shared and extension tests pass.

## Stop conditions

- TOCTOU/symlink containment cannot be mitigated adequately.
- Cross-device/partial operation semantics are unclear.
- Generic content edits leak into scope.

## Validation evidence

- [ ] Plan/apply tests:
- [ ] Race/symlink/protected-root tests:
- [ ] Cross-device/partial failure evidence:
- [ ] Independent safety review:
- [ ] Package validation and `jj status`:

## Phase 3 — Documentation and acceptance

# Step 5 — Close production acceptance and rollout guidance

## Objective ID

`step-5-fs-acceptance`

## Description

Align docs, schemas, prompts, lifecycle cleanup, compatibility tests, and repository validation.

## Dependencies

Steps 2–4 complete.

## Parallelization and edit-safety

Read-only review may parallelize after edits stop; fixes are serialized.

## Inputs / files to read

All changed files, FS README/AGENTS, TESTING, generated-artifact rules.

## Outputs / files to change

README, test gaps, decision/plan status, and narrowly justified testing docs.

## Decision context

Mutation and continuation behavior must be discoverable and not mistaken for unrestricted filesystem authority.

## Recommendation

Document defaults, examples, plan expiry, protected roots, failure recovery, bounds, and platform limitations; prove them through deterministic E2E registration/tool tests.

## Execution steps

1. Update README and prompt guidance.
2. Add fake ExtensionAPI lifecycle/tool tests.
3. Run targeted and root validation.
4. Run independent semantic/safety review.
5. Record known platform limitations and rollback guidance.

## Acceptance criteria

- Runtime, schemas, docs, and prompts agree.
- Package/root validation and hygiene pass.
- No generated plans/cursors enter the repo.
- Final review finds no critical/high safety issue.

## Stop conditions

- Docs overpromise atomicity, totals, or platform support.
- Root failures caused by this work remain unresolved.

## Validation evidence

- [ ] Targeted tests/typechecks:
- [ ] `bun run test:local-gate`:
- [ ] Hygiene:
- [ ] Independent review:
- [ ] Final diff/ownership/`jj status`:

## Suggested implementation order summary

1. Freeze safety, cursor, and inspection contracts with red tests.
2. Implement bounded streaming inspection.
3. Implement truthful continuation for every search engine.
4. Add guarded plan/apply mutation semantics.
5. Close docs, lifecycle, integration tests, and repository validation.

## Agent prompt for phased execution

Implement `docs/plans/fs-axi-production-readiness-plan.md` one phase at a time through `/workflow-implement-plan`. The primary session orchestrates only. Use synthetic temporary roots, validate every phase independently, stop on containment/protected-root uncertainty, and let only the primary orchestrator commit explicit validated filesets before starting the next phase.

## Agent prompt for dynamic workflow execution

Convert this plan with `/workflow-from-plan` into one workflow per phase. Parallelize only read-only spikes/reviews or Step 2/3 after contracts and edit scopes are disjoint. Serialize safety contracts and mutation work. Validators must test adversarial path/link races, bounds, cancellation, cursor truthfulness, and protected roots. Workflows write approved files; subagents never commit.

## Non-goals

- Generic content editing.
- chmod/chown/ACL/xattr operations.
- Creating symlinks/hard links.
- Archive extraction, mounts, remote filesystems, or arbitrary shell commands.
- Mutating Obsidian/Logseq through generic FS tools.
- Universal transactional guarantees across filesystems.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Symlink/TOCTOU escape | Writes outside root | apply-time realpath/identity checks and adversarial tests |
| Recursive delete too broad | Data loss | bounded inventory, separate confirmation, no silent truncation |
| Stale plan | Wrong target mutation | fingerprints, TTL, root binding, destination checks |
| Cross-device move partial failure | Data inconsistency | explicit fallback/verification or reject |
| Cursor resumes different query | Incorrect results | query/root/engine fingerprint |
| Streaming reader misreports lines | Bad agent edits | truthful approximation/truncation metadata |
| Protected-root bypass | Domain data corruption | deny at plan and apply, integration tests |
| Concurrent work mixed into commit | User work loss | ownership review and explicit phase filesets |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Production contracts accepted | Decision record | pending |
| Large inspection is bounded | Work-counter/sparse-file tests | pending |
| Binary/encoding/errors are truthful | Typed fixture tests | pending |
| All-engine continuation is truthful | Paging/equivalence tests | pending |
| Cursor state is bounded | Lifecycle tests | pending |
| Mutation requires reviewed plan | Plan/apply tests | pending |
| Stale/foreign plans fail | Fingerprint/TTL tests | pending |
| No root/protected-domain escape | Adversarial safety tests | pending |
| Recursive/overwrite semantics explicit | Contract and tests | pending |
| Cancellation propagates | Abort tests | pending |
| Docs/schemas/runtime agree | Independent review | pending |
| Package/root validation passes | Command evidence | pending |
| Hygiene and ownership pass | Script and Jujutsu evidence | pending |
