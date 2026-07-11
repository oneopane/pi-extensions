---
plan: fully-featured-jujutsu-axi
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: bun run typecheck:jujutsu-axi && bun run typecheck:test:jujutsu-axi && bun run test:jujutsu-axi; final gate bun run test:local-gate
default-vcs: jj
workflow-ready: true
---

# Fully featured Jujutsu AXI implementation plan

This plan assumes the existing `packages/jujutsu-axi` extension, its workspace-first design, and its current non-interactive safety posture remain the baseline. It turns the agreed direction into an executable program whose prerequisite is a supported `jj` binary on `PATH`; it does not authorize implementation, remote mutation, or changes to the repository’s default Jujutsu policy by itself.

> **Architectural/product claim:** A small intent-oriented Jujutsu interface backed by a deep, version-aware planning and execution module can cover the complete local, workspace, recovery, bookmark, and Git synchronization lifecycle while making direct CLI use exceptional rather than routine.

## Scope and milestone boundary

The milestone covers:

- truthful, goal-specific plans and binding plan application;
- complete bounded read/query/inspection coverage;
- local change creation, editing, reshaping, recovery, and verification;
- path- and hunk-aware session/workspace ownership;
- complete workspace, merge, and conflict lifecycles;
- bookmarks, tags, sparse paths, signing, file tracking, configuration inspection, and repository diagnostics;
- guarded Git fetch/push/remote and repository setup flows;
- operation-log recovery;
- capability/version detection, atomic durable state, auditability, and integration tests;
- compatibility adapters for the existing `jj_*` tools.

The milestone does not expose arbitrary shell strings, interactive diff/merge editors, unrestricted `jj run`, Gerrit upload, or opaque passthrough of unknown mutating subcommands. These remain explicit non-goals unless separately designed.

## Merge incident requirements

The 2026-07-10 `adaptive-workflow-model-orchestration` workspace merge exposed concrete acceptance defects that this plan must close:

1. Merge surveys must resolve the current workspace identity and calculate candidate ranges/commit counts instead of returning `"-"` and zero commits for resolvable workspaces.
2. Duplicate-then-rebase plans must capture the exact first/last duplicated change IDs and substitute them into every later phase; executable plans must never retain placeholders.
3. A partially applied merge plan must support inspect, resume, abort, and supersede operations without regenerating the plan or losing its audit history.
4. Conflict queries must accept a revision/change or plan phase and report conflicts in historical conflicted commits even when the current working copy is clean.
5. The conflict lifecycle must support beginning a guarded resolution change on the first conflicted commit, using ordinary repository tools or deterministic generators such as `bun install`, checking readiness, and squashing the resolution into the intended commit.
6. Descendant conflicts automatically resolved or abandoned by Jujutsu after a squash must be detected and recorded truthfully.
7. Bookmark finalization and creation of a new working change must be blocked while any planned commit remains conflicted or any prior phase is unverified.
8. The complete non-interactive equivalent of `new <conflict> → resolve/edit/generate → squash → bookmark set → new <bookmark>` must be representable through first-class intents.
9. Every phase must propagate concrete outputs to later phases and expose recovery guidance after partial failure.

These are release-blocking acceptance requirements, not optional examples.

## Before starting

Read in order:

1. `AGENTS.md`
2. `TESTING.md`
3. `.pi/skills/pi-extensions-testing/SKILL.md`
4. `packages/jujutsu-axi/AGENTS.md`
5. `packages/jujutsu-axi/README.md`
6. `packages/jujutsu-axi/DESIGN.md`
7. `docs/plans/jujutsu-axi/01-session-aware-jj-workflows.md`
8. `packages/jujutsu-axi/index.ts`
9. `packages/jujutsu-axi/src/core.ts`
10. `packages/jujutsu-axi/test/core.test.ts`
11. `packages/jujutsu-axi/skills/jujutsu-vcs/SKILL.md`
12. `packages/jujutsu-axi/skills/jujutsu-vcs/ADVANCED.md`
13. `packages/workflows/AGENTS.md` and the workflow execution model in `packages/workflows/README.md`
14. Upstream primary references:
    - `https://docs.jj-vcs.dev/latest/cli-reference/`
    - `https://docs.jj-vcs.dev/latest/revsets/`
    - `https://docs.jj-vcs.dev/latest/templates/`
    - `https://docs.jj-vcs.dev/latest/operation-log/`
    - `https://docs.jj-vcs.dev/latest/git-compatibility/`

Before coding, also capture the locally installed `jj version` and authoritative `jj help <command>` output for every command introduced in the current phase. The generated online CLI reference explicitly warns that local help is more authoritative.

## Confirmed implementation decisions

1. **Intent-oriented external interface.** Do not create one Pi tool per `jj` subcommand. Keep a compact surface centered on dashboard, query/inspect, changes/ownership, plan/apply, workspace, conflicts, bookmarks/remotes, operations, and repository diagnostics.
2. **Deep engine seam.** Pi registration is an adapter. Repository snapshots, queries, mutation intents, plans, preconditions, apply, verification, and recovery live behind a `JujutsuEngine` interface.
3. **CLI remains an internal adapter.** The extension may execute fixed `jj` argv arrays; agents must not construct or execute shell strings.
4. **Machine-readable output first.** Use explicit Jujutsu templates, including `json(...)` where supported, and centralized parsers. Human-oriented output must not drive safety decisions when a stable template is available.
5. **Plan/apply for risk.** History shaping, destructive operations, workspace mutation, bookmark movement, remote mutation, configuration mutation, and recovery require a stored plan, dry-run preview, explicit confirmation, stale-state validation, post-apply verification, and recovery metadata.
6. **Operation IDs are safety primitives.** Record the operation before and after every mutation and expose a recovery plan.
7. **No interactive commands.** `arrange`, `diffedit`, editor-driven split/resolve, and arbitrary merge-tool invocation are not exposed. Implement explicit non-interactive alternatives.
8. **Read-only long-tail coverage.** A typed `jj_query` accepts revsets/filesets and known query kinds, not shell arguments, so unusual inspection rarely requires Bash.
9. **Backward compatibility.** Existing tools remain temporarily and translate to the new engine. Misleading actions must fail explicitly until their replacement is implemented.
10. **Hunk ownership is advisory but guarded.** Content hashes and current-diff matching are required; unmatched or shared hunks are never silently attributed.
11. **Remote authentication is external.** The extension detects and reports authentication requirements but does not store credentials or implement interactive credential entry.
12. **No fallback Git mutation.** Git-backed and colocated repositories are managed through supported `jj git` operations; generic Git mutation is not introduced here.

## Agent execution rules

- When consumed by `/workflow-implement-plan`, implementation must run through one phase-scoped workflow per phase in `## Phase execution groups`.
- The primary agent/session is the orchestrator: it launches workflows, reviews phase reports and diffs, asks for approvals, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive work happens inside workflows: research, spikes, file edits, validation, independent review, failure analysis, repair loops, and synthesis.
- Execute file-changing steps in dependency order within each phase unless this plan explicitly marks their edit scopes as disjoint and parallel-safe.
- Parallelize only read-only research, review, validation analysis, or implementation steps with explicitly disjoint edit scopes.
- Do not begin a dependent step or phase until prerequisite acceptance criteria pass or are explicitly deferred in a decision record approved by the primary orchestrator.
- After each step, run the narrow validation listed for that step, update docs when status/risk/milestone distance changes, add spike or decision records for architectural decisions, and inspect `jj status` through the first-class Jujutsu tools.
- After each phase passes validation, the primary orchestrator must inspect `jj status`, review the complete phase diff, commit the phase with Jujutsu, and start the next phase from a clean/fresh working change.
- Workflow subagents must not commit. Do not commit mid-phase. Do not launch the next phase before the current phase is validated and committed.
- If validation still fails after the planned repair loop, stop and report the failure, evidence, affected files, and recovery options before continuing.
- Do not use direct `jj` through Bash from Pi. During implementation, use the current first-class `jj_*` tools; local integration fixtures may invoke `jj` internally from test code as the system under test.
- Do not overwrite unrelated user changes or generated state under `.pi`, `.pdw`, or `.ralph`.

