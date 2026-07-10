---
plan: FFF-backed content search for fs-axi
status: implemented-with-known-validation-exceptions
owner: unassigned
last-updated: 2026-07-10
validation: deterministic shared/fs-axi contract tests, fake-finder lifecycle tests, opt-in native FFF fixture smoke and repeated-search benchmark, package typechecks/tests, root typecheck/test, and generated-artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan replaces the `fs_search` tool's repeated `rg` content-search subprocesses with a lifecycle-managed FFF index while preserving safe repository-relative paths, bounded AXI output, deterministic fallback behavior, and the existing non-FFF behavior of direct shared consumers such as Obsidian. It assumes FFF's native dependency, watcher, and memory cost are acceptable product tradeoffs; baseline prerequisites are a supported `@ff-labs/fff-node` platform, the existing shared `fs-axi` safety/formatting core, and isolated ownership because unrelated `packages/workflows/` changes already exist in the working copy.

> **Claim to prove:** A session-scoped FFF finder can make repeated `fs_search({mode:"content"})` calls index-backed, bounded, paginable, and materially cheaper than spawning `rg` per call, without weakening path containment, lying about totals, changing `mode="path"`, forcing FFF onto Obsidian, blocking Pi startup, or losing a deterministic fallback when FFF is unavailable.

## Before starting

Read these completely before editing:

1. `AGENTS.md`
2. `TESTING.md`
3. `docs/axi-tool-design-principles.md`
4. `packages/shared/AGENTS.md`
5. `packages/fs-axi/AGENTS.md`
6. `packages/fs-axi/README.md`
7. `packages/fs-axi/index.ts`
8. `packages/fs-axi/package.json`
9. `packages/fs-axi/tsconfig.json`
10. `packages/fs-axi/tsconfig.test.json`
11. `packages/fs-axi/test/fs-axi.test.ts`
12. `packages/shared/package.json`
13. `packages/shared/src/fs-axi/index.ts`
14. `packages/shared/test/fs-axi.test.ts`
15. `packages/obsidian-axi/index.ts`, especially `localSearch()` and its `runFsSearch()` call
16. Root `package.json`, `bun.lock`, and `tsconfig.base.json`
17. Pi extension lifecycle and long-lived-resource guidance in `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
18. Pi package dependency guidance in `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/packages.md`
19. Upstream FFF at a pinned stable release, including:
    - root `README.md`
    - `packages/fff-node/src/fff-api.ts`
    - `packages/fff-node/src/finder.ts`
    - `packages/fff-node/src/binary.ts`
    - `packages/fff-node/src/platform.ts`
    - `packages/pi-fff/src/index.ts`
    - `packages/pi-fff/src/query.ts`
    - `packages/pi-fff/test/extension.test.ts`
    - `packages/pi-fff/test/query.test.ts`
    - Rust grep pagination/case/constraint code under `crates/fff-core/src/grep/`
20. The research baseline from 2026-07-10: `/tmp/pi-fff-research` was inspected at commit `b4590ca108bdb3501030c971b1ebf65c150bf108`; do not depend on that temporary clone still existing. Re-clone or fetch the selected stable tag when validating upstream behavior.

Before editing, run `jj_dashboard({view:"current"})` and `jj_changes({mode:"ownership"})`. At plan creation, unrelated changes are present in `docs/plans/adaptive-workflow-model-orchestration-plan.md` and `packages/workflows/`; do not overwrite, reshape, or include them in fs-axi phase commits. Stop if `packages/fs-axi/`, `packages/shared/src/fs-axi/`, `packages/shared/test/fs-axi.test.ts`, root dependency files, or this plan gain conflicting ownership.

## Scope and ownership boundaries

### `packages/shared/src/fs-axi`

Owns headless, reusable filesystem-search contracts and pure adaptation logic:

- safe path/scope validation and realpath containment;
- bounded result types and formatting;
- engine-neutral content-search request/result contracts;
- FFF query/constraint translation that does not import or initialize the native SDK;
- conversion from structurally typed backend matches into `FsSearchResult`;
- the existing `rg` and TypeScript fallback used by direct shared consumers.

It must not import extension packages, register Pi events/tools, start watchers at import time, or own Pi session lifecycle.

### `packages/fs-axi`

Owns the Pi-facing FFF adapter:

- the `@ff-labs/fff-node` runtime dependency;
- finder creation, single-flight readiness, cursor storage, root binding, and teardown;
- `session_start` warm-up and `session_shutdown` cleanup;
- selecting FFF as the primary `fs_search mode=content` backend;
- fallback policy, cancellation checks, tool schemas, details, next steps, and user-facing docs;
- native integration tests through injectable SDK/finder seams.

### `packages/obsidian-axi`

Remains a direct consumer of the existing shared `runFsSearch()` implementation for this milestone. Its vault search must not silently acquire an FFF watcher/index, change totals, or become coupled to fs-axi extension lifecycle. Compatibility is validated, not migrated.

### In scope

- FFF as the primary backend for `fs_search mode="content"` in the fs-axi Pi extension.
- A stable, pinned `@ff-labs/fff-node` dependency selected in Phase 0; do not use `"*"`.
- Non-blocking session warm-up, single-flight initialization, bounded readiness wait on first search, and idempotent teardown.
- One active finder rooted at the current Pi workspace; root mismatch invalidates cursors and safely recreates/reindexes according to the accepted lifecycle decision.
- Literal and regex content search, scoped paths, `fileGlob`, `markdownOnly` adaptation where reusable, context lines, case semantics, generated-directory exclusions, limits, clipping, and structured details.
- Opaque bounded cursor pagination, query/root fingerprinting, stale-cursor errors, and truthful lower-bound/exact-total metadata.
- Deterministic fallback to the existing `rg`/TypeScript path for initialization failure, unavailable native binaries, readiness timeout, and explicitly unsupported semantic cases.
- Fake-finder unit/lifecycle tests, a temp-repository native smoke, and an aggregate repeated-search benchmark.
- Documentation of engine selection, ordering, pagination, fallback, and limitations.

### Out of scope

- Replacing `fs_search mode="path"`; its existing walker, depth, regex, glob, file/directory, and generated-directory semantics remain unchanged.
- Migrating `fs_inventory`, `fs_inspect`, or `fs_mutate`.
- Installing or loading the upstream `@ff-labs/pi-fff` extension, registering `ffgrep`/`fffind`, replacing Pi's built-in grep/find, or changing `@` autocomplete.
- Migrating Obsidian or other direct `runFsSearch()` consumers to FFF.
- Persistent frecency or query-history databases in the first milestone.
- Exposing FFF fuzzy content search, multi-grep, definition classification, git annotations, health commands, or rescan commands unless separately approved after acceptance.
- Removing the existing `rg` and pure TypeScript fallback.
- Exact corpus-wide match counts when FFF has only returned a bounded page.
- Indexing filesystem root or home directory by default.
- Broad memory optimization work; native dependency and normal FFF index/watch resource use are accepted tradeoffs.

## Confirmed implementation decisions

1. **FFF is the primary fs-axi content backend.** The target is `fs_search mode="content"`, not a separate FFF-named tool.
2. **Path search is deferred.** `mode="path"` remains on the current headless walker.
3. **Use the SDK, not the upstream Pi extension.** Depend on `@ff-labs/fff-node` and adapt the lifecycle pattern from `packages/pi-fff`; do not load duplicate tools or indexes.
4. **Lifecycle belongs to fs-axi.** Start/warm resources from `session_start` or lazily from a tool call, never at module import/factory time; destroy them idempotently on `session_shutdown`.
5. **Shared remains headless.** Shared code may define structural interfaces and pure adapters but may not import the FFF SDK or start native resources.
6. **Obsidian is unchanged.** Its direct `runFsSearch()` path remains `rg`/fallback during this milestone.
7. **Cursor pagination replaces fake exact totals.** FFF pages expose `hasMore` and an opaque cursor. Existing numeric totals must be labeled exact or lower-bound; output must not present the returned page size as an exact corpus total.
8. **Cursors are process/session-local and bounded.** Tokens bind to the workspace root and normalized query parameters, expire through bounded eviction/teardown, and cannot be mixed across queries or roots.
9. **Fallback remains first-class.** Native absence, init failure, timeout, or unsupported semantics fall back only when doing so preserves the requested operation; cursor continuation fails clearly rather than silently restarting with `rg`.
10. **FFF-compatible hidden-file default approved.** `fs_search mode="content"` now defaults `includeHidden` to `false` so FFF can be primary. Callers that explicitly request `includeHidden:true` use the exact existing `rg`/TypeScript backend and disclose the fallback. Safe scoped paths, explicit regex mode, default case-insensitive behavior, `caseSensitive:true`, context, `fileGlob`, limits, clipping, generated policy, and definitive empty states remain unchanged; other unsupported combinations use fallback.
11. **FFF ordering is accepted and disclosed.** FFF may order files by its native modification/frecency logic while preserving source-line order within each file. No TypeScript-side resort should erase the engine's relevance order.
12. **No persistent frecency/history in milestone one.** Do not configure database paths. This limits statefulness while preserving FFF's index and modification-based ordering.
13. **Supported roots remain conservative.** Do not opt into filesystem-root or home-directory indexing by default. Use fallback or an explicit future configuration for those roots.
14. **Pin a stable release.** Select and record an exact compatible FFF SDK version after the Phase 0 smoke; never copy upstream's wildcard dependency practice.
15. **Resource cost is not a product gate.** Do not reject FFF merely because it uses a native binary, watcher, background threads, or more memory than one `rg` invocation. Correctness, lifecycle safety, installation, and measurable repeated-search benefit remain gates.

## Open technical decisions to resolve first

Phase 0 must resolve and record these implementation details before production wiring:

- Whether the selected stable SDK can force case-insensitive matching for uppercase literal and regex patterns without changing query meaning; otherwise route those combinations to fallback.
- Exact FFF constraint encoding for scoped directories, individual files, `fileGlob`, generated-directory exclusions, patterns containing spaces, and regex metacharacters.
- Whether warm-up waits for `waitForScan()` or `waitForIndexReady()`, and the bounded tool-call readiness timeout.
- Whether a root change destroys/recreates the finder or uses `reindex()`; default recommendation is destroy/recreate because cursors and native state are root-bound.
- The truthful backward-compatible representation of totals. Recommendation: retain numeric `total` as the known lower bound, add `totalRelation: "exact" | "lower-bound"`, `returned`, `hasMore`, and `nextCursor`, and format lower bounds as `total: >=N`.
- The exact fallback engine label taxonomy. Recommendation: extend `FsSearchEngine` with `"fff"` and preserve `"rg" | "fallback"`.
- Whether the default native fixture smoke is stable enough for `bun run test:fs-axi`; otherwise keep it opt-in with `PI_FS_AXI_FFF_NATIVE=1` and require it at phase/final acceptance on one supported development platform.

Capture accepted choices in `docs/decisions/fs-axi-fff-search-backend.md`. Capture measured compatibility/performance evidence in `docs/spikes/fs-axi-fff-compatibility.md`. If the chosen stable release differs materially from the researched API, stop and update this plan before implementation.

## Agent execution rules

- When consumed by `/workflow-implement-plan`, run implementation through one phase-scoped workflow per phase.
- The primary agent/session is the orchestrator: it launches workflows, reviews phase reports, asks for approvals or unresolved decisions, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive work happens inside workflows: repository/upstream research, file edits, tests, review, failure analysis, repair loops, and synthesis.
- Execute file-changing implementation steps in dependency order within each phase unless dependencies explicitly allow parallel work.
- Parallelize only read-only research, independent review, validation analysis, benchmarks over separate temp fixtures, or implementation with explicitly disjoint edit scopes after shared contracts are frozen.
- Do not begin a dependent step or phase until prerequisite acceptance criteria pass or are explicitly deferred in the decision record and phase report.
- After each step, run narrow validation, update this plan/README/spike/decision records when status, risk, accepted semantics, or milestone distance changes, and inspect `jj status` plus the path-scoped diff.
- After each phase passes validation, the primary orchestrator inspects `jj status`, reviews the diff and ownership, commits the phase with Jujutsu using explicit filesets, and starts the next phase from a clean/fresh working change.
- Workflow subagents must not commit, split, squash, rebase, describe, or create Jujutsu changes. Do not commit mid-phase and do not start the next phase before the current phase is validated and committed.
- Stop if validation still fails after the planned repair loop. Report the failure, evidence, and remaining risk before any continuation.
- Never include unrelated `packages/workflows/` or adaptive-workflow plan changes in fs-axi commits.

## Ground rule for every step and phase

1. Re-read current files and the pinned FFF API before editing; plan line numbers and the temporary research clone are advisory.
2. Inspect `jj_dashboard({view:"current"})`, `jj_changes({mode:"ownership"})`, and path-scoped diffs before and after each step.
3. Use deterministic temporary repositories for search tests; do not index the user's home directory or rely on the repository's incidental file order for assertions.
4. Prefer fake structural `FileFinder` adapters for contract/lifecycle tests. Use the real native SDK only in the dedicated fixture smoke and benchmark.
5. Minimum narrow validation while iterating:
   - `cd packages/shared && bun test test/fs-axi.test.ts`
   - `bun run typecheck:shared`
   - `bun run typecheck:test:shared`
   - `cd packages/fs-axi && bun test test/fs-axi.test.ts`
   - `cd packages/fs-axi && bun run typecheck`
   - `bun run typecheck:test:fs-axi`
6. Native integration validation, when available:
   - `PI_FS_AXI_FFF_NATIVE=1 cd packages/fs-axi && bun test test/fff-search-native.test.ts` or the equivalent final script selected in Phase 0.
   - Run the repeated-search benchmark as an explicit script/test mode and record aggregate scan, first-query, warm-query, and fallback timings; do not make a fragile absolute wall-clock threshold the only correctness gate.
7. Final cross-package validation:
   - `bun run test:shared`
   - `bun run test:fs-axi`
   - `bun run typecheck:shared`
   - `bun run typecheck:fs-axi`
   - `bun run typecheck:test:fs-axi`
   - `bun run typecheck`
   - `bun run test`
   - `bash scripts/check-generated-artifacts.sh`
8. Every independent validation agent must inspect semantics, not just test output: path containment, root/cursor binding, truthful totals, fallback behavior, case/regex compatibility, lifecycle cleanup, cancellation checks, bounded output, Obsidian non-migration, and unrelated-change preservation.
9. Repair loop: one focused repair for local defects, then rerun narrow checks and independent validation; allow one escalated repair only for a clearly bounded contract/lifecycle issue. Stop after the second failed validation or when repair requires changing confirmed scope.
10. Update `packages/fs-axi/README.md`, the decision record, spike evidence, and this plan whenever the public contract, selected FFF version, fallback matrix, validation tier, risk, or phase status changes.
11. Each phase report must include: objective IDs, files changed, contract decisions, commands/results, native smoke status, skipped checks/reasons, important diff summary, fallback/cursor/lifecycle findings, repair attempts, generated artifacts, `jj status`, and `safeToCommit`.
12. Phase commit gate: only the primary orchestrator may commit, only after independent validation says `safeToCommit: true`, ownership is isolated, and all phase acceptance criteria pass or have explicit approved deferrals.

## Forbidden shortcuts

- Do not install or load `@ff-labs/pi-fff` instead of integrating the SDK behind `fs_search`.
- Do not replace `mode="path"`, Obsidian search, inventory, inspect, or mutate as part of this milestone.
- Do not remove `rg` or the TypeScript fallback.
- Do not start FFF at extension import/factory time or leave a finder/watch thread alive after `session_shutdown`.
- Do not create a new finder for every search or race concurrent `FileFinder.create()` calls.
- Do not use unbounded cursor maps or accept cursors from another query/root/session.
- Do not claim an exact total when FFF has returned only one page.
- Do not silently restart a cursor continuation through fallback from page one.
- Do not weaken `resolveScopedRoot`, safe-relative-path checks, or realpath containment because FFF has its own root.
- Do not concatenate unvalidated user paths into FFF constraint syntax.
- Do not silently switch current default case-insensitive searches to smart-case.
- Do not force FFF through combinations the SDK cannot represent exactly; use documented fallback.
- Do not add persistent frecency/history databases, fuzzy fallback, multi-grep, autocomplete, health commands, or git annotations without a new approval.
- Do not write benchmark/index/cache artifacts inside the repository; use temp directories and clean them.
- Do not mock away all native evidence. At least one supported-platform fixture smoke is required before final acceptance.
- Do not skip independent validation, collapse all phases into one unreviewable implementation run, or let workflow subagents commit.
- Do not overwrite, reformat, stage, or commit unrelated workflow-package changes.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-fff-compatibility-spike` | pending | none | Read-only upstream/API probes and benchmark preparation may parallelize; decision writes serialized | `docs/spikes/fs-axi-fff-compatibility.md`, `docs/decisions/fs-axi-fff-search-backend.md`, optional temp-only harness | Pinned stable version, compatibility matrix, lifecycle/timeout/total decisions, baseline evidence |
| 2 | `step-2-search-contract-adapter` | pending | Step 1 | no for shared contract; independent test review may parallelize | `packages/shared/src/fs-axi/index.ts` or focused sibling modules, `packages/shared/test/fs-axi.test.ts` | Engine-neutral backend contract, truthful pagination metadata, pure FFF query/result adapter, fake tests |
| 3 | `step-3-finder-lifecycle` | pending | Steps 1–2 | no; package manifest and lifecycle code are coupled | `packages/fs-axi/package.json`, `bun.lock`, new `packages/fs-axi/fff-search.ts`, fs-axi tests/tsconfig as needed | Pinned SDK, single-flight finder manager, bounded cursor store, warm-up and teardown tests |
| 4 | `step-4-tool-backend-integration` | pending | Steps 2–3 | no; tool schema, backend selection, formatter, and fallback must move together | `packages/fs-axi/index.ts`, shared formatter/contracts, fs-axi/shared tests | FFF-primary content execution, fallback matrix, cursor continuation, truthful output/details |
| 5 | `step-5-native-acceptance-docs` | pending | Steps 1–4 | Native smoke, benchmark analysis, docs review may parallelize; acceptance fixes serialized | Native test/harness, `packages/fs-axi/README.md`, spike/decision/plan updates, any focused regression tests | Supported-platform proof, repeated-search evidence, Obsidian compatibility, final docs and acceptance closure |