## Ground rule for every step and phase

Each implementation step must:

1. Start with `jj_dashboard({view:"current"})` and, when ownership matters, `jj_changes({mode:"ownership"})`.
2. Add or update deterministic tests before declaring the step complete.
3. Run the narrowest relevant validation, normally:
   - `bun run typecheck:jujutsu-axi`
   - `bun run typecheck:test:jujutsu-axi`
   - `bun run test:jujutsu-axi`
4. Run broader validation when shared interfaces, root package metadata, or cross-extension hooks change:
   - `bun run typecheck:src`
   - `bun run typecheck:test`
   - affected package tests
5. Update `packages/jujutsu-axi/README.md`, `DESIGN.md`, and bundled skill documentation whenever supported actions, safety behavior, limitations, or next-step guidance changes.
6. Create a dated spike/decision record under `docs/plans/jujutsu-axi/` when an upstream-version difference, storage protocol, command semantic, or safety policy is decided.
7. Invoke an independent validation agent after implementation. That agent must inspect the acceptance criteria, tests, public schemas, safety properties, exact argv behavior, docs, and resulting diff; it must not rely only on the implementing agent’s summary.
8. If independent validation fails, run a bounded repair loop: diagnose, patch only the failed scope, rerun narrow tests, and request revalidation. Stop after two unsuccessful repair passes unless the primary orchestrator explicitly approves another pass.
9. Return a phase report containing completed objective IDs, files changed, decisions, validation commands/results, skipped tests, known risks, generated artifacts, and `jj status` summary.
10. After successful phase validation, leave the work uncommitted for the primary orchestrator. The orchestrator reviews the diff and commits once using the phase’s suggested message, then creates a fresh working change.
11. Before final acceptance, run `bun run test:local-gate`; report any unavailable external tool separately and do not substitute a real-model canary.

## Forbidden shortcuts

- Do not let workflow subagents commit or move bookmarks.
- Do not commit mid-phase or combine several unvalidated phases in one commit.
- Do not collapse all phases into one implementation workflow or one unreviewable change.
- Do not skip independent validation because unit tests passed.
- Do not retain misleading schema actions that silently perform a different operation.
- Do not implement a generic arbitrary `jj` argv or shell passthrough.
- Do not parse localized/decorated human output for mutation safety when templates can provide stable fields.
- Do not apply a plan without validating repository identity, operation ID, working-copy change, parents, affected revisions, and expected diff/bookmark state.
- Do not use `--ignore-immutable` as an automatic workaround.
- Do not implement interactive editor or merge-tool flows.
- Do not auto-resolve conflicts globally with “ours” or “theirs.”
- Do not push all bookmarks or delete remote bookmarks by default.
- Do not weaken direct-shell blocking before equivalent first-class coverage and acceptance evidence exist.
- Do not claim hunk ownership when hashes no longer match the current diff.
- Do not use real network remotes in deterministic tests; use local bare Git repositories.
- Do not introduce GitHub/Gerrit hosting behavior into the core Jujutsu engine.

## Dynamic workflow metadata

- **execution-mode:** `sequential-implementation-with-parallel-research`
- **recommended-workflow-name:** `fully_featured_jujutsu_axi`
- **requires-approval-before-execution:** `true`
- **phase-execution-model:** one workflow per phase, with implementation agent(s), independent validation agent(s), repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase
- **phase-groups:**
  - Phase 0: `jj-capability-baseline`
  - Phase 1: `jj-engine-contract`, `jj-template-adapter`, `jj-durable-plan-store`
  - Phase 2: `jj-read-surface`
  - Phase 3: `jj-local-change-lifecycle`, `jj-hunk-ownership`
  - Phase 4: `jj-workspace-conflict-lifecycle`, `jj-operation-recovery`
  - Phase 5: `jj-bookmark-remote-repository`
  - Phase 6: `jj-compatibility-docs-acceptance`
- **parallel-safe-work:**
  - read-only upstream command/version research in Phase 0;
  - fake-adapter fixture design and state-store threat analysis in Phase 1;
  - read-surface independent validation against disjoint fixture repositories;
  - documentation review and acceptance telemetry analysis in Phase 6.
- **parallel-unsafe-work:**
  - engine contract changes before adapters compile;
  - plan schema and apply protocol changes;
  - tool registration/schema edits in `packages/jujutsu-axi/index.ts`;
  - history-shaping, workspace merge, operation recovery, and remote apply implementation;
  - shared fixture repository mutation.
- **global-validation:** `bun run typecheck:jujutsu-axi && bun run typecheck:test:jujutsu-axi && bun run test:jujutsu-axi && bun run test:local-gate`
- **global-stop-conditions:** unsupported required Jujutsu semantics on the minimum supported version; inability to bind plans to stable repository state; unsafe remote behavior; nondeterministic integration fixtures; unresolved independent-validation failures; unrelated working-copy changes in the edit scope.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---:|---:|---|---|---|---|---|---|
| `jj-capability-baseline` | 1 | 0 | none | `DESIGN.md`, upstream CLI docs, current source/tests | capability spike and decision records | package tests unchanged; spike commands reproducible | Read-only research only | command semantics/version floor unresolved |
| `jj-engine-contract` | 2 | 1 | Step 1 | `index.ts`, `src/core.ts`, capability record | `src/engine/*`, contract tests | package typecheck/tests | No | contract cannot represent required preconditions/effects |
| `jj-template-adapter` | 3 | 1 | Step 2 | engine contracts, local `jj help` captures | `src/adapters/*`, parser fixtures/tests | package typecheck/tests plus real-repo reads | Research only | stable machine output unavailable for safety-critical fields |
| `jj-durable-plan-store` | 4 | 1 | Steps 2–3 | current plan/provenance code | `src/state/*`, `src/planning/*`, tests | concurrency/corruption/staleness tests | No | atomic locking or recovery model remains ambiguous |
| `jj-read-surface` | 5 | 2 | Steps 2–4 | dashboards/query code and templates | query/inspect/dashboard modules, schemas, docs | real-repo read matrix | Disjoint fixture validation only | query needs arbitrary argv or unbounded output |
| `jj-local-change-lifecycle` | 6 | 3 | Steps 2–5 | plan/apply engine and upstream command help | local intent planners/appliers, compatibility adapters, tests | mutation/recovery integration matrix | No | any action cannot be previewed or verified non-interactively |
| `jj-hunk-ownership` | 7 | 3 | Steps 4 and 6 | touch hooks, diff templates | ownership modules/hooks/tests | stale/shared/unmatched hunk tests | No | attribution cannot fail closed |
| `jj-workspace-conflict-lifecycle` | 8 | 4 | Steps 4, 6, 7 | workspace merge code/design | workspace/conflict planners/appliers/tests | resumable conflict/merge fixtures | No | partial phase cannot be recovered or resumed safely |
| `jj-operation-recovery` | 9 | 4 | Steps 4, 6, 8 | upstream operation-log docs | operation modules/tools/tests | undo/revert/restore fixtures | No | recovery could discard unacknowledged later operations |
| `jj-bookmark-remote-repository` | 10 | 5 | Steps 3, 4, 6, 9 | Git compatibility docs, adapter capabilities | bookmark/remote/repository modules/tools/tests | local bare remote and auth-failure tests | No | push target/deletion/non-FF effects cannot be enumerated |
| `jj-compatibility-docs-acceptance` | 11 | 6 | Steps 1–10 | all changed modules/docs/tests | registrations, docs, skill, acceptance records | package gate and `test:local-gate` | Docs review only | coverage target or independent acceptance not met |

### Workflow conversion notes

- The initial manifest-extraction subagent should read this plan, verify objective IDs and dependencies, inspect current `jj_dashboard` state, and return the selected phase plus exact edit scopes and validation commands.
- `/workflow-implement-plan` should run one phase at a time, never the entire plan in one workflow.
- Use `parallel(...)` for upstream read-only command research, architecture review, threat analysis, test-matrix review, and independent validation where agents do not edit overlapping files.
- Within each phase workflow, implement dependent steps with a sequential `for ... of` loop. Tool registration, engine contracts, storage schemas, and shared fixtures are serialized.
- The independent validation subagent must check the phase’s acceptance criteria, inspect raw diffs, verify exact argv/templates and fail-closed safety, rerun or review validation output, and identify misleading docs/schemas.
- Run the repair loop after any failed acceptance item or validation command. Stop after two failed repair/revalidation cycles and return a blocked phase report.
- The final synthesis/validation agent must check complete lifecycle coverage, backward compatibility, plan staleness, operation recovery, remote safety, docs accuracy, generated-artifact hygiene, and the acceptance matrix.
- Workflow subagents must not commit. Jujutsu commits are performed only by the primary orchestrator after successful phase validation.
- The converted workflow is file-changing only after explicit execution approval; `/workflow-from-plan` should initially produce a script for review.

## Ralph workflow metadata

This is an export aid. Ralph v3 canonical state belongs under `.ralph/<work-id>/` as structured JSON and must not be reconstructed by parsing this Markdown.

### Suggested workflow config

- **mode:** `research-plan-execute`
- **approval policy:** approve the plan before execution; require primary-orchestrator approval before Phase 5 remote mutation support and before any scope expansion.
- **fresh-session expectation:** start each phase in a fresh session after the prior phase is validated and committed.
- **phase checkpoints:** checkpoint after every step and hard checkpoint after independent phase validation.
- **phase commit policy:** one primary-orchestrator Jujutsu commit per validated phase; workflow workers never commit.
- **max iterations:** 40 overall, normally 4–7 iterations per phase; reflect every 5 iterations.
- **completion gate:** exact final validation command and output summary recorded in canonical Ralph state; required fixtures remain reproducible from a fresh shell.

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `jj-capability-baseline` | `packages/jujutsu-axi/DESIGN.md`, `packages/jujutsu-axi/index.ts:1-150`, `packages/jujutsu-axi/src/core.ts` | `README.md`, bundled skill, upstream docs | reproducible capability record | version floor undecided |
| `jj-engine-contract` | `packages/jujutsu-axi/index.ts:1-150`, `packages/jujutsu-axi/src/core.ts` | capability record, tests | package typecheck/tests | public intent model remains ambiguous |
| `jj-template-adapter` | `packages/jujutsu-axi/src/core.ts`, capability record | upstream templates/revsets docs | parser fixtures and real repo reads | safety fields require prose parsing |
| `jj-durable-plan-store` | `packages/jujutsu-axi/src/core.ts:180-330`, engine contracts | operation-log docs | concurrency/staleness tests | no atomic protocol |
| `jj-read-surface` | `packages/jujutsu-axi/index.ts:24-90`, engine/query contracts | README and skill | real-repo read matrix | unbounded/passthrough requirement |
| `jj-local-change-lifecycle` | `packages/jujutsu-axi/index.ts:73-140`, planning/apply contracts | upstream CLI help captures | mutation integration tests | non-interactive semantics unavailable |
| `jj-hunk-ownership` | `packages/jujutsu-axi/src/core.ts:250-340`, touch-hook registration | diff template fixtures | fail-closed attribution tests | stale ownership accepted |
| `jj-workspace-conflict-lifecycle` | `packages/jujutsu-axi/DESIGN.md:120-330`, workspace merge implementation | conflict docs/fixtures | resume/conflict tests | partial application unrecoverable |
| `jj-operation-recovery` | plan store and apply modules, operation-log docs | dashboard modules | undo/revert/restore tests | later operation loss not surfaced |
| `jj-bookmark-remote-repository` | adapter capabilities, Git compatibility docs | repository config and skill docs | local bare remote tests | remote effects not enumerable |
| `jj-compatibility-docs-acceptance` | all changed public interfaces and tests | root package/TESTING docs | package gates and local gate | acceptance matrix incomplete |

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---:|---|---|---|---|---|---|
| 1 | `jj-capability-baseline` | not started | none | read-only research | `docs/plans/jujutsu-axi/` | capability matrix, command inventory, decisions |
| 2 | `jj-engine-contract` | not started | 1 | no | new `src/engine/`, contract tests | engine interface and domain types |
| 3 | `jj-template-adapter` | not started | 2 | research only | new `src/adapters/`, fixtures | version-aware CLI adapter |
| 4 | `jj-durable-plan-store` | not started | 2, 3 | no | new `src/state/`, `src/planning/` | atomic store and plan/apply protocol |
| 5 | `jj-read-surface` | not started | 2–4 | fixture validation only | query/inspect/dashboard modules, `index.ts` | comprehensive bounded reads |
| 6 | `jj-local-change-lifecycle` | not started | 2–5 | no | planners/appliers, `index.ts`, tests | local mutation lifecycle |
| 7 | `jj-hunk-ownership` | not started | 4, 6 | no | ownership modules and hooks | hunk attribution and commit grouping |
| 8 | `jj-workspace-conflict-lifecycle` | not started | 4, 6, 7 | no | workspace/conflict modules | resumable workspace and conflict flows |
| 9 | `jj-operation-recovery` | not started | 4, 6, 8 | no | operation modules/tools | operation inspection and recovery |
| 10 | `jj-bookmark-remote-repository` | not started | 3, 4, 6, 9 | no | bookmark/remote/repository modules | synchronization and repository lifecycle |
| 11 | `jj-compatibility-docs-acceptance` | not started | 1–10 | docs review only | registrations, docs, skills, test harness | compatibility closure and acceptance evidence |

## Phase execution groups

Every phase workflow implements the listed phase, invokes an independent validation agent, loops through bounded repair if validation fails, and returns a phase report. Only after that report passes does the primary orchestrator inspect `jj status`, review the diff, perform the Jujutsu commit, and launch the next phase from a fresh working change.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---:|---|---|---|---|
| 0 | 1 | Research and capability baseline | decisions recorded; no unresolved command/version blockers | `docs: define full jujutsu capability baseline` |
| 1 | 2–4 | Core contracts, adapter, and durable safety foundation | engine tests, adapter fixtures, concurrency/staleness tests pass | `jujutsu: add engine and durable plan foundation` |
| 2 | 5 | Complete bounded read surface | real-repository read matrix and compatibility review pass | `jujutsu: complete query and inspection surface` |
| 3 | 6–7 | Local mutations and ownership | mutation/recovery and fail-closed ownership tests pass | `jujutsu: complete local change workflows` |
| 4 | 8–9 | Workspaces, conflicts, and recovery | resumable merge/conflict and operation recovery tests pass | `jujutsu: complete workspace and recovery lifecycle` |
| 5 | 10 | Bookmarks, remotes, and repository lifecycle | local bare-remote safety matrix passes; explicit approval obtained | `jujutsu: add guarded synchronization workflows` |
| 6 | 11 | Compatibility, docs, E2E, and acceptance closure | package gates and `bun run test:local-gate` pass | `jujutsu: finalize full lifecycle coverage` |

## Phase 0 — Baseline and decisions

# Step 1 — Establish capability, version, and acceptance baseline

## Objective ID

`jj-capability-baseline`

## Description

Inventory current extension behavior against the supported upstream Jujutsu command families, identify the minimum supported `jj` version, define capability detection, and turn “CLI use is exceedingly rare” into a measurable acceptance target.

## Dependencies

None.

## Parallelization and edit-safety

Read-only upstream research may run in parallel by command family. Synthesis and decision-record edits are serialized.