## Phase execution groups

Each phase workflow implements its listed steps, invokes an independent validation agent, loops through the bounded repair policy if validation fails, and returns a phase report. The primary orchestrator then reviews ownership/diff and performs the Jujutsu phase commit before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Baseline and decisions | 1 | Reproduce FFF API behavior against a pinned stable release, run deterministic probes/baseline measurements, and freeze the decision record | Compatibility matrix complete; version pinned; no unresolved semantic blocker; independent research validator approves | `docs(fs-axi): decide FFF search backend contract` |
| Phase 1 — Contracts and adapters | 2 | Implement engine-neutral shared result/query contracts and pure FFF adaptation with fake fixtures | Shared tests/typechecks pass; exact/lower-bound semantics and safety independently reviewed | `feat(shared): add paginated fs search backend contract` |
| Phase 2 — Finder lifecycle | 3 | Add the pinned dependency and managed finder/cursor lifecycle behind an injectable seam | Single-flight, root binding, teardown, timeout, and cursor tests pass; no import-time resources | `feat(fs-axi): add managed FFF finder lifecycle` |
| Phase 3 — Tool integration | 4 | Route fs-axi content search through FFF, preserve fallback and path mode, and expose cursor-aware bounded output | Tool/shared tests and typechecks pass; independent validator approves semantics/fallback/security | `feat(fs-axi): use FFF for content search` |
| Phase 4 — E2E and acceptance | 5 | Run native fixture smoke and repeated-search benchmark, close regression gaps, and publish docs/evidence | Native smoke passes on a supported platform, global checks pass or unrelated failures are attributed, docs/acceptance matrix current | `test(fs-axi): validate FFF search integration` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `implement_fs_axi_fff_search`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with implementation agent(s), independent validation agent(s), bounded repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-fff-compatibility-spike`
  - Phase 1: `step-2-search-contract-adapter`
  - Phase 2: `step-3-finder-lifecycle`
  - Phase 3: `step-4-tool-backend-integration`
  - Phase 4: `step-5-native-acceptance-docs`
- `parallel-safe-work`:
  - Phase 0 upstream source/API inspection, package-resolution research, and baseline measurement on separate temp fixtures.
  - Independent contract/security review while implementation validation commands run.
  - Phase 4 native smoke, benchmark analysis, documentation gap review, and unrelated-failure attribution when they do not edit overlapping files.
- `parallel-unsafe-work`:
  - Shared result/type/formatter changes in Step 2.
  - Dependency/lockfile and lifecycle-manager changes in Step 3.
  - Tool schema, backend selection, cursor contract, fallback, and output formatting in Step 4.
  - Any repair touching the same files as another active branch.
  - All phase commits and Jujutsu reshaping.
- `global-validation`:
  - `bun run test:shared`
  - `bun run test:fs-axi`
  - `bun run typecheck:shared`
  - `bun run typecheck:fs-axi`
  - `bun run typecheck:test:fs-axi`
  - selected `PI_FS_AXI_FFF_NATIVE=1` native smoke command
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
- `global-stop-conditions`:
  - Stable FFF SDK cannot satisfy safe scoped literal/regex search and no truthful fallback matrix is possible.
  - Finder initialization cannot be single-flighted or torn down reliably across Pi session replacement/reload.
  - Cursor/root/query binding cannot prevent incorrect continuation.
  - Public output must misstate totals to preserve compatibility.
  - Supported-platform native package cannot install/load in the repo's Bun/Pi runtime.
  - Path containment, Obsidian isolation, or unrelated working-copy ownership cannot be preserved.
  - Independent validation fails after the repair ceiling.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-fff-compatibility-spike` | 1 | Phase 0 | none | `packages/shared/src/fs-axi/index.ts`; `packages/fs-axi/index.ts`; upstream FFF README, Node API, Pi extension/query adapter, Rust grep code | `docs/spikes/fs-axi-fff-compatibility.md`; `docs/decisions/fs-axi-fff-search-backend.md`; this plan status if needed | Reproducible temp-fixture probes; package-resolution smoke; baseline timing record; independent source review | yes, read-only probes only | Any confirmed search semantic has no SDK representation or safe fallback; no stable compatible package |