## Inputs / files to read

- `packages/jujutsu-axi/index.ts`
- `packages/jujutsu-axi/src/core.ts`
- `packages/jujutsu-axi/DESIGN.md`
- `packages/jujutsu-axi/README.md`
- bundled skill files
- upstream CLI, revset, template, operation-log, and Git compatibility docs
- local `jj version` and `jj help` output

## Outputs / files to change

- `docs/plans/jujutsu-axi/capability-matrix.md`
- `docs/plans/jujutsu-axi/decision-log.md`
- optional test fixture captures under `packages/jujutsu-axi/test/fixtures/help/`

## Decision context

The online CLI reference is generated and may differ from the installed binary. Newer Jujutsu releases include additional commands such as `bisect`, `arrange`, operation integration, tags, signing, sparse paths, and file tracking. The extension needs an explicit support taxonomy rather than accidental version dependence.

## Recommendation

Define three capability tiers:

1. fully modeled intent;
2. safe typed read-only long-tail query;
3. explicitly excluded interactive/arbitrary-execution behavior.

Set the acceptance target to at least 99% of observed Jujutsu intents served without direct CLI fallback, measured from blocked-shell/unhandled-intent telemetry after rollout.

## Execution steps

1. Capture current schemas and behavior, including known misleading actions.
2. Inventory upstream commands by read, local mutation, workspace, recovery, remote, configuration, interactive, and arbitrary-execution families.
3. Determine a minimum supported Jujutsu version and a latest-version test target.
4. Record per-version template/flag differences and fallback rules.
5. Define unsupported behavior: interactive editors, unrestricted `run`, Gerrit upload, and unknown mutation passthrough.
6. Define acceptance metrics and telemetry events for unhandled intents.
7. Obtain primary-orchestrator approval for the version floor and support taxonomy.

## Acceptance criteria

- Capability matrix maps every current upstream command family to a typed intent, read-only query, or explicit exclusion.
- Minimum/latest supported versions are documented.
- Known current schema/behavior mismatches are listed as blocking defects.
- Acceptance metric and measurement method are recorded.
- No implementation files are changed.

## Stop conditions

- Local and upstream command semantics conflict materially.
- Supporting the chosen version floor requires mutually incompatible public interfaces.
- Product ownership does not approve remote push or destructive recovery scope.

## Validation evidence

- [ ] Local `jj version` recorded.
- [ ] Relevant `jj help` captures recorded or reproducibly scripted.
- [ ] Capability matrix independently reviewed.
- [ ] Decision log updated.
- [ ] No package tests required or package tests still pass unchanged.
- [ ] `jj status` inspected; only plan/spike files changed.

## Phase 1 — Contracts and storage

# Step 2 — Define the Jujutsu engine and domain contracts

## Objective ID

`jj-engine-contract`

## Description

Create the deep module seam that represents repository snapshots, bounded queries, mutation intents, plans, preconditions, effects, apply results, verification, and recovery independent of Pi registration and subprocess details.

## Dependencies

Step 1 capability and version decisions.

## Parallelization and edit-safety

Serialized. This contract controls every later module and must stabilize before dependent edits.

## Inputs / files to read

- `packages/jujutsu-axi/index.ts`
- `packages/jujutsu-axi/src/core.ts`
- Step 1 capability matrix and decisions

## Outputs / files to change

- `packages/jujutsu-axi/src/engine/types.ts`
- `packages/jujutsu-axi/src/engine/engine.ts`
- `packages/jujutsu-axi/src/engine/errors.ts`
- `packages/jujutsu-axi/test/engine-contract.test.ts`

## Decision context

The current registration file combines tool schemas, command construction, parsing, state, and workflow logic. Adding command breadth directly would produce a shallow, difficult-to-test interface.

## Recommendation

Adopt a compact internal interface centered on `snapshot`, `query`, `plan`, `apply`, and `recover`. Model risk classes and structured errors explicitly; avoid exposing CLI flags through domain types.

## Execution steps

1. Define repository identity and immutable snapshot fields.
2. Define versioned query and mutation intent unions.
3. Define plan preconditions, predicted effects, commands-for-display, risk class, expiry, and verification requirements.
4. Define structured error codes including unsupported capability, ambiguous revision, immutable revision, conflict, stale plan, authentication required, timeout, and partial apply.
5. Define engine dependencies as injected adapters.
6. Add compile-time/exhaustiveness and contract tests.

## Acceptance criteria

- All Step 1 modeled capabilities fit without arbitrary argv fields.
- Every mutation intent has explicit risk, precondition, effect, verification, and recovery shapes.
- Engine contracts contain no Pi SDK types and no subprocess construction.
- Tests prove exhaustive intent handling and structured error stability.
- Package typecheck and tests pass.

## Stop conditions

- A required lifecycle cannot be represented without leaking command syntax.
- Repository identity or precondition semantics remain ambiguous.
- Contract size expands into one action per trivial CLI flag without deeper intent modeling.

## Validation evidence

- [ ] `bun run typecheck:jujutsu-axi`
- [ ] `bun run typecheck:test:jujutsu-axi`
- [ ] `bun run test:jujutsu-axi`
- [ ] Independent contract-depth review completed.
- [ ] Important interface diff summarized.
- [ ] `jj status` inspected.
- [ ] Decision records listed.

# Step 3 — Build the version-aware template CLI adapter

## Objective ID

`jj-template-adapter`

## Description

Replace scattered `spawnSync` and human-output parsing with an injected CLI adapter that detects capabilities, invokes fixed argv arrays, uses stable templates, bounds output, supports cancellation/timeouts, and normalizes results.

## Dependencies

Step 2 engine contracts.

## Parallelization and edit-safety

Upstream template research and fixture preparation may run in parallel. Adapter and parser implementation are serialized.

## Inputs / files to read

- `packages/jujutsu-axi/src/core.ts`
- Step 1 help captures
- Step 2 contracts
- upstream template and revset documentation

## Outputs / files to change

- `packages/jujutsu-axi/src/adapters/jj-cli.ts`
- `packages/jujutsu-axi/src/adapters/templates.ts`
- `packages/jujutsu-axi/src/adapters/capabilities.ts`
- `packages/jujutsu-axi/src/adapters/fake-jj.ts`
- `packages/jujutsu-axi/test/fixtures/jj/`
- adapter/parser tests

## Decision context

Current safety decisions parse `jj status` and workspace output intended for humans. Jujutsu templates expose structured commit and operation fields, including JSON serialization in supported versions.

## Recommendation

Use an async process runner with `--repository`, `--no-pager`, `--color=never`, fixed templates, separate bounded stdout/stderr, abort propagation, and process-tree termination. Centralize every version difference in the capability adapter.

## Execution steps

1. Implement version detection and capability mapping.
2. Implement fixed-command execution with abort, timeout, and output caps.
3. Define stable templates for commits, parents, bookmarks, tags, operations, workspace heads, conflicts, and file annotations.
4. Normalize template output into domain records.
5. Add fake adapter support for deterministic engine tests.
6. Add real temporary-repository read tests for each template family.
7. Retain bounded raw diagnostics without using them for safety decisions.

## Acceptance criteria

- Safety-critical reads do not parse decorative/localized output where a template exists.
- No adapter method accepts a shell command string or arbitrary argv array from tool input.
- Abort and timeout terminate the process and return structured errors.
- Minimum/latest capability fixtures pass.
- Existing read behavior remains compatible through temporary adapters.

## Stop conditions

- Required fields cannot be obtained stably on the chosen minimum version.
- Process cancellation leaks child processes.
- Template output cannot be bounded or parsed deterministically.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Real temporary-repository read tests pass.
- [ ] Timeout/cancellation test passes.
- [ ] Minimum/latest fixture results recorded.
- [ ] Independent adapter safety review completed.
- [ ] `jj status` inspected.