| `step-2-search-contract-adapter` | 2 | Phase 1 | `step-1-fff-compatibility-spike` | Shared fs-axi source/tests; decision/spike; AXI design principles | Shared fs-axi source or focused sibling modules; `packages/shared/test/fs-axi.test.ts` | Targeted shared tests; `typecheck:shared`; `typecheck:test:shared`; independent contract/safety review | no | Type changes force Obsidian migration, totals remain misleading, or adapter imports native/runtime side effects |
| `step-3-finder-lifecycle` | 3 | Phase 2 | `step-1-fff-compatibility-spike`, `step-2-search-contract-adapter` | Pi lifecycle/package docs; upstream `finder.ts`; upstream Pi `ensureFinder`; fs-axi manifest/index/tests | `packages/fs-axi/package.json`; `bun.lock`; `packages/fs-axi/fff-search.ts`; focused tests/tsconfig | Fake lifecycle tests; fs-axi tests/typechecks; dependency resolution; independent teardown/concurrency review | no | Import-time watcher, duplicate concurrent init, unreliable shutdown, unbounded cursor state, or native package load failure |
| `step-4-tool-backend-integration` | 4 | Phase 3 | `step-2-search-contract-adapter`, `step-3-finder-lifecycle` | fs-axi index/README/tests; shared formatter/contracts; decision fallback matrix | `packages/fs-axi/index.ts`; shared formatter/contracts if required; fs-axi/shared tests | Tool contract tests; fallback/cursor/case/path tests; package typechecks/tests; independent semantic/security review | no | `mode=path` changes, fallback silently changes query semantics, cursor restarts, unsafe scope translation, or totals are untruthful |
| `step-5-native-acceptance-docs` | 5 | Phase 4 | `step-4-tool-backend-integration` | All changed files; Obsidian `localSearch`; TESTING; spike/decision | Native smoke/benchmark harness; `packages/fs-axi/README.md`; spike/decision/plan; focused regression tests | Native fixture; repeated-search benchmark; shared/fs-axi and root gates; artifact hygiene; final independent synthesis | partially | Native supported-platform failure, no repeated-search benefit, Obsidian regression, unexplained root failure, or generated artifacts |

### Workflow conversion notes

- The initial manifest-extraction subagent should parse this plan into objective IDs, dependencies, edit scopes, validation commands, stop conditions, current ownership, and the selected FFF version/decision status. It must verify that Phase 0 records exist before allowing Phase 1.
- `/workflow-implement-plan` should run five separate workflows, one per phase. Each returns a structured phase report; the primary orchestrator validates and commits before launching the next.
- Use `parallel(...)` only for Phase 0 read-only upstream research/probes, independent review, and Phase 4 native benchmark/documentation analysis with disjoint outputs.
- Within each phase, file-changing objectives run in a sequential `for ... of` loop. Step 2's shared contract precedes Step 3 lifecycle; Step 3 precedes Step 4 tool wiring; no concurrent edits to shared/fs-axi contracts.
- Each phase's independent validation subagent checks tests plus semantic invariants: Phase 0 source fidelity and reproducibility; Phase 1 truthful contracts and headless boundaries; Phase 2 concurrency/root/cursor/teardown; Phase 3 safe translation/fallback/output/path non-regression; Phase 4 native behavior, benchmark evidence, docs, Obsidian isolation, and global hygiene.
- Run the repair loop after any failed command or validator finding. Permit one focused repair and one escalated bounded repair; stop when the same invariant fails twice, the fix broadens scope, or a confirmed decision must change.
- The final synthesis/validation agent must map all acceptance-matrix requirements to concrete evidence, list skipped/unsupported-platform checks, verify no unrelated changes entered the diff, and return `safeToCommit`/`readyForAcceptance` separately.
- Workflow subagents must not commit. Only the primary orchestrator performs Jujutsu commits after successful phase validation and ownership review.
- The resulting implementation workflow writes files only after explicit execution approval. `/workflow-from-plan` should first generate a reviewable workflow script/manifest; plan conversion alone must not mutate implementation files.

## Ralph workflow metadata

This section is an export aid for Ralph Wiggum v3. Canonical Ralph state belongs in structured JSON under `.ralph/<work-id>/`; Ralph must not parse this Markdown as canonical state.

### Suggested workflow config