# Step 4 — Implement atomic durable state and binding plan/apply

## Objective ID

`jj-durable-plan-store`

## Description

Replace timestamp-only plan IDs and direct JSON writes with versioned atomic storage, locking, repository identity, binding preconditions, resumable phase state, audit records, and corruption/expiry handling.

## Dependencies

Steps 2 and 3.

## Parallelization and edit-safety

Serialized. State schemas and apply semantics are shared by every mutation.

## Inputs / files to read

- plan, touch, and selection functions in `packages/jujutsu-axi/src/core.ts`
- Step 2 plan types
- Step 3 adapter capabilities
- upstream operation-log documentation

## Outputs / files to change

- `packages/jujutsu-axi/src/state/store.ts`
- `packages/jujutsu-axi/src/state/schema.ts`
- `packages/jujutsu-axi/src/state/locking.ts`
- `packages/jujutsu-axi/src/planning/plan.ts`
- `packages/jujutsu-axi/src/planning/apply.ts`
- migration/concurrency/staleness tests

## Decision context

Current state uses append/direct writes under a path hash and plans are not bound to operation, working-copy, parent, diff, or bookmark state. Concurrent Pi sessions can race.

## Recommendation

Store a canonical repo identity plus schema version, checksum, creation/expiry times, operation precondition, intent, predicted effects, phase state, and audit events. Use lock + temp file + fsync/rename where supported, and fail closed on corruption.

## Execution steps

1. Define state schemas and migration policy.
2. Define canonical repository identity beyond path alone.
3. Implement atomic write, lock acquisition timeout, checksum, quarantine, and retention.
4. Implement plan creation from a snapshot.
5. Validate all preconditions before apply.
6. Capture operation ID before/after apply and verification results.
7. Represent partial apply and resumable phases explicitly.
8. Add concurrent writer, stale plan, corruption, expiry, and wrong-repo tests.

## Acceptance criteria

- Two concurrent sessions cannot silently lose or corrupt plan/provenance updates.
- Plans reject operation, workspace, change, parent, diff, bookmark, or repository drift relevant to the intent.
- Partial applies are inspectable and never reported as success.
- Every successful mutation result includes previous/new operation IDs and recovery guidance.
- Existing v1 records are migrated or read compatibly according to the decision record.

## Stop conditions

- Cross-process locking cannot be made portable for supported platforms.
- Repository identity is path-only after review.
- Apply can mutate before durable intent/precondition recording.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Concurrent writer tests pass.
- [ ] Stale/corrupt/wrong-repo tests pass.
- [ ] Migration evidence recorded.
- [ ] Independent failure-mode review completed.
- [ ] `jj status` inspected.

## Phase 2 — Read, query, and inspection surface

# Step 5 — Complete dashboard, query, and focused inspection coverage

## Objective ID

`jj-read-surface`

## Description

Implement comprehensive bounded read capabilities so status, log, show, diff, interdiff, file history/show/annotate/search, evolog, operation inspection, bookmarks/tags/remotes, workspaces, conflicts, revsets, filesets, and health diagnostics do not require CLI fallback.

## Dependencies

Steps 2–4.

## Parallelization and edit-safety

Core query implementation and tool registration are serialized. Independent fixture validation by query family may run in parallel after implementation.

## Inputs / files to read

- current dashboard and changes handlers in `packages/jujutsu-axi/index.ts`
- engine/adapter/store contracts
- upstream read command help

## Outputs / files to change

- `packages/jujutsu-axi/src/query/query.ts`
- `packages/jujutsu-axi/src/query/inspect.ts`
- `packages/jujutsu-axi/src/query/dashboard.ts`
- `packages/jujutsu-axi/src/rendering.ts`
- `packages/jujutsu-axi/index.ts`
- query integration tests and docs

## Decision context

A long-tail read tool is necessary because revsets/filesets are expressive and enumerating every useful query as a separate action would remain shallow. It must not become arbitrary CLI passthrough.

## Recommendation

Expose `jj_dashboard`, `jj_query`, and `jj_inspect`. `jj_query` accepts known query kinds plus validated revset/fileset expressions and bounded rendering options; `jj_inspect` returns structured focused objects.

## Execution steps

1. Define schemas for dashboard, query, and inspection.
2. Implement canonical snapshot and health aggregation.
3. Add stack, divergence, immutable, conflict, colocated Git, and remote status diagnostics.
4. Add change/commit/file/operation inspection.
5. Add bounded revset/fileset evaluation with ambiguity/cardinality reporting.
6. Add stable pagination/continuation where result sets can exceed bounds.
7. Map existing `jj_workspace` and read-only `jj_changes` behavior through compatibility adapters.
8. Update docs and skill guidance.

## Acceptance criteria

- Capability matrix read intents are covered except explicit exclusions.
- Arbitrary revset/fileset expressions cannot inject command flags or shell syntax.
- All outputs are bounded, structured in `details`, and report truncation/continuation.
- Ambiguous revisions fail explicitly.
- Real fixture tests cover divergent changes, conflicts, bookmarks/remotes, workspaces, operations, and file history.
- Existing dashboard compatibility tests pass.

## Stop conditions

- A query requires arbitrary argv exposure.
- Pagination cannot remain stable across repository drift without cursor invalidation.
- A read command unexpectedly mutates relevant repo state without documented snapshot semantics.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Real-repository read matrix passes.
- [ ] Bounds/cursor/ambiguity tests pass.
- [ ] Independent schema and injection review completed.
- [ ] README/skill updated.
- [ ] `jj status` inspected.

## Phase 3 — Local change lifecycle and ownership

# Step 6 — Implement complete guarded local change management

## Objective ID

`jj-local-change-lifecycle`

## Description

Implement goal-specific planning and guarded application for commit, new, edit, describe/metaedit-equivalent fields, split, squash, absorb, duplicate, rebase, parallelize, simplify parents, abandon, restore, revert, fix, file tracking/chmod, sparse paths, signing/unsigning, and local bookmarks/tags where supported.

## Dependencies

Steps 2–5.

## Parallelization and edit-safety

Serialized by mutation family because planners share apply and verification semantics. Read-only upstream research may run in parallel.

## Inputs / files to read

- current `jj_plan`, `jj_commit`, and `jj_change` handlers
- engine, adapter, and store modules
- command-specific local `jj help` captures

## Outputs / files to change

- `packages/jujutsu-axi/src/planning/local-change.ts`
- `packages/jujutsu-axi/src/planning/files.ts`
- `packages/jujutsu-axi/src/planning/sparse-signing.ts`
- `packages/jujutsu-axi/index.ts`
- compatibility and real-repository mutation tests

## Decision context

Current `jj_plan` returns one generic commit plan for several goals, session commit throws, and squash is advertised but deferred. Fully featured coverage requires truthful intent-specific behavior and recovery.

## Recommendation

Route all mutations through `jj_plan` + `jj_apply`; retain `jj_commit` and `jj_change` as compatibility adapters. High-risk actions require impact summaries and stronger confirmation but use the same apply protocol.

## Execution steps

1. Fix goal-specific commit/describe/split/handoff plans first.
2. Implement session/fileset/planned commit semantics.
3. Implement non-interactive split and squash with explicit revisions/filesets.
4. Add edit/new/describe, absorb, duplicate, rebase, parallelize, and simplify-parent intents.
5. Add abandon, restore, and revert with impact and recovery plans.
6. Add fix and file metadata/tracking operations using known tools/config only.
7. Add sparse path and signing operations with capability/config checks.
8. Add local bookmark/tag operations or shared intent modules consumed by Step 10.
9. Verify every action against predicted effects and operation IDs.

## Acceptance criteria

- No advertised action silently performs another action or throws as an intentional placeholder.
- Every capability-matrix local mutation is implemented or explicitly excluded with a structured reason.
- Immutable revisions are refused by default.
- Destructive/history-shaping actions show affected revisions/files/bookmarks and recovery operation.
- Cancellation/partial failure is surfaced accurately.
- Real-repository tests cover success, stale plan, ambiguity, conflicts, immutable revisions, and recovery.

## Stop conditions

- An operation requires an interactive editor.
- Exact affected revisions/files cannot be previewed.
- Verification cannot distinguish success from partial application.
- Implementation would require automatic `--ignore-immutable`.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Local mutation matrix passes.
- [ ] Stale/immutable/partial-failure tests pass.
- [ ] Recovery metadata inspected.
- [ ] Independent mutation-safety review completed.
- [ ] Docs and skill updated.
- [ ] `jj status` inspected.

# Step 7 — Add hunk-level ownership and reviewed commit grouping

## Objective ID

`jj-hunk-ownership`

## Description

Extend provenance from paths to content-hashed diff hunks, reconcile touches against the current diff, classify ownership fail-closed, and generate reviewable commit groups for current-session commits.

## Dependencies

Steps 4 and 6; existing write/edit tool event hooks must be understood before changing attribution.

## Parallelization and edit-safety

Serialized because global tool-call hooks and ownership records are shared. Independent algorithm review may run in parallel.

## Inputs / files to read

- touch logging and `classifyOwnership` in `src/core.ts`
- Pi tool-call/write/edit event shapes used elsewhere in the repo
- current diff template support

## Outputs / files to change

- `packages/jujutsu-axi/src/ownership/records.ts`
- `packages/jujutsu-axi/src/ownership/hunks.ts`
- `packages/jujutsu-axi/src/ownership/groups.ts`
- registration hooks in `packages/jujutsu-axi/index.ts`
- ownership fixtures/tests

## Decision context

Path-level attribution cannot distinguish independent edits by different sessions in the same file. Hunk attribution can improve safety but must not claim ownership after context changes.

## Recommendation

Record path, normalized old/new ranges, content/context hash, operation/workspace/change/session IDs, and source tool. Reconcile against the current diff and classify unmatched hunks as unattributed. Never auto-commit shared/unmatched hunks.

## Execution steps

1. Define versioned hunk-touch records and migration/coexistence with path records.
2. Capture candidate touches from write/edit/domain tools without storing unbounded content.
3. Parse current diff hunks through a stable adapter.
4. Match by path, hashes, and bounded context with deterministic confidence rules.
5. Classify current/other/shared/unattributed hunks.
6. Generate commit groups and plan inputs; support explicit human overrides recorded in the plan.
7. Add tests for shifted lines, rewritten hunks, overlapping sessions, generated files, renames, and stale records.

## Acceptance criteria

- Session commit includes only confidently current-session hunks or explicitly approved filesets.
- Shared, stale, ambiguous, and unmatched hunks fail closed.
- Provenance records are bounded and do not store sensitive full-file content.
- Commit grouping is deterministic for the same snapshot.
- Path-level fallback remains conservative on unsupported cases.

## Stop conditions

- Tool hooks cannot provide enough evidence without invasive cross-package changes.
- Hunk application requires an unsafe temporary patch workflow.
- Matching heuristics produce nondeterministic ownership.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Hunk ownership fixture matrix passes.
- [ ] Privacy/bounds review completed.
- [ ] Independent false-attribution review completed.
- [ ] Cross-package changes and validation listed.
- [ ] `jj status` inspected.

## Phase 4 — Workspaces, conflicts, and recovery

# Step 8 — Complete resumable workspace and conflict lifecycles

## Objective ID

`jj-workspace-conflict-lifecycle`

## Description

Finish workspace select/create/rename/forget/update-stale/cleanup/handoff, duplicate-then-rebase merge plans, duplicate mapping, phased apply, conflict inspection, guarded resolution changes, finalization, verification, and restart-safe resume.

## Dependencies

Steps 4, 6, and 7.

## Parallelization and edit-safety

Serialized because workspace and merge phase state is shared. Independent conflict fixture design may run in parallel before edits.

## Inputs / files to read

- `packages/jujutsu-axi/DESIGN.md`
- current workspace/merge/conflict handlers
- state/apply engine
- upstream workspace/rebase/duplicate/resolve/squash help

## Outputs / files to change

- `packages/jujutsu-axi/src/workspace/manage.ts`
- `packages/jujutsu-axi/src/workspace/merge.ts`
- `packages/jujutsu-axi/src/conflicts/inspect.ts`
- `packages/jujutsu-axi/src/conflicts/resolve.ts`
- tool schemas/compatibility adapters
- workspace/conflict integration tests

## Decision context

The existing design already establishes duplicate-then-rebase for foreign workspace changes and phased conflict handling. Current implementation does not fully substitute duplicate outputs or prove interruption-safe resume.

## Recommendation

Treat each phase as a state transition with preconditions, captured outputs, resulting operation ID, and verification. Stop on any conflict or unexpected graph movement and require a new snapshot before resume.

## Execution steps

1. Complete all workspace lifecycle intents and path safety.
2. Generate merge surveys from structured workspace/change data.
3. Store explicit workspace order and candidate ranges.
4. Capture duplicate output mappings and substitute exact IDs.
5. Apply rebase steps one at a time with operation checkpoints.
6. Add revision- and plan-phase-scoped base/side/context conflict inspection that works when the current working copy is clean.
7. Implement resolution-change begin/readiness/squash without interactive tools. Beginning resolution must create a guarded working change on the first conflicted commit and permit normal file tools and deterministic generators (including lockfile regeneration) within that working copy.
8. After resolution squash, re-snapshot the full planned stack, record conflicts Jujutsu resolved or abandoned in descendants, and reject any unexpected graph movement.
9. Finalize bookmark/new-working-change only when explicitly planned and only after every candidate is conflict-free and every prior phase is verified.
10. Add explicit inspect, resume, abort, and supersede intents for partial plans; preserve the original audit trail and operation IDs.
11. Add cleanup and handoff summaries.
12. Test interruption after every phase and resume from a new process.
13. Add an end-to-end regression fixture reproducing survey range inference, duplicate ID substitution, a generated `bun.lock` conflict, resolution squash, descendant conflict clearing, guarded bookmark movement, and a clean new working change.

## Acceptance criteria

- Workspace lifecycle does not require direct CLI for modeled actions, including the complete `new → resolve/edit/generate → squash → bookmark set → new` resolution/finalization sequence.
- Merge surveys resolve the current workspace, candidate ranges, and commit counts; resolvable values never degrade to `"-"` or zero without a structured diagnostic.
- Foreign workspace changes are never directly rebased when duplication is required.
- Duplicate mappings are durable and verified, concrete first/last IDs are propagated into every dependent phase, and no executable command contains unresolved placeholders.
- Merge plans survive Pi restart, reject stale graph state, and can be inspected, resumed, aborted, or superseded after any completed phase without discarding audit history.
- Conflict listing can target a revision or plan phase and reports historical conflicts even when `@` is clean.
- Conflicts stop automation; resolution begin validates the target/parent and establishes the correct working copy, ordinary file tools and deterministic generators can produce the resolution, and readiness/squash validates files and target change.
- Resolution squash records descendant conflicts automatically resolved or abandoned by Jujutsu and fails on unexpected remaining or newly introduced conflicts.
- Finalization cannot move a bookmark or create the next working change before all planned phases verify and the entire candidate stack is conflict-free.
- The generated-lockfile regression fixture completes without direct CLI fallback and ends with the target bookmark at the planned tip and a clean empty working change.

## Stop conditions