- `mode`: `research-plan-execute`
- `approval-policy`: require approval before implementation; require renewed approval if Phase 0 changes confirmed scope, result semantics, dependency strategy, or fallback policy
- `fresh-session-execution`: start each phase in a fresh session/context packet after the previous phase is validated and committed
- `phase-checkpoints`: checkpoint after each phase report and Jujutsu commit; preserve decision/spike references and exact validation evidence
- `phase-commit-policy`: primary orchestrator only, one Jujutsu commit per validated phase, explicit filesets, fresh working change before the next phase
- `max-iterations`: two implementation/repair attempts per phase after the initial implementation pass; stop rather than loop indefinitely
- `checkpoint-guidance`: checkpoint immediately on native package incompatibility, semantic fallback expansion, cursor contract change, root ownership conflict, or root validation failure

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-fff-compatibility-spike` | `packages/shared/src/fs-axi/index.ts:1-560`, `packages/fs-axi/index.ts:1-130`, upstream `packages/fff-node/src/fff-api.ts`, upstream `packages/fff-node/src/finder.ts`, upstream `packages/pi-fff/src/index.ts`, upstream `packages/pi-fff/src/query.ts` | `packages/fs-axi/README.md`, `docs/axi-tool-design-principles.md`, upstream Rust grep/query-parser files | Temp-fixture compatibility probes, package load smoke, baseline measurements | No stable SDK, unsafe constraints, no case-preserving path or fallback |
| `step-2-search-contract-adapter` | `packages/shared/src/fs-axi/index.ts:1-560`, `packages/shared/test/fs-axi.test.ts`, `docs/decisions/fs-axi-fff-search-backend.md` | `packages/obsidian-axi/index.ts`, `packages/shared/package.json`, `docs/axi-tool-design-principles.md` | Shared targeted tests and source/test typechecks | Obsidian must migrate, shared imports FFF runtime, totals/cursors remain ambiguous |
| `step-3-finder-lifecycle` | `packages/fs-axi/index.ts:1-130`, `packages/fs-axi/package.json`, `packages/fs-axi/test/fs-axi.test.ts`, upstream `packages/pi-fff/src/index.ts:270-390` | Pi `docs/extensions.md`, Pi `docs/packages.md`, upstream Node binary/platform files | Fake lifecycle/concurrency tests, package typechecks, dependency resolution | Init races, stale roots/cursors, non-idempotent shutdown, binary unavailable |
| `step-4-tool-backend-integration` | `packages/fs-axi/index.ts:55-115`, shared search contracts/formatter, `docs/decisions/fs-axi-fff-search-backend.md` | `packages/fs-axi/README.md`, `packages/obsidian-axi/index.ts`, shared/fs-axi tests | Cursor/fallback/case/scope tests, fs-axi/shared checks | Unsafe query translation, silent semantic drift, path mode change, false totals |
| `step-5-native-acceptance-docs` | all changed fs-axi/shared files, `packages/fs-axi/README.md`, spike/decision, native fixture test | `TESTING.md`, root `package.json`, `bun.lock`, Obsidian search call | Native smoke, repeated-search benchmark, root typecheck/test, artifact hygiene | Native failure, no repeated-search benefit, cross-package regression, unexplained global failure |

# Step 1 — Freeze the FFF compatibility and rollout contract

## Objective ID

`step-1-fff-compatibility-spike`

## Description

Turn the exploratory upstream reading into reproducible evidence against one pinned stable FFF release. Prove the SDK's actual Bun/Pi compatibility, search semantics, pagination, query constraints, case behavior, lifecycle, and warm-search profile before changing production contracts.

## Dependencies

None. This is the gate for every implementation step.

## Parallelization and edit-safety

Read-only upstream inspection and separate temp-fixture probes may run concurrently. Writes to the spike, decision record, and plan are serialized through one synthesis agent. Do not edit production TypeScript or dependency files in this step.

## Inputs / files to read

- All items in **Before starting**.
- Upstream stable tag selected from official tags/releases.
- Current `jj status` and ownership report.

## Outputs / files to change

- `docs/spikes/fs-axi-fff-compatibility.md`
- `docs/decisions/fs-axi-fff-search-backend.md`
- `docs/plans/fs-axi-fff-search-backend-plan.md` only if findings alter status, risks, commands, or scope
- Temp-only fixture/harness outside the repo; do not retain generated indexes in the working copy

## Decision context

The upstream Pi extension proves the broad lifecycle pattern, but its public tool semantics differ from fs-axi: it uses smart-case, frecency ordering, query-language constraints, cursor pagination, and page-local totals. Our current tool defaults to case-insensitive search and reports exact totals after consuming all `rg` output. These differences must be made explicit rather than discovered during integration.

## Recommendation

Pin the latest stable FFF release that passes a Bun/Pi load smoke, use `@ff-labs/fff-node`, destroy/recreate on root changes, warm without blocking `session_start`, use a bounded tool-time readiness wait, and fall back for any semantic combination that cannot be represented exactly. Adopt `totalRelation` plus cursor metadata rather than iterating all pages for a count.

## Execution steps

1. Re-clone/fetch upstream into a fresh `/tmp` directory and record the exact stable tag, commit, SDK package version, native package resolution, license, and supported platform.
2. Install/load the selected SDK in an isolated temp package first; do not mutate this repo's manifests yet.
3. Build a deterministic temp repository containing mixed-case literals, uppercase queries, regex metacharacters, spaces, hidden files, `.gitignore`, `.ignore`, generated directories, markdown/non-markdown files, scoped directories, one oversized/binary file, and multiple matches per file.
4. Probe `FileFinder.create`, `waitForScan`, `waitForIndexReady`, `grep` plain/regex, context, `pageSize`, `maxMatchesPerFile`, `nextCursor`, root changes, shutdown, and concurrent initialization assumptions.
5. Verify exact behavior for default case-insensitive requests. If FFF cannot force it safely, enumerate the precise fallback combinations.
6. Verify safe constraint encodings for `path`, `fileGlob`, `markdownOnly`, and generated-directory exclusions. Include patterns with spaces and regex syntax.
7. Measure current `rg` first/warm repeated calls and FFF scan/first/warm calls over the same fixture and this repository. Record aggregate timing methodology and results without claiming universal performance.
8. Define the result fields, formatter representation, cursor token binding/eviction, readiness timeout, root policy, error/fallback matrix, and native smoke tier.
9. Write the spike with commands/evidence and the decision record with accepted contracts. Update this plan if any confirmed decision changes.
10. Invoke an independent research validator to trace every decision to repository/upstream source or a reproducible probe.

## Acceptance criteria

- One exact stable FFF SDK version/tag/commit is selected and demonstrably loadable under the repo's Bun/Pi environment on a supported platform.
- Literal, regex, case, context, path/glob, ignore, pagination, root, teardown, and concurrency behavior are documented with reproducible evidence.
- Every current `fs_search mode=content` parameter has either an exact FFF mapping or a documented fallback condition.
- The result/total/cursor contract is truthful and backward-compatible enough that Obsidian need not migrate.
- Repeated warm FFF searches show a meaningful benefit over repeated `rg` spawning in the recorded environment, or the plan stops before dependency changes.
- Decision and spike records are independently reviewed and no production code changed.

## Stop conditions

- No stable SDK/native package loads in Bun/Pi on a supported development platform.
- FFF constraints can escape or search outside the validated workspace root.
- Required literal/regex semantics cannot be preserved and fallback would cover most ordinary searches.
- Pagination cannot safely resume with query/root-bound state.
- Warm repeated searches do not improve the target workload enough to justify integration complexity.
- Upstream API at the selected release materially differs from this plan and the plan has not been updated/approved.

## Validation evidence

- [ ] Stable tag/commit/package version recorded:
- [ ] Temp package/native load command and result:
- [ ] Compatibility fixture command and result:
- [ ] Case/regex/path/glob/ignore matrix attached:
- [ ] Pagination/total/cursor evidence attached:
- [ ] Lifecycle/concurrency/teardown evidence attached:
- [ ] `rg` versus FFF aggregate benchmark attached:
- [ ] Independent validator verdict:
- [ ] Production files unchanged:
- [ ] `jj status` and unrelated-change note:
- [ ] Decision/spike records created or updated:

# Step 2 — Add the engine-neutral search contract and pure FFF adapter

## Objective ID

`step-2-search-contract-adapter`

## Description

Deepen the shared fs-axi seam so the Pi extension can supply an indexed backend without importing native FFF code into shared. Add truthful pagination/total metadata and pure query/result adaptation covered by deterministic fake fixtures while preserving existing synchronous `runFsSearch()` behavior for Obsidian and other direct consumers.

## Dependencies

Step 1 decision and spike accepted and committed.

## Parallelization and edit-safety

Serialized. Result types, formatters, query translation, and tests share one contract and should not be edited by parallel agents. An independent read-only validator may review once implementation stops.

## Inputs / files to read

- `docs/decisions/fs-axi-fff-search-backend.md`
- `docs/spikes/fs-axi-fff-compatibility.md`
- `packages/shared/src/fs-axi/index.ts`
- `packages/shared/test/fs-axi.test.ts`
- `packages/obsidian-axi/index.ts` `localSearch()`
- `docs/axi-tool-design-principles.md`

## Outputs / files to change

Likely targets, adjusted only if a focused module split improves reviewability:

- `packages/shared/src/fs-axi/index.ts`
- Optional focused modules under `packages/shared/src/fs-axi/`, such as `search-contract.ts` and `fff-adapter.ts`
- `packages/shared/test/fs-axi.test.ts`
- `packages/shared/package.json` exports only if a new public subpath is genuinely required; prefer the existing `./fs-axi` export

## Decision context

Shared currently combines safety, walking, `rg` execution, result typing, and formatting in one synchronous module. Importing `@ff-labs/fff-node` there would introduce runtime side effects/dependency coupling and would tempt direct consumers into unmanaged native resources. The correct seam is a structural backend interface plus pure adaptation, with lifecycle injected by fs-axi.

## Recommendation

Keep `runFsSearch(params)` unchanged for existing callers. Add a content-backend request/result interface and an entry point that can consume an already-ready backend. Extend `FsSearchResult` compatibly with `returned`, `totalRelation`, `hasMore`, and optional opaque continuation metadata; extend `FsSearchEngine` with `"fff"`. Keep exact totals for `rg`/fallback and mark FFF page totals as lower bounds.

## Execution steps

1. Write failing tests for exact versus lower-bound totals, empty states, `hasMore`, cursor formatting, engine labels, and unchanged legacy `rg`/fallback behavior.
2. Define a minimal engine-neutral content backend interface using structural types, not FFF SDK imports. Include request fingerprint inputs and backend match/context fields.
3. Implement pure normalized constraint/query translation from validated `FsSearchParams` based on the Step 1 matrix. Do not let this function resolve unsafe paths itself; it receives validated scope information.
4. Implement pure FFF-like result adaptation into `FsContentMatch`/`FsSearchResult`, including clipping, context, returned count, exact/lower-bound relation, `hasMore`, and continuation token supplied by the lifecycle adapter.
5. Update formatting so exact totals remain unchanged and lower bounds are visibly formatted (`>=N` or the decision-record equivalent). Include cursor/continuation guidance without exposing native cursor internals.
6. Preserve `runFsSearch()` and Obsidian's exact-total behavior. Add a compile/test assertion that direct shared calls still return the legacy engines and exact totals.
7. Cover spaces, regex metacharacters, case policy selection, path/file glob constraints, markdown-only constraints, generated-directory exclusions, context, clipping, zero results, and page overflow with fakes.
8. Run targeted shared tests/typechecks and invoke an independent contract/safety validator.

## Acceptance criteria

- Shared exports no native FFF import and starts no runtime resources.
- Existing direct `runFsSearch()` callers compile and retain current `rg`/fallback behavior.
- The new backend seam can represent one bounded FFF page and continuation without claiming an exact corpus total.
- Query translation only consumes already-validated scope/path data and is covered for all in-scope parameters.
- Formatter output remains compact, explicit for empty states, and truthful about exact/lower-bound totals and continuation.
- Targeted shared tests and source/test typechecks pass; independent validation approves the ownership boundary and semantics.

## Stop conditions

- A truthful result contract requires an immediate Obsidian API migration.
- Shared must import FFF SDK/native code or own session lifecycle to make the seam work.
- Safe constraint translation cannot be separated from native initialization.
- Existing exact `rg`/fallback behavior regresses.
- Independent validation still finds misleading totals or unsafe path handling after the repair loop.

## Validation evidence

- [ ] `cd packages/shared && bun test test/fs-axi.test.ts`:
- [ ] `bun run typecheck:shared`:
- [ ] `bun run typecheck:test:shared`:
- [ ] Legacy Obsidian/direct-call compatibility evidence:
- [ ] Exact/lower-bound/cursor formatter examples:
- [ ] Independent validator verdict:
- [ ] Repair attempts and outcomes:
- [ ] Important diff summary:
- [ ] Skipped tests and reason:
- [ ] `jj status` / ownership review:
- [ ] Docs/decision updates:

# Step 3 — Implement the managed FFF finder and cursor lifecycle

## Objective ID

`step-3-finder-lifecycle`

## Description

Add the pinned FFF SDK dependency and a package-owned, injectable lifecycle manager that creates at most one finder per active root, shares concurrent initialization, warms without blocking startup, stores bounded opaque cursors, and destroys all native resources during session shutdown/reload.

## Dependencies

Steps 1 and 2 accepted and committed.

## Parallelization and edit-safety

Serialized because package manifest, lockfile, manager API, lifecycle wiring seam, and tests are coupled. Dependency metadata must not be edited concurrently. Independent validation is read-only after implementation.

## Inputs / files to read

- Step 1 spike/decision.
- Shared backend contract from Step 2.
- `packages/fs-axi/index.ts`, package manifest, tsconfigs, and tests.
- Root `package.json` and `bun.lock`.
- Pi extension lifecycle documentation.
- Upstream `FileFinder` API and Pi extension `ensureFinder()`/shutdown pattern.

## Outputs / files to change

- `packages/fs-axi/package.json`
- `bun.lock`
- New `packages/fs-axi/fff-search.ts` or equivalent focused lifecycle module
- `packages/fs-axi/index.ts` only for minimal lifecycle hook plumbing in this phase
- New/updated `packages/fs-axi/test/fff-search.test.ts`
- `packages/fs-axi/tsconfig.json` and `tsconfig.test.json` only if new files require explicit includes

## Decision context

FFF's benefit depends on reuse. Creating one finder per call recreates the expensive scan and can race native locks. Pi explicitly requires long-lived resources to start after `session_start` and close idempotently on `session_shutdown`. Cursor state is meaningful only while the matching finder/root/query remains alive.

## Recommendation

Create a small `FffSearchManager` with injected SDK factory and clock/token generator where needed. It should support `warm(root)`, `search(root, request, signal)`, and `destroy()`. Use one shared in-flight initialization promise; bind state to canonical root; destroy/recreate on root change; cap cursor entries (for example 200, confirmed in the decision record); fingerprint normalized query parameters; and never expose raw native cursor objects.

## Execution steps

1. Add the exact stable `@ff-labs/fff-node` version to `packages/fs-axi/package.json` runtime dependencies and update `bun.lock` through the repository's package workflow. Do not add `@ff-labs/pi-fff`.
2. Define a narrow injectable SDK/finder structural interface so deterministic tests need no native library.
3. Implement canonical-root binding, single-flight `FileFinder.create()`, non-blocking warm-up, bounded readiness wait, readiness state, and normalized error categories.
4. Configure accepted options: `aiMode:true`, no frecency/history DB paths, no home/root scanning opt-in, no symlink following, and watcher/content index settings from Step 1.
5. Implement idempotent destroy, root-change destroy/recreate, rejection cleanup, and no unhandled warm-up promise failures.
6. Implement bounded opaque cursor storage with query/root fingerprint, page continuation state, eviction, invalid-token errors, and full clearing on root change/shutdown.
7. Honor an already-aborted signal before initialization/search and check cancellation around readiness waits and synchronous native calls. Document that a synchronous native grep cannot be interrupted mid-call if the SDK lacks such support.
8. Add fake tests for concurrent warm/search calls, one create per root, init failure/retry, timeout, root change, stale/mismatched cursor, eviction, abort before call, repeated destroy, and session reload-style teardown/restart.
9. Wire `session_start` to trigger warm-up without delaying startup completion beyond trivial setup, and `session_shutdown` to destroy idempotently. Keep actual tool backend selection for Step 4.
10. Run package/shared typechecks/tests and independent lifecycle/concurrency validation.

## Acceptance criteria

- Runtime dependency is exact and lockfile resolution includes the correct platform package mechanism.
- No finder, watcher, timer, or background scan starts at module import/factory time.
- Concurrent callers share one initialization; failures clear in-flight state and can retry safely.
- Root changes and shutdown destroy native resources and invalidate cursors exactly once.
- Cursor storage is bounded, opaque, fingerprinted, and rejects stale/mismatched use.
- Session warm-up does not block normal startup on full index readiness.
- Fake lifecycle tests and package/shared typechecks pass; independent validator approves cleanup and concurrency.

## Stop conditions

- Stable dependency cannot resolve/load under Bun/Pi.
- Native initialization races despite single-flight orchestration.
- `destroy()` cannot safely clean up after partial initialization or session reload.
- Cursor state cannot be bound to root/query or bounded.
- Warm-up necessarily blocks Pi startup for the full scan.
- Repair requires process-global caches or multiple-root indexes outside confirmed scope.

## Validation evidence

- [ ] Dependency plan/apply command and pinned version:
- [ ] `bun.lock` diff reviewed:
- [ ] Fake lifecycle targeted test command/result:
- [ ] Concurrent-init and retry evidence:
- [ ] Root/cursor invalidation evidence:
- [ ] Shutdown/reload cleanup evidence:
- [ ] `cd packages/fs-axi && bun run typecheck`:
- [ ] `bun run typecheck:test:fs-axi`:
- [ ] `bun run test:fs-axi`:
- [ ] Independent validator verdict:
- [ ] Repair attempts and outcomes:
- [ ] `jj status` / ownership review:

# Step 4 — Route fs_search content calls through FFF with truthful fallback

## Objective ID

`step-4-tool-backend-integration`

## Description

Make FFF the primary execution path for the fs-axi tool's content mode, add cursor-aware schema/output/details, preserve all safe validation and path mode behavior, and implement the Step 1 fallback matrix without silently restarting or changing semantics.

## Dependencies

Steps 2 and 3 accepted and committed.

## Parallelization and edit-safety

Serialized. Tool schema, search execution, cursor continuation, formatter/details, fallback selection, and tests form one contract. Independent semantic/security review runs after edits stop.

## Inputs / files to read

- Shared contract/adapter from Step 2.
- Lifecycle manager from Step 3.
- `packages/fs-axi/index.ts` and tests.
- Step 1 decision/spike fallback matrix.
- `packages/fs-axi/README.md`.
- `packages/obsidian-axi/index.ts` compatibility call.

## Outputs / files to change

- `packages/fs-axi/index.ts`
- `packages/fs-axi/test/fs-axi.test.ts`
- `packages/fs-axi/test/fff-search.test.ts` or a focused tool-integration test
- Shared formatter/contract files and shared tests only for gaps discovered by real integration
- `packages/fs-axi/README.md` may receive preliminary contract updates, finalized in Step 5

## Decision context

The extension currently calls synchronous `runFsSearch()` directly. The new path must await finder readiness, pass the tool AbortSignal, preserve validated root/scope, and return the same compact AXI shape enriched with engine/pagination truth. Fallback is useful only when it preserves the request; it must not disguise stale continuation or case/regex drift.

## Recommendation

Make tool execution async against `FffSearchManager` for `mode="content"`. Continue to call current `runFsSearch()` for `mode="path"`. On an initial content request, use FFF when ready and semantically supported; otherwise invoke existing `runFsSearch()` and label the actual engine. On continuation, require a valid manager cursor and return a clear error if unavailable/stale—never fall back to a fresh first page.

## Execution steps

1. Add failing tool tests for FFF-primary execution, path-mode non-regression, initialization failure fallback, timeout fallback, unsupported-case fallback, zero results, context, clipping, exact/lower-bound formatting, cursor continuation, cursor mismatch, and shutdown behavior.
2. Extend `fs_search` parameters with an optional opaque `cursor` and update descriptions/guidelines to explain continuation and engine behavior without exposing FFF internals.
3. Route content calls through validated scope resolution and the shared pure adapter. Do not let the native backend receive an unchecked path.
4. Implement the exact case/regex/path/fileGlob/generated/markdown constraint choices from Step 1. Preserve default case-insensitive semantics; fallback where exact FFF behavior is unavailable.
5. Map FFF context lines directly while preserving `maxChars`/`full` clipping and overall bounded output. Avoid rereading files solely to reconstruct context when FFF already supplies it.
6. Preserve native file relevance order and source-line order. Do not add custom resorting.
7. Implement fallback categories and structured details that disclose `engine`, `fallbackReason` when applicable, `returned`, `total`, `totalRelation`, `hasMore`, and cursor availability without leaking absolute roots or native objects.
8. Update `searchNext()` so continuation is suggested when `hasMore`, and file inspection remains the highest-value next step for returned matches.
9. Ensure `mode="path"` bypasses FFF entirely and produces byte-for-byte compatible result fields except additive metadata defaults if unavoidable.
10. Verify Obsidian still invokes the synchronous shared path and receives exact totals.
11. Run targeted/shared/package checks and an independent validator focused on safety, truthful output, fallback, and non-goals.

## Acceptance criteria

- Ordinary supported content calls use `engine:"fff"` after readiness; repeated calls reuse one finder.
- Initial FFF failures/timeouts/unsupported combinations use the existing backend with an explicit fallback reason.
- Continuation uses a bound cursor or fails clearly; it never silently restarts through `rg`.
- Default case-insensitive and explicit case-sensitive behavior match the documented contract.
- Safe scope/realpath validation occurs before FFF constraint construction.
- Exact/lower-bound totals and `hasMore` are truthful in text and structured details.
- `mode="path"` and Obsidian direct search remain non-FFF and regression-tested.
- Output remains bounded and definitive for empty states.
- Shared/fs-axi tests and typechecks pass; independent validator approves semantics and safety.

## Stop conditions

- A content request can escape the validated root or bypass realpath containment.
- Most ordinary searches unexpectedly fall back because the adapter contract is wrong.
- Cursor continuation can return results for another query/root or restart silently.
- Text and structured output disagree about total relation or truncation.
- `mode="path"` or Obsidian behavior changes.
- FFF errors become unhandled rejections or leave the manager unusable without safe retry.

## Validation evidence

- [ ] FFF-primary tool test:
- [ ] Fallback matrix tests:
- [ ] Cursor continuation/mismatch tests:
- [ ] Case/regex/scope/glob/context tests:
- [ ] Path-mode non-regression test:
- [ ] Obsidian/direct shared compatibility evidence:
- [ ] `cd packages/shared && bun test test/fs-axi.test.ts`:
- [ ] `bun run test:fs-axi`:
- [ ] `bun run typecheck:shared`:
- [ ] `bun run typecheck:fs-axi`:
- [ ] `bun run typecheck:test:fs-axi`:
- [ ] Independent validator verdict:
- [ ] Repair attempts and outcomes:
- [ ] Important diff / `jj status` review:

# Step 5 — Prove native behavior, repeated-search value, and acceptance closure

## Objective ID

`step-5-native-acceptance-docs`

## Description

Validate the real native SDK against a deterministic fixture and a supported Pi/Bun environment, compare repeated-search behavior with the retained backend, close integration gaps, document the public contract, and complete repository-wide acceptance without absorbing unrelated failures or changes.

## Dependencies

Steps 1–4 accepted and committed.

## Parallelization and edit-safety

Native smoke execution, benchmark analysis, documentation review, and independent test-gap review may run concurrently if they do not edit overlapping files. All repairs and final docs/plan/decision updates are serialized.

## Inputs / files to read

- All changed files and prior phase reports.
- `TESTING.md` and the fs-axi testing skill.
- Step 1 spike/decision.
- `packages/fs-axi/README.md`.
- Root scripts and `bun.lock`.
- `packages/obsidian-axi/index.ts` local search path.

## Outputs / files to change

- `packages/fs-axi/test/fff-search-native.test.ts` or the accepted opt-in native fixture harness
- Optional benchmark script/test under `packages/fs-axi/test/` if it is deterministic and opt-in
- `packages/fs-axi/README.md`
- `docs/spikes/fs-axi-fff-compatibility.md`
- `docs/decisions/fs-axi-fff-search-backend.md`
- `docs/plans/fs-axi-fff-search-backend-plan.md`
- Focused shared/fs-axi regression tests required by acceptance findings

## Decision context

Fake tests prove orchestration but not FFI loading, scan readiness, native cursor behavior, watcher visibility, or package resolution. A real fixture is mandatory. Performance is an architectural claim about repeated searches, so evidence should separate initial scan/first query from warm repeated calls and avoid brittle universal timing assertions.

## Recommendation

Use an isolated temporary git repository with deterministic files, wait for accepted readiness, execute at least two pages and one post-edit watcher/rescan-visible query, then destroy and verify process completion. Keep the smoke opt-in if platform timing makes it unsuitable for every package test, but require it during phase acceptance on one supported platform. Record median/percentile aggregate timings over repeated calls rather than enforcing a hard CI threshold.

## Execution steps

1. Add/run the real native fixture smoke using the pinned installed package. Cover create, readiness, literal/regex/context, path/glob constraints, two-page cursor continuation, edit visibility through watcher or explicit accepted mechanism, root teardown, and process exit.
2. Verify fallback by simulating SDK unavailability/init failure through injection; do not corrupt installed packages.
3. Run the repeated-search benchmark against the deterministic fixture and this repository: report setup/scan, first query, warm query distribution, and comparable repeated `rg` calls. Confirm warm reuse rather than claiming first-call superiority.
4. Run package/shared tests/typechecks and then root validation. Attribute any pre-existing workflow failures precisely; do not repair unrelated packages.
5. Run generated-artifact hygiene and confirm no FFF caches, DBs, native logs, temp repos, or benchmark output were written into tracked/untracked project paths.
6. Update README with architecture, supported behavior, cursor use, exact/lower-bound totals, engine/fallback disclosure, ordering, lifecycle, limitations, and troubleshooting. State that path mode and Obsidian remain unchanged.
7. Update spike/decision with final package version, commands, aggregate results, deviations, and rollout recommendation. Update this plan's checklist/acceptance matrix status.
8. Invoke an independent final validation/synthesis agent to review every acceptance requirement, diff ownership, test evidence, non-goals, and rollback/fallback readiness.
9. Apply at most the allowed repairs, rerun affected checks plus independent validation, and return a final phase report with `readyForAcceptance` and `safeToCommit` separately.

## Acceptance criteria

- Native FFF loads and completes deterministic content searches under the repo's supported Bun/Pi environment.
- Cursor continuation, context, constraints, case policy, watcher/update visibility, teardown, and fallback behave as documented.
- Warm repeated searches demonstrate the intended index-reuse benefit in recorded aggregate evidence.
- No project-local FFF cache/index/log artifacts remain.
- README, decision, spike, and plan accurately describe the delivered contract and deferred scope.
- Shared/fs-axi and root validations pass, or unrelated pre-existing failures are precisely evidenced and approved without being modified.
- Independent final validation maps every acceptance item to evidence and confirms path mode, Obsidian, and unrelated working-copy changes are untouched.

## Stop conditions

- Native smoke fails on the supported target platform after the repair ceiling.
- Watcher/update behavior makes results stale without an accepted rescan/fallback path.
- Warm repeated searches do not show the architectural benefit claimed by the plan.
- Root validation exposes a cross-package contract regression.
- Generated native/index artifacts cannot be kept outside the repository.
- Final diff includes unrelated workflow changes or cannot be committed with isolated filesets.

## Validation evidence

- [ ] Native fixture command/platform/result:
- [ ] Cursor/context/constraint/update/teardown evidence:
- [ ] Fallback simulation result:
- [ ] Repeated-search aggregate benchmark:
- [ ] `bun run test:shared`:
- [ ] `bun run test:fs-axi`:
- [ ] `bun run typecheck:shared`:
- [ ] `bun run typecheck:fs-axi`:
- [ ] `bun run typecheck:test:fs-axi`:
- [ ] `bun run typecheck`:
- [ ] `bun run test`:
- [ ] `bash scripts/check-generated-artifacts.sh`:
- [ ] Skipped/unsupported checks and reasons:
- [ ] README/spike/decision/plan updated:
- [ ] Independent final validator verdict:
- [ ] Repair attempts and outcomes:
- [ ] Final diff and `jj status` ownership review:
- [ ] `readyForAcceptance` / `safeToCommit`:

## Suggested implementation order summary

1. Pin and probe one stable FFF release in temp space; freeze case, constraint, pagination, root, timeout, and fallback decisions.
2. Add the engine-neutral shared contract and pure adapter without changing direct `runFsSearch()` consumers.
3. Add the pinned SDK and package-owned single-flight finder/cursor lifecycle with fake tests.
4. Route only fs-axi content mode through FFF, preserving path mode, Obsidian, and explicit fallback.
5. Prove the native path and repeated-search benefit, close regressions, publish docs/evidence, and run global acceptance.

## Agent prompt for phased execution

Implement `docs/plans/fs-axi-fff-search-backend-plan.md` one committed phase at a time. Act as the primary orchestrator: inspect Jujutsu ownership, launch a phase-scoped workflow for the next uncompleted phase, require substantive edits/tests/review inside that workflow, run an independent validation agent and bounded repair loop, review the phase report and diff, then commit only the phase files with Jujutsu before starting a fresh change for the next phase. Do not let workflow subagents commit. Stop on any plan stop condition, unresolved semantic decision, native compatibility failure, ownership conflict, or validation failure after the repair ceiling. Preserve unrelated `packages/workflows/` changes.

## Agent prompt for dynamic workflow execution

Convert `docs/plans/fs-axi-fff-search-backend-plan.md` into a reviewable `pi-dynamic-workflows` workflow named `implement_fs_axi_fff_search`. First extract the objective manifest and verify dependencies/ownership. Run one workflow per phase in order. Use `parallel(...)` only for explicitly read-only/disjoint research, benchmark analysis, and independent review; execute file-changing objectives sequentially. Every phase must include implementation, narrow validation, an independent semantic validator, up to two bounded repair attempts, and a structured phase report. Workflow agents must never commit. Return control to the primary orchestrator for Jujutsu review/commit before the next phase. Require explicit approval before any implementation file writes.

## Non-goals

- FFF-backed path search, inventory, inspection, mutation, Obsidian search, or other AXI packages.
- Loading upstream Pi FFF tools/autocomplete or overriding Pi built-ins.
- Persistent frecency/history, fuzzy grep, multi-grep, definition classification, git status annotations, health/rescan UI, or user configuration beyond what is required for safe rollout.
- Removing `rg`/TypeScript fallback or guaranteeing FFF on unsupported roots/platforms.
- Exact full-corpus counts from paginated FFF searches.
- Optimizing normal FFF memory/watcher/native dependency cost.
- A universal benchmark claim or hard timing SLA across repositories and machines.

## Risks and gates

| Risk | Impact | Mitigation | Gate |
|---|---|---|---|
| Stable SDK/native package fails under Bun/Pi | Integration unusable | Temp-package load probe and supported-platform native smoke before/after dependency change | Phase 0 and Phase 4 must pass |
| Default case-insensitive semantics differ from FFF smart-case | Silent missed matches | Probe exact behavior; normalize safely or route affected requests to fallback | Compatibility matrix and tests required |
| FFF query parser interprets content as constraints | Incorrect or unsafe results | Pure validated translation, fixture coverage for spaces/globs/regex, fallback unsupported cases | Phase 1/3 independent safety review |
| Page-local matches are reported as exact totals | Misleading AXI output | `totalRelation`, `returned`, `hasMore`, cursor, visible lower-bound formatting | Shared contract gate |
| Cursor used with another root/query/session | Wrong continuation results | Opaque bounded store with canonical-root/query fingerprint and teardown invalidation | Lifecycle and tool tests |
| Startup blocks on initial scan | Poor Pi startup | Start from `session_start` without awaiting full readiness; bounded first-call wait then fallback | Lifecycle timing/fake test |
| Concurrent calls race native creation/locks | Deadlock or duplicate indexes | Shared in-flight promise and retry cleanup adapted from upstream Pi extension | Concurrency tests |
| Watcher/finder survives reload/shutdown | Resource leak/stale root | Idempotent `session_shutdown` destroy and root-change invalidation | Lifecycle validator and native process-exit smoke |
| Fallback hides a failure or restarts pagination | Duplicate/wrong results | Explicit fallback reasons; continuation never falls back to page one | Tool contract tests |
| Shared refactor migrates Obsidian accidentally | Cross-package semantic regression | Preserve synchronous `runFsSearch()` and exact legacy behavior; compile/regression check | Phase 1/3/4 gate |
| Path mode changes accidentally | Scope expansion/regression | Explicit bypass and regression assertions | Phase 3 gate |
| Generated FFF artifacts enter repo | Hygiene/secret/noise risk | Temp roots, no DB paths, artifact script, `jj status` review | Every phase and final gate |
| Unrelated workflow changes enter commits | Ownership loss | Ownership checks and explicit phase filesets | Primary orchestrator commit gate |
| Warm searches show no meaningful benefit | Architectural claim fails | Aggregate benchmark separating scan/first/warm paths | Stop in Phase 0 or Phase 4 |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Stable pinned FFF SDK selected | Phase 0 spike/decision with exact tag, commit, package version, and load probe | pending |
| FFF is primary for supported fs-axi content calls | Tool integration tests and native fixture details show `engine:"fff"` | pending |
| Existing fallback remains available and explicit | Failure/timeout/unsupported semantic tests with `fallbackReason` and actual engine | pending |
| Content output is bounded and paginable | Cursor tests, `hasMore`, clipping/context tests, formatter snapshots/examples | pending |
| Totals are truthful | Exact/lower-bound contract tests and independent review | pending |
| Safe path containment is preserved | Scope/realpath/constraint tests and security validator report | pending |
| Current case and regex semantics are preserved | Compatibility matrix plus fake/native tests or documented fallback cases | pending |
| Finder initialization is single-flight | Concurrent fake lifecycle test and create-call count | pending |
| Startup warm-up is non-blocking | Lifecycle test/phase evidence and bounded readiness policy | pending |
| Finder/cursors are cleaned on root change and shutdown | Lifecycle tests and native process-exit smoke | pending |
| Cursor cannot cross query/root/session | Fingerprint, stale-token, mismatch, and eviction tests | pending |
| `mode="path"` remains unchanged | Explicit path bypass/regression tests | pending |
| Obsidian remains on direct shared `rg`/fallback search | Compile/regression evidence for `localSearch()` and exact totals | pending |
| No persistent frecency/history added | Dependency/config diff and lifecycle review | pending |
| Native integration works on a supported platform | Phase 4 native fixture command/platform/result | pending |
| Warm repeated search benefit is demonstrated | Aggregate benchmark in spike with scan/first/warm separation | pending |
| Package/shared validations pass | Recorded targeted test and typecheck commands | pending |
| Root validation and artifact hygiene pass | `bun run typecheck`, `bun run test`, artifact script, attributed exceptions | pending |
| Documentation and decision records match implementation | README/spike/decision/plan final review | pending |
| Unrelated working-copy changes remain untouched | Path-scoped diff, ownership report, and explicit Jujutsu filesets | pending |