- A partial phase cannot be reconstructed from operation and plan state.
- Duplicate output cannot be mapped deterministically.
- Conflict resolution would require automatic global side selection.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Multi-workspace merge fixtures pass, including current-workspace identity, inferred ranges, and nonzero commit counts.
- [ ] Duplicate mapping/substitution tests prove no executable placeholder survives a completed duplicate phase.
- [ ] Revision-scoped conflict inspection works while the current working copy is clean.
- [ ] Conflict/resolution fixtures pass, including deterministic `bun.lock` regeneration and descendant conflict clearing.
- [ ] Restart/resume/abort/supersede matrix passes after every merge phase.
- [ ] Finalization guards reject conflicted or unverified stacks and the successful path creates a clean empty working change.
- [ ] Independent graph-safety review completed.
- [ ] Docs and skill updated.
- [ ] `jj status` inspected.

# Step 9 — Add operation-log inspection and guarded recovery

## Objective ID

`jj-operation-recovery`

## Description

Expose operation log/show/diff and guarded undo, redo, operation revert, and operation restore with impact analysis and protection against silently discarding later operations.

## Dependencies

Steps 4, 6, and 8.

## Parallelization and edit-safety

Serialized. Recovery semantics affect every mutation and plan record.

## Inputs / files to read

- upstream operation-log docs and local operation help
- state/apply modules
- dashboard operation view

## Outputs / files to change

- `packages/jujutsu-axi/src/operations/query.ts`
- `packages/jujutsu-axi/src/operations/recover.ts`
- `packages/jujutsu-axi/index.ts`
- operation recovery tests/docs

## Decision context

Jujutsu records repository views in an operation log and supports undo, redo, revert, and restore. Restore can discard later repository views and therefore requires stronger impact visibility than ordinary mutation.

## Recommendation

Expose read operations directly and mutation operations through plans. Show the selected operation, descendants/later operations, workspace/bookmark/head differences, and exact recovery path before apply.

## Execution steps

1. Add structured operation list/show/diff queries.
2. Plan and apply last-operation undo/redo with current-operation validation.
3. Plan arbitrary operation revert with affected view summary.
4. Plan operation restore with explicit acknowledgement of later operations.
5. Detect divergent operations and block simplistic recovery.
6. Link every mutation result to operation inspection/recovery next steps.
7. Add local fixtures for undo, redo, revert, restore, divergence, and stale plans.

## Acceptance criteria

- Operation queries are bounded and structured.
- Recovery plans enumerate later operations and affected refs/workspaces.
- Restore requires stronger confirmation than ordinary mutation.
- Stale current-operation plans fail.
- Recovery results verify the resulting operation/view.

## Stop conditions

- Later operations cannot be enumerated reliably.
- Restore can proceed without explicit data-loss acknowledgement.
- Divergent operations are collapsed automatically.

## Validation evidence

- [ ] Package typecheck/tests pass.
- [ ] Operation recovery matrix passes.
- [ ] Divergence/staleness tests pass.
- [ ] Independent recovery impact review completed.
- [ ] Documentation updated.
- [ ] `jj status` inspected.

## Phase 5 — Bookmarks, remotes, and repository lifecycle

# Step 10 — Add guarded bookmarks, Git synchronization, and repository diagnostics

## Objective ID

`jj-bookmark-remote-repository`

## Description

Complete bookmark/tag management, remote tracking, fetch, push planning/application, Git import/export/colocation status, remote administration, repository discover/init/clone, config inspection/guarded mutation, version/capabilities, and doctor diagnostics.

## Dependencies

Steps 3, 4, 6, and 9. Requires explicit primary-orchestrator approval before implementation because this phase adds remote mutation.

## Parallelization and edit-safety

Serialized for implementation. Read-only remote/config command research and test design may run in parallel.

## Inputs / files to read

- Step 1 capability matrix
- Git compatibility docs
- local bookmark/tag/git/config/help captures
- adapter, plan/apply, and operation modules

## Outputs / files to change

- `packages/jujutsu-axi/src/bookmarks/manage.ts`
- `packages/jujutsu-axi/src/remotes/manage.ts`
- `packages/jujutsu-axi/src/remotes/sync.ts`
- `packages/jujutsu-axi/src/repository/manage.ts`
- `packages/jujutsu-axi/src/repository/doctor.ts`
- tool schemas, tests, docs, skill

## Decision context

Without fetch/push/bookmark/repository support, agents still need the CLI for routine collaboration. Remote operations have effects outside the local operation log and cannot be made safe solely through `--no-integrate-operation` or local undo.

## Recommendation

Make fetch explicit but lower risk; make push plan-based and enumerate exact local/remote bookmark effects, new/deleted/non-fast-forward changes, commits, remote, and authentication status. Never default to all bookmarks or deletion.

## Execution steps

1. Implement bookmark/tag list/create/move/rename/delete/track/untrack with impact plans.
2. Implement remote list/add/rename/remove/set-url with secret-safe rendering.
3. Implement fetch with remote/bookmark targeting and post-fetch divergence report.
4. Implement push preview from explicit bookmarks/changes.
5. Implement confirmed push with new/deleted/non-FF safeguards and post-push verification.
6. Add Git import/export and colocation diagnostics.
7. Add discover/version/capabilities/doctor.
8. Add guarded init/clone and limited typed config get/list/set/unset.
9. Use local bare Git remotes for deterministic tests; test authentication failure without real credentials.

## Acceptance criteria

- Push never defaults to all bookmarks and never silently deletes remote state.
- Preview enumerates remote, bookmarks, commits, new/deleted/non-FF effects, and expected tracking changes.
- Authentication failure is bounded and classified without hanging.
- Remote URLs and config output are redacted appropriately.
- Local bare-remote tests cover fetch, push, tracking, rejection, and verification.
- Init/clone/config mutations use plan/apply and safe paths/keys.
- Doctor reports version, capabilities, repo backend, colocation, workspace health, stale plans, and remote readiness.

## Stop conditions

- Push effects cannot be enumerated before mutation.
- Tests require a real network remote or credentials.
- Authentication can invoke an unbounded interactive prompt.
- Config mutation would accept arbitrary editor/command execution configuration.

## Validation evidence

- [ ] Explicit phase approval recorded.
- [ ] Package typecheck/tests pass.
- [ ] Local bare-remote matrix passes.
- [ ] Authentication timeout/failure tests pass.
- [ ] Secret-redaction review completed.
- [ ] Independent remote-safety review completed.
- [ ] Docs and skill updated.
- [ ] `jj status` inspected.

## Phase 6 — Compatibility, E2E, and acceptance closure

# Step 11 — Complete registration, compatibility, telemetry, docs, and acceptance

## Objective ID

`jj-compatibility-docs-acceptance`

## Description

Finalize the compact external tool surface, route old tools through compatibility adapters, add deterministic Pi and real-repository E2E coverage, measure unsupported-intent escape hatches, update documentation, and close the acceptance matrix.

## Dependencies

Steps 1–10.

## Parallelization and edit-safety

Tool registration and compatibility edits are serialized. Documentation audit, test-matrix review, and telemetry analysis may run in parallel when they do not edit the same files.

## Inputs / files to read

- all new modules and tests
- `packages/jujutsu-axi/index.ts`
- package README/DESIGN/skills
- `TESTING.md`
- dummy-model testing guidance

## Outputs / files to change

- `packages/jujutsu-axi/index.ts`
- `packages/jujutsu-axi/README.md`
- `packages/jujutsu-axi/DESIGN.md`
- bundled skill files
- `packages/jujutsu-axi/test/` E2E fixtures
- optional root test scripts if justified
- `docs/plans/jujutsu-axi/acceptance-report.md`

## Decision context

The desired final interface is compact: dashboard, query, inspect, changes, plan, apply, workspace management, conflicts, bookmarks/remotes, operations, and repository diagnostics. Existing specialized tools should remain compatibility adapters until a documented deprecation window closes.

## Recommendation

Register the new tools with concise schemas and use the engine as the only implementation seam. Add telemetry for blocked direct `jj` shell attempts and unsupported intents, storing bounded category data rather than command contents by default.

## Execution steps

1. Finalize external schemas and prompt guidance.
2. Route old `jj_workspace`, `jj_commit`, `jj_change`, and merge tools through engine intents or compatibility adapters.
3. Remove or explicitly reject obsolete misleading actions.
4. Add Pi SDK/dummy-model tests for registration, planning, confirmation, errors, and next-step guidance.
5. Add complete temporary-repository lifecycle scenarios.
6. Add bounded unsupported-intent and shell-block telemetry with opt-out/configuration.
7. Update README, design, skill, advanced guidance, and testing docs.
8. Run independent standards/spec/security review.
9. Run package gates and `bun run test:local-gate`.
10. Produce acceptance report and rollout/deprecation guidance.

## Acceptance criteria

- External surface covers the agreed lifecycle without arbitrary passthrough.
- Existing supported calls remain compatible or have explicit documented migration errors.
- Every mutation has plan, preview, confirm, stale validation, verification, operation IDs, and recovery guidance.
- Deterministic E2E covers read, local mutation, ownership, workspace/conflict, recovery, and remote flows.
- Documentation accurately distinguishes supported, capability-gated, and excluded behavior.
- Acceptance report demonstrates coverage of at least 99% of the agreed intent inventory; live telemetry target is defined for post-rollout confirmation.
- `bun run test:local-gate` passes or any environment-only skip is explicitly approved.

## Stop conditions

- Independent review finds an unguarded mutation or arbitrary command path.
- Compatibility adapters bypass engine safety.
- Root validation fails after two repair passes.
- Acceptance report has unresolved required lifecycle gaps.

## Validation evidence

- [ ] `bun run typecheck:jujutsu-axi`
- [ ] `bun run typecheck:test:jujutsu-axi`
- [ ] `bun run test:jujutsu-axi`
- [ ] `bun run test:local-gate`
- [ ] Skipped tests and missing external tools documented.
- [ ] Standards/spec/security review attached.
- [ ] Generated artifact hygiene checked.
- [ ] Acceptance report completed.
- [ ] Final `jj status` and diff reviewed by primary orchestrator.

## Suggested implementation order summary

1. Establish the support/version baseline and measurable CLI-fallback target.
2. Build the deep engine contracts, structured CLI adapter, and atomic binding plan store.
3. Complete read-only dashboards, queries, and inspection before adding mutation breadth.
4. Make all local change operations truthful, guarded, verifiable, and recoverable.
5. Add fail-closed hunk ownership and reviewed commit grouping.
6. Finish resumable workspace merges and conflict resolution.
7. Expose operation-log recovery.
8. Add guarded bookmarks, Git synchronization, and repository lifecycle.
9. Close compatibility, E2E, docs, telemetry, and acceptance.

## Agent prompt for phased execution

```text
Implement exactly one phase from docs/plans/jujutsu-axi/02-fully-featured-jujutsu-extension.md.

First extract the phase objectives, dependencies, edit scopes, acceptance criteria, and stop conditions. Inspect the current Jujutsu dashboard and ownership state. Run the phase as a workflow: perform implementation in dependency order, run narrow validation after each step, invoke an independent validation agent, and use at most two repair/revalidation passes. Update required docs and decision records. Do not use direct jj through Bash and do not commit.

Return a phase report with objective IDs, files changed, decisions, validation commands/results, skipped tests, risks, generated artifacts, and jj status. The primary orchestrator will review and commit the phase before starting the next one.
```

## Agent prompt for dynamic workflow execution

```text
Convert docs/plans/jujutsu-axi/02-fully-featured-jujutsu-extension.md into a review-only pi-dynamic-workflows script for one selected phase.

Use an initial read-mode manifest extraction agent. Use parallel(...) only for explicitly parallel-safe research or independent review. Implement dependent file-changing objectives sequentially inside the phase. After implementation, run a verify-mode independent validation agent; if it fails, run a bounded repair loop and revalidate, stopping after two failed repair passes. Produce a structured phase report. Workflow agents must not commit; the primary orchestrator performs the Jujutsu phase commit after successful validation. Do not execute the generated workflow until separately approved.
```

## Non-goals

- Arbitrary shell or arbitrary `jj` argv passthrough.
- Interactive `arrange`, `diffedit`, editor-driven split, or arbitrary merge tools.
- Unrestricted `jj run` or `bisect run` command execution; a future integration may use known `workspace_check` recipes.
- Gerrit upload or hosting-provider-specific PR/review management.
- GitHub API functionality; that belongs in a separately scoped hosting extension.
- Credential storage, interactive authentication, or SSH-agent management.
- Automatic immutable-history override.
- Automatic global conflict-side selection.
- Mirroring every upstream flag in the Pi interface.
- Replacing Jujutsu itself or directly editing `.jj` internals.
- Eliminating CLI use for upstream features released after the supported capability matrix until adapters are updated.

## Risks and gates

| Risk | Consequence | Mitigation | Gate |
|---|---|---|---|
| Jujutsu output/version drift | Incorrect parsing or plans | Capability adapter, local help captures, stable templates, min/latest tests | Phase 1 adapter gate |
| Stale plan applies to changed graph | Wrong history mutation | Operation/change/parent/diff/bookmark preconditions | Phase 1 storage gate |
| Concurrent Pi sessions race state | Lost plans/provenance | Atomic writes, cross-process locks, checksums | Phase 1 concurrency gate |
| Hunk ownership false positive | Commits another session’s work | Content/context hashes and fail-closed classification | Phase 3 ownership gate |
| Merge interruption | Partial linearization or confusing graph | One-step phases, operation checkpoints, durable resume | Phase 4 restart gate |
| Recovery discards later work | Data/history loss | Enumerate later operations and stronger confirmation | Phase 4 recovery gate |
| Push affects unexpected remote refs | Remote data loss | Explicit targets, effect preview, no default deletion, verification | Phase 5 explicit approval and remote gate |
| Interactive auth hangs | Blocked agent/session | Non-interactive environment, timeout, classified auth error | Phase 5 auth gate |
| Interface becomes a CLI mirror | High caller complexity and fragile schemas | Intent-oriented engine and typed long-tail reads | Contract review gate |
| Compatibility adapters bypass safety | Old tools remain unsafe | All adapters translate to engine intents | Phase 6 compatibility gate |
| Test fixtures depend on network | Nondeterministic validation | Temporary repos and local bare remotes | E2E gate |
| Scope expands into hosting/Gerrit | Milestone delay and mixed ownership | Explicit non-goals and stop conditions | Primary-orchestrator approval gate |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Current misleading plan/session/squash behavior removed | Goal-specific integration tests and compatibility tests | pending |
| Deep intent-oriented engine exists | Contract tests and module review | pending |
| Safety-critical reads use stable templates | Adapter fixture matrix and parser review | pending |
| Plans are binding and durable | Staleness, wrong-repo, concurrency, corruption tests | pending |
| Complete bounded read surface | Query capability matrix and real-repo tests | pending |
| Local change lifecycle covered | Mutation/recovery integration matrix | pending |
| Hunk ownership fails closed | Shared/stale/unmatched ownership fixtures | pending |
| Workspace lifecycle and merge are resumable | Restarted multi-workspace fixture tests | pending |
| Conflict workflow is guarded | Conflict context/readiness/squash tests | pending |
| Operation recovery is first-class | Undo/redo/revert/restore/divergence tests | pending |
| Bookmark/tag lifecycle covered | Local repository tests | pending |
| Fetch/push are guarded and explicit | Local bare-remote matrix | pending |
| Repository/version/config/doctor covered | Capability and repository lifecycle tests | pending |
| Existing tools migrate safely | Compatibility adapter tests and docs | pending |
| Arbitrary command execution remains impossible | Schema review and injection tests | pending |
| Package validation passes | Jujutsu typecheck and tests | pending |
| Repository-wide deterministic gate passes | `bun run test:local-gate` evidence | pending |
| Direct CLI fallback is exceptional | Capability inventory coverage ≥99%; post-rollout telemetry target | pending |
