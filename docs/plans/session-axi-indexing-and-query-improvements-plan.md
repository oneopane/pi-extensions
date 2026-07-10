---
plan: Session AXI lifecycle indexing, query correctness, and workflow context improvements
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic shared/session-axi tests, lifecycle and cancellation integration tests, indexed-search work-counter benchmarks, package typechecks/tests, root typecheck/test, and generated-artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan deepens Session AXI from a stateless JSONL scanner into a lifecycle-managed, rebuildable `SessionCatalog` that composes the existing shared Pi session metadata index with incremental parsed-entry search, bounded query planning, true current-session access, structured reports, and workflow-friendly context references. Pi session JSONL files remain canonical; all metadata/search indexes are disposable derived state. Baseline prerequisites are the existing `packages/shared/src/pi/session-index` metadata store, deterministic synthetic session fixtures, a package-resolved Pi extension lifecycle, and explicit ownership isolation because the current working copy contains unrelated workflow changes.

> **Claim to prove:** Session AXI can answer current, project, and global session queries correctly and safely while amortizing discovery/parsing across calls and Pi sessions, reducing repeated broad-search cost by an order of magnitude on warm indexes without blocking startup, weakening redaction, making derived state authoritative, or hiding freshness and truncation limits.

## Before starting

Read these completely before editing:

1. `AGENTS.md`
2. `TESTING.md`
3. `packages/shared/AGENTS.md`
4. `packages/session-axi/AGENTS.md`
5. `packages/session-axi/README.md`
6. `packages/session-axi/index.ts`
7. `packages/session-axi/test/session-axi.test.ts`
8. `packages/shared/src/session-axi/index.ts`
9. `packages/shared/test/session-axi.test.ts`
10. `packages/shared/src/pi/session-index/types.ts`
11. `packages/shared/src/pi/session-index/parse.ts`
12. `packages/shared/src/pi/session-index/roots.ts`
13. `packages/shared/src/pi/session-index/scan.ts`
14. `packages/shared/src/pi/session-index/query.ts`
15. `packages/shared/src/pi/session-index/store.ts`
16. `packages/shared/src/pi/session-index/register.ts`
17. `packages/shared/src/pi/session-index/adapters.ts`
18. `packages/shared/test/pi-session-index.test.ts`
19. `docs/plans/shared-pi-session-index/design.md`
20. `docs/plans/shared-pi-session-index/plan.md`
21. Pi SDK session documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
22. Pi extension lifecycle documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
23. Pi session-format documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/session-format.md`
24. Root `package.json`, `packages/shared/package.json`, and `packages/session-axi/package.json`
25. Historical Session AXI performance evidence under `~/.pi/workflows/artifacts/runs/` only when needed for an opt-in local benchmark; do not commit or expose raw session content

Before touching outputs, inspect `jj_dashboard({view:"current"})`, `jj_changes({mode:"ownership"})`, and path-scoped diffs. At plan creation, 16 unrelated adaptive-workflow files are modified in the current working copy. Session AXI/shared paths are not part of those reported changes; stop if ownership changes before implementation or if a phase commit cannot be isolated.

## Scope and ownership boundaries

### `packages/shared/src/pi/session-index`

Owns canonical-file metadata indexing primitives:

- safe root discovery and bounded session-file scanning;
- rebuildable metadata records, aliases, annotations, and links;
- exact/unique session-reference resolution;
- index storage safety, versioning, and cross-process coordination primitives that are generic to Pi sessions.

It remains headless and must not register tools, commands, or Pi lifecycle handlers.

### `packages/shared/src/session-axi`

Owns the deep headless `SessionCatalog` implementation:

- parsed/redacted session-entry representation;
- process-wide caching and single-flight parsing;
- lifecycle-callable incremental reconciliation and active-session tail indexing;
- content-search adapter interface and query planner;
- multi-query/structured filtering, ranking, grouping, and bounded formatting;
- current-session snapshots supplied by an adapter;
- usage/error/lineage/context-packet reports;
- cancellation, progress events, freshness, diagnostics, and work counters.

It may compose `pi/session-index` but must not depend on extension packages or start background work at import time.

### `packages/session-axi`

Owns the Pi adapter:

- tool registration and schemas;
- `session_start`, `agent_settled` or equivalent, and `session_shutdown` lifecycle wiring;
- process-wide catalog acquisition/release;
- current `SessionManager` snapshot adapter;
- background warm/reconciliation scheduling;
- user-facing progress updates and safe configuration;
- shell-guidance interception and package documentation.

### In scope

- Correct `scope:"current"` behavior for query/read/report, including in-memory workflow subagent sessions.
- Deterministic, ambiguity-safe session-reference resolution.
- Distinct and truthful `overview`, `usage_stats`, `error_stats`, `handoff_context`, `lineage`, and `index_status` semantics.
- AbortSignal propagation, progress updates, duration/work budgets, and partial-result reporting.
- Multi-query search and structured filters for time, cwd, role, tool, tool errors, model/provider, and entry IDs.
- Process-wide caches, promise single-flight, incremental active-session tail parsing, and background reconciliation.
- A persistent, redacted content-search adapter chosen through a Phase 0 spike; a ripgrep prefilter/fallback remains available where appropriate.
- Query-cost planning, freshness metadata, ranking/grouping, and matching-session output semantics.
- Structured context packets and generic session/artifact links without coupling Session AXI to workflows internals.
- Privacy/retention configuration, index diagnostics, deterministic tests, and opt-in real-corpus benchmarks.

### Out of scope

- Rewriting, moving, deleting, or making the index authoritative over canonical Pi session JSONL files.
- Indexing hidden reasoning, media payloads, raw credentials, or unrestricted tool payloads.
- A remote/networked session search service.
- Automatic model-generated session summaries in the indexing path.
- Session mutation tools or agent-controlled index rebuild commands; manual rebuild, if added, is a user command over disposable derived state.
- Replacing Pi `SessionManager`, changing Pi session format, or owning session filenames.
- Workflow artifact parsing inside Session AXI; Session AXI may expose generic links, while the workflows package owns artifact content.
- Cross-package PAM integration beyond preserving existing generic metadata/index interfaces.
- Hard wall-clock promises for arbitrary user corpora or storage devices; deterministic work-counter and relative benchmark gates are authoritative.

## Confirmed implementation decisions

1. **Canonical logs, derived indexes.** Pi JSONL files are the source of truth. Metadata/content indexes are rebuildable and disposable.
2. **Deep `SessionCatalog` seam.** Tools call one catalog interface; discovery, indexing, freshness, parsing, redaction, query planning, and reporting remain hidden behind it.
3. **Compose the existing metadata index.** Do not create a second session metadata store inside Session AXI.
4. **Lifecycle starts background work.** Extension factories remain side-effect free; acquire/start the catalog on `session_start` and release/flush it on `session_shutdown`.
5. **Process-wide, not extension-instance-local.** Workflow subagents create fresh extension instances, so caches/index coordinators are keyed process-wide by index/session roots and reference-counted.
6. **Cross-process changes require reconciliation.** Lifecycle hooks capture this process, while stat sweeps/watch hints and persistent state detect sessions written by other Pi processes.
7. **Single-flight is mandatory.** Concurrent searches over the same unchanged file await one parse/index promise.
8. **Incremental append handling.** Track file identity, size, mtime, parser/redaction versions, and last indexed offset; parse only appended complete JSONL entries when safe and rebuild one file on truncate/replace/version mismatch.
9. **Background work must not block startup.** Open existing index synchronously within a small budget; warm project sessions first and reconcile global roots during idle/background work.
10. **Queries expose freshness.** Results report index readiness/lag, candidate/parsed files, truncation, and whether strict reconciliation occurred.
11. **Current means current.** `scope:"current"` uses exactly the active session snapshot/file, never a project-wide scan.
12. **In-memory sessions are supported.** The extension adapts `ctx.sessionManager` branch/context entries when no session file exists.
13. **Multi-query scans once.** Several query terms share one corpus traversal and parsed-entry evaluation.
14. **Structured filtering remains parser-authoritative.** Ripgrep/FTS may generate candidates, but JSON parsing/redaction/role/tool predicates determine final results.
15. **Ripgrep is an optimization/fallback, not returned raw output.** Use safe argv/JSON output internally and preserve a pure TypeScript fallback when `rg` is unavailable.
16. **Resolution is exact or explicitly ambiguous.** Prefer exact session ID/path/owner matches, then unique prefixes; never silently choose the first ambiguous record.
17. **Report names are truthful.** Usage reports include available model/token/cost/turn data; error reports group actual failure classes; unsupported metrics are marked unavailable.
18. **Cancellation and partial results are first-class.** Long searches honor Esc/AbortSignal, stream progress, and return bounded partial evidence on budget exhaustion when safe.
19. **Context packets are extractive and structured.** They contain decisions/evidence/references, not hidden reasoning or model-authored speculation by default.
20. **Privacy precedes speed.** Persistent content stores only the redacted searchable projection, uses restrictive permissions, supports metadata-only/off modes, and records parser/redaction schema versions.
21. **No broad scans by accident.** Global scope, large file budgets, and strict freshness produce visible cost estimates/warnings; defaults remain project-scoped and bounded.
22. **Performance acceptance uses work counters.** Deterministic tests prove unchanged files are not reparsed and concurrent queries coalesce; opt-in local benchmarks report relative wall-time improvements.

## Open technical decisions to resolve in Phase 0

These are implementation-adapter decisions, not unresolved product semantics:

- Persistent content-search backing: SQLite/FTS with a test adapter versus a versioned redacted index plus ripgrep candidate search. Confirm Node/Pi runtime compatibility, cross-process behavior, packaging cost, and corruption recovery before selection.
- File-watching strategy: watcher as a hint plus stat reconciliation, or reconciliation-only for the first milestone. Correctness must never depend solely on watcher delivery.
- Background scheduling primitive: bounded timer/idle queue or explicit cooperative batches. It must be abortable and must not keep Pi alive after shutdown.
- Exact privacy defaults for content indexing: recommend project/global metadata index on, redacted content index on for trusted local sessions, with environment/project opt-out and retention controls.

Record the accepted decisions in `docs/decisions/session-axi-catalog-contract.md` or an equivalent focused decision record before production storage work.

## Agent execution rules

- Implement this plan through phase-scoped workflows when consumed by `/workflow-implement-plan`.
- The primary agent/session is exclusively the orchestrator: it launches workflows, reviews phase reports, asks for approvals/decisions, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive repository research, file edits, test execution, review, failure analysis, repair, and synthesis happen inside workflows.
- Execute file-changing steps in dependency order within each phase unless the plan explicitly proves disjoint edit scopes.
- Parallelize only read-only research/review/benchmark analysis or implementation tasks with explicitly disjoint files after shared contracts are frozen.
- Do not start a dependent step or phase until prerequisite acceptance criteria pass or a deferral is explicitly documented.
- After each step, run narrow validation, update docs/decision records when status/risk changes, and inspect Jujutsu status and the path-scoped diff.
- Every phase ends with an independent validation agent that did not implement it. Mechanical tests and semantic/privacy review are separate for storage/lifecycle phases.
- Run one ordinary repair for localized defects and at most one escalated semantic repair. Rerun independent validation after repair.
- Workflow subagents must not commit, squash, rebase, describe, or create Jujutsu changes.
- After a phase passes, the primary orchestrator reviews ownership, commits only explicit phase filesets, and starts/uses a clean fresh working change.
- Stop if validation fails after the repair ceiling, derived-state corruption cannot be recovered safely, cancellation cannot bound work, privacy semantics are unclear, or ownership cannot be isolated.

## Ground rule for every step and phase

1. Read latest files and current package versions rather than relying on plan line numbers.
2. Inspect ownership and pre-existing changes before editing.
3. Build deterministic synthetic corpora; never use the user’s real session history as a required test fixture.
4. Add tests before declaring query/index behavior complete.
5. Run the narrowest applicable checks first:
   - `cd packages/shared && bun test test/session-axi.test.ts test/pi-session-index.test.ts`
   - `bun run typecheck:shared`
   - `bun run typecheck:test:shared`
   - `cd packages/session-axi && bun run typecheck`
   - `cd packages/session-axi && bun run test`
6. For lifecycle behavior, use a fake `ExtensionAPI`/session manager or deterministic SDK session; do not require live models.
7. For performance, assert parse/reconcile counters and single-flight behavior. Any real-corpus benchmark is opt-in, redacted, and reports only aggregate timings/counts.
8. Propagate and test AbortSignal at every file/query loop; do not add uninterruptible background work.
9. Update `packages/session-axi/README.md`, shared exports/docs, and decision records whenever the interface/storage/privacy contract changes.
10. Each phase report includes changed files, validation commands/results, skipped checks, parser/index work counters, privacy/freshness findings, important diff summary, and Jujutsu status.
11. Independent validators inspect canonical-log immutability, redaction, cross-process/store safety, cancellation, truthful result semantics, and unrelated-file preservation—not only green tests.
12. At final acceptance, run affected package tests/typechecks, `bun run typecheck`, `bun run test`, and `bash scripts/check-generated-artifacts.sh`; precisely attribute unrelated failures.
13. The primary orchestrator commits only after `safeToCommit: true` and ownership inspection agree.

## Forbidden shortcuts

- Do not replace canonical session JSONL with index state.
- Do not build a second metadata index instead of composing `packages/shared/src/pi/session-index`.
- Do not start watchers, timers, databases, or background scans at extension import/factory time.
- Do not create one cache per workflow subagent extension instance.
- Do not let concurrent queries parse the same unchanged file independently.
- Do not rely solely on `fs.watch` for correctness.
- Do not perform a full global reconciliation synchronously during every `session_start` or query.
- Do not return raw ripgrep/JSONL lines to agents.
- Do not persist unredacted messages, tool arguments/results, hidden reasoning, or media in a content index.
- Do not claim `scope:"current"` while scanning project sessions.
- Do not accept `query` or report kinds that the implementation ignores.
- Do not silently resolve ambiguous session prefixes to the first match.
- Do not label bounded returned hits as an exact corpus-wide total.
- Do not return unrelated session metadata alongside search hits.
- Do not ignore AbortSignal or `onUpdate` during long work.
- Do not use wall-clock-only performance tests as correctness gates.
- Do not make global scope or thousands-of-files scans the default.
- Do not couple shared code to workflows, PAM, or extension registration.
- Do not add model-generated summaries to the deterministic indexing path.
- Do not let workflow subagents commit or collapse all phases into one workflow run.
- Do not overwrite or commit unrelated adaptive-workflow changes in the current working copy.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-catalog-contract-benchmark` | pending | none | Read-only spikes may parallelize; contract write serialized | Decision record, benchmark fixtures/harness, public internal contracts only | Frozen semantics, storage-adapter decision, baseline/work-counter matrix |
| 2 | `step-2-query-correctness-control` | pending | Step 1 | no | Shared Session AXI types/query/read/report, extension schemas, focused tests | True current scope, deterministic resolve, cancellation/progress/budgets, truthful reports |
| 3 | `step-3-lifecycle-cache-reconciliation` | pending | Steps 1–2 | no | Shared catalog/cache/reconciliation, extension lifecycle adapter, tests | Process-wide single-flight cache, incremental tails, background lifecycle |
| 4 | `step-4-persistent-content-search` | pending | Steps 1–3 | Storage/search adapters may split after schema freeze | Persistent content adapter, query planner, multi-query/filter/ranking tests | Warm indexed search, hybrid fallback, freshness/cost diagnostics |
| 5 | `step-5-context-lineage-integration` | pending | Steps 2–4 | Read-only design may parallelize; shared contracts serialized | Context packets, stable refs, lineage/link extraction, extension schemas/tests | Workflow-friendly deterministic context and session lineage |
| 6 | `step-6-reports-diagnostics` | pending | Steps 2–5 | Report implementations may split by disjoint files after types freeze | Usage/error/index reports, ranking/grouping/output semantics, tests | Truthful operational analytics and index diagnostics |
| 7 | `step-7-docs-privacy-acceptance` | pending | Steps 1–6 | Docs/test-gap review may parallelize; fixes serialized | README/docs, privacy config, missing tests, acceptance evidence | Public contract, deterministic closure, rollout guidance |

## Phase execution groups

Each phase workflow implements its listed steps, invokes an independent validation agent, enters a bounded repair loop on failure, and returns a structured phase report. The primary orchestrator then reviews ownership and performs the Jujutsu commit before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and benchmark | Step 1 | Freeze SessionCatalog semantics, storage/search adapter, privacy model, and deterministic performance evidence | Decision record accepted; synthetic benchmark is red-capable; no production lifecycle behavior changes accidentally | `session-axi: define indexed catalog contract` |
| Phase 1 — Correctness and control | Step 2 | Correct public query/read/report semantics and make all scans cancellable, bounded, and observable | Focused shared/extension tests and typechecks pass; independent semantic review finds no misleading modes/reports | `session-axi: correct query and control semantics` |
| Phase 2 — Lifecycle and indexed search | Steps 3–4 | Add process-wide lifecycle reconciliation, incremental caches, persistent redacted content search, and multi-query planning | Single-flight/incremental/cross-process/fallback tests pass; startup and privacy gates reviewed | `session-axi: add lifecycle-managed indexed search` |
| Phase 3 — Context and diagnostics | Steps 5–6 | Add context packets, stable refs, lineage, truthful analytics, ranking, and index status | Context/report fixtures pass; no cross-package coupling or sensitive persistence | `session-axi: add context and index diagnostics` |
| Phase 4 — Documentation and acceptance | Step 7 | Close docs, privacy/rollout controls, deterministic package/root validation, and performance evidence | Package/root gates, hygiene, semantic/privacy review, and relative benchmark pass or skips are justified | `session-axi: document and validate indexed catalog` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `session_axi_indexed_catalog`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with implementation agent(s), independent mechanical validation and semantic/privacy review, one bounded repair loop, a structured phase report, and a primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-catalog-contract-benchmark`
  - Phase 1: `step-2-query-correctness-control`
  - Phase 2: `step-3-lifecycle-cache-reconciliation`, then `step-4-persistent-content-search`
  - Phase 3: `step-5-context-lineage-integration`, then `step-6-reports-diagnostics`
  - Phase 4: `step-7-docs-privacy-acceptance`
- `parallel-safe-work`:
  - Read-only Pi lifecycle/storage-backend/ripgrep compatibility research.
  - Independent inventories of query correctness, report semantics, lifecycle hooks, and privacy risks.
  - Disjoint report implementation after shared types are frozen.
  - Post-edit documentation, test-gap, privacy, and performance analysis.
- `parallel-unsafe-work`:
  - Changes to `SessionCatalog` contracts, index schema/versioning, redaction, or cross-process storage.
  - Concurrent edits to `packages/shared/src/session-axi/index.ts` until it is decomposed.
  - Lifecycle/cache work before current/query semantics are accepted.
  - Persistent search work before reconciliation and storage adapter decisions are accepted.
  - Repair edits while validation/benchmark processes are still running.
- `global-validation`:
  - `cd packages/shared && bun test test/session-axi.test.ts test/pi-session-index.test.ts`
  - `bun run typecheck:shared`
  - `bun run typecheck:test:shared`
  - `cd packages/session-axi && bun run typecheck && bun run test`
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
  - path-scoped Jujutsu diff/status/ownership review
- `global-stop-conditions`:
  - No persistent adapter satisfies Pi runtime compatibility, cross-process safety, rebuildability, and privacy requirements.
  - Canonical session files would need mutation or index authority.
  - Background work cannot be bounded/cancelled or prevents Pi shutdown.
  - Current/in-memory session semantics cannot be implemented through supported extension context.
  - Redaction cannot be applied before persistent content storage.
  - Deterministic tests cannot prove parse-once/single-flight behavior.
  - Required paths overlap unrelated working-copy changes without safe isolation.
  - Validation fails after one ordinary and one explicitly justified semantic repair.
  - Scope expands into remote services, workflow internals, PAM orchestration, or session mutation without approval.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-catalog-contract-benchmark` | 1 | Phase 0 | none | Shared/session-axi sources/tests, shared Pi session index, lifecycle docs, old index plans | Decision record, focused benchmark/fixture files, staged types only | Red-capable synthetic baseline, typecheck, contract review | research only | Storage/privacy/lifecycle semantics remain ambiguous |
| `step-2-query-correctness-control` | 2 | Phase 1 | Step 1 | Shared Session AXI core, extension schemas, current tests, SessionManager APIs | Shared query/read/report modules, extension schemas/adapter, tests | Current/in-memory/resolve/report/cancel/progress tests; package typechecks | no | Public compatibility or in-memory current access is unresolved |
| `step-3-lifecycle-cache-reconciliation` | 3 | Phase 2 | Steps 1–2 | Shared index store/scan, extension lifecycle docs, catalog contract | Catalog/cache/reconciliation modules, extension lifecycle adapter, tests | Single-flight, append/truncate/delete, lifecycle, startup-budget tests | no | Cross-process/store safety or shutdown behavior is unsafe |
| `step-4-persistent-content-search` | 4 | Phase 2 | Steps 1–3 | Accepted storage spike, catalog/cache, parser/redaction, rg tooling | Persistent search adapter, query planner, filters/ranking, tests | Multi-query one-pass, warm-index, fallback, freshness, privacy tests | adapters only | Backend/fallback cannot preserve semantics or privacy |
| `step-5-context-lineage-integration` | 5 | Phase 3 | Steps 2–4 | Parsed entries, Pi parentSession/links, workflow result shape only as generic evidence | Context-packet/lineage/stable-ref modules, extension schemas, tests | Current/in-memory packet, lineage, link extraction tests | research only | Requires workflows-package dependency or model summarization |
| `step-6-reports-diagnostics` | 6 | Phase 3 | Steps 2–5 | Report implementation/types, usage-bearing session fixtures, catalog diagnostics | Report modules/types/formatters/schemas/tests | Usage/error/index/lineage semantics and grouping tests | after types freeze | Required metrics unavailable or report names remain misleading |
| `step-7-docs-privacy-acceptance` | 7 | Phase 4 | Steps 1–6 | All changed files, README/testing/package manifests | README/docs/config, missing tests, justified package scripts | Package/root gates, hygiene, semantic/privacy review, relative benchmark | analysis only | Caused failures, privacy gaps, or docs/runtime disagreement remain |

### Workflow conversion notes

- The initial manifest-extraction agent reads this plan and returns only the current phase’s objective IDs, dependencies, edit scopes, validation commands, performance/privacy gates, and stop conditions.
- `/workflow-implement-plan` launches one workflow for each phase. Phase 2 executes Step 3 before Step 4; Phase 3 executes Step 5 before Step 6.
- Use `parallel(...)` for read-only storage-adapter research, query/report touchpoint inventories, privacy review, and post-edit test-gap analysis.
- Use a sequential `for ... of` loop for contract, shared-index schema, lifecycle, persistent storage, and extension-schema writes.
- The Phase 0 validator confirms the benchmark can fail on repeated parsing and that the storage decision is package/runtime compatible.
- The Phase 1 validator checks true current scope, in-memory current support, ambiguity errors, truthful report semantics, cancellation, progress, and bounded partial results.
- The Phase 2 validator checks process-wide sharing across extension instances, single-flight parsing, append/truncate/delete invalidation, startup non-blocking behavior, cross-process recovery, redaction-before-persistence, multi-query one-pass behavior, and fallback equivalence.
- The Phase 3 validator checks stable context/lineage references, no workflow-package coupling, actual usage/error semantics, matching-session output, ranking/grouping, and index status.
- Run the repair loop only for localized implementation/test defects. Stop on backend incompatibility, privacy uncertainty, canonical-log mutation, cross-process corruption, or repeated validation failure.
- Final synthesis reconciles work counters, relative benchmark results, correctness/privacy reviews, changed files, skipped checks, compatibility notes, and Jujutsu status.
- Workflow subagents never commit. The primary orchestrator commits only explicit validated phase filesets.
- Resulting workflows write approved implementation files. `--dry-run` or `--review-only` workflows produce contract/benchmark/storage recommendations without mutation.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- `approval-policy`: require approval after the Phase 0 storage/privacy decision and before any scope expansion or dependency addition
- `fresh-session-execution`: fresh session per phase and independent fresh validation/review sessions
- `phase-checkpoints`: checkpoint after each phase report, benchmark result, and Jujutsu commit
- `phase-commit-policy`: primary orchestrator only; explicit filesets; never include unrelated workflow files
- `max-iterations`: one implementation attempt, one ordinary repair, and at most one justified semantic/storage repair per phase
- `checkpoint-guidance`: persist objective status, index schema/parser/redaction versions, work counters, freshness/cancellation evidence, changed files, validation, privacy findings, and stop reason

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-catalog-contract-benchmark` | `packages/shared/src/session-axi/index.ts`, `packages/shared/src/pi/session-index/types.ts`, `store.ts`, `packages/session-axi/index.ts` | Old session-index plans, Pi lifecycle docs, existing tests | Synthetic red-capable benchmark and contract review | Storage/lifecycle/privacy decision unresolved |
| `step-2-query-correctness-control` | `packages/shared/src/session-axi/index.ts:390-565`, `packages/session-axi/index.ts:1-180` | Shared index query/adapters, test fixtures | Current/in-memory/resolve/report/cancel tests | Compatibility or current-session adapter unclear |
| `step-3-lifecycle-cache-reconciliation` | `packages/shared/src/pi/session-index/scan.ts`, `store.ts`, `packages/session-axi/index.ts` | Pi extension lifecycle docs, shared storage helpers | Single-flight/incremental/lifecycle tests | Cross-process or shutdown safety unclear |
| `step-4-persistent-content-search` | Accepted decision record, parser/redaction, catalog interfaces | Ripgrep/SQLite adapter evidence, package manifests | Multi-query/warm-index/fallback/privacy tests | Backend cannot satisfy portability/privacy |
| `step-5-context-lineage-integration` | Parsed session entry types, Pi session header/link types | Handoff package docs, workflow tool result format as generic input | Packet/lineage/stable-ref tests | Requires cross-package dependency or speculative summaries |
| `step-6-reports-diagnostics` | Report types/functions/formatters and usage-bearing fixtures | Session format docs, dashboard patterns | Usage/error/index/lineage report tests | Metrics unavailable or semantics misleading |
| `step-7-docs-privacy-acceptance` | `packages/session-axi/README.md`, `TESTING.md`, all changed tests | Package/root manifests and old design docs | Package/root tests, hygiene, semantic/privacy review | Docs/runtime disagreement or caused failure |

## Phase 0 — Contract and benchmark

# Step 1 — Freeze the SessionCatalog contract and storage decision

## Objective ID

`step-1-catalog-contract-benchmark`

## Description

Define the deep `SessionCatalog` interface, exact query/read/report semantics, lifecycle/freshness/privacy invariants, and a deterministic baseline that reproduces repeated parse/normalization work. Run bounded spikes for the persistent content-search adapter and record the accepted design before production behavior changes.

## Dependencies

- Existing shared Pi session metadata index and Session AXI parser.
- Pi extension lifecycle and SessionManager behavior.
- Synthetic session corpus generation.
- Package/runtime compatibility evidence for candidate persistence/search adapters.

## Parallelization and edit-safety

Read-only spikes may fan out across SQLite/FTS compatibility, ripgrep JSON candidate search, lifecycle semantics, current in-memory sessions, and privacy. Contract, benchmark fixture, and decision-record writes are serialized.

## Inputs / files to read

- All “Before starting” sources
- Shared storage helpers under `packages/shared/src/storage/`
- Package lock/manifests for dependency/runtime constraints
- Existing workflow artifact timing aggregates only as redacted baseline evidence

## Outputs / files to change

- `docs/decisions/session-axi-catalog-contract.md` or equivalent
- Focused synthetic corpus/benchmark helpers under shared tests or `packages/session-axi/test/fixtures/`
- Staged shared types/interfaces only if needed to freeze the contract
- No lifecycle or persistent production behavior yet

## Decision context

Session AXI currently reparses bounded JSONL files and rebuilds normalized search text for each query. Historical completed workflow artifacts showed 96 `session_query` calls across 12 workflows, with median 40.2 seconds and p95 290.7 seconds; usage was concentrated in recovery and one dedicated protocol-mining workflow. The existing shared metadata index already persists session records but Session AXI does not query it for content search, and the current API has correctness gaps (`scope:"current"`, ignored report `query`, weak report-kind differentiation, first-match ref resolution).

## Recommendation

Define a small external catalog interface—`query`, `read`, `report`, `reconcile`, `status`, `acquire/release`—with internal metadata/content/current-session adapters. Use a deterministic in-memory adapter in tests and select one persistent production adapter after the spike. Freeze parser/redaction/index versions, query-budget/freshness semantics, and the rule that tools remain read-only over canonical sessions while lifecycle code may mutate disposable Pi-owned indexes.

## Execution steps

1. Capture a synthetic baseline where N distinct queries over unchanged files cause repeated parsing/normalization under the current implementation.
2. Add instrumentation counters for discovered, statted, parsed, normalized, cache-hit, candidate, and returned entries in the benchmark harness.
3. Specify exact semantics for current/project/global scope, search totals/truncation, matching sessions, stable refs, ambiguity, cancellation, partial results, and report kinds.
4. Specify the `SessionCatalog` lifecycle contract, process-wide keying/ref counting, freshness modes (`eventual` and `strict`), and shutdown behavior.
5. Spike the candidate persistent content adapters against the package-resolved Node/Pi runtime and production packaging.
6. Spike safe `rg --json -F -i` candidate generation and pure TypeScript fallback equivalence.
7. Specify persistent redacted projection fields, permissions, retention/exclusion configuration, schema versions, and rebuild/corruption recovery.
8. Specify cross-process writer/reader coordination; reject reliance on the existing in-process promise queue alone.
9. Record the selected adapter and rejected alternatives in the decision record.
10. Have an independent reviewer validate that the contract is deep, generic, rebuildable, abortable, and privacy-preserving.

## Acceptance criteria

- A reviewed decision record defines the SessionCatalog interface and module seams.
- The synthetic baseline deterministically goes red on repeated parsing/normalization.
- Current/project/global, totals/truncation, report kinds, and ref ambiguity semantics are explicit.
- Persistent adapter choice is proven compatible with Pi runtime/package constraints or the plan stops.
- Cross-process, crash recovery, startup budget, lifecycle, and privacy rules are explicit.
- Canonical sessions remain untouched and authoritative.
- No hidden reasoning/media/raw secrets are included in the indexed projection.
- Narrow contract/benchmark tests and affected typechecks pass.

## Stop conditions

- No adapter can satisfy portability, rebuildability, cross-process safety, and privacy.
- The design requires canonical session mutation or extension-package dependencies in shared.
- In-memory current-session data cannot be adapted without unsupported Pi APIs.
- Benchmark counters cannot distinguish repeated parse work deterministically.
- A new production dependency requires approval and has not been reviewed.
- Required paths overlap unrelated changes without isolation.

## Validation evidence

- [ ] Decision record/path:
- [ ] Current behavior baseline and work counters:
- [ ] Persistent adapter compatibility evidence:
- [ ] Ripgrep/fallback spike evidence:
- [ ] Lifecycle/current-session API evidence:
- [ ] Privacy/redaction projection review:
- [ ] Targeted tests/typechecks:
- [ ] Important diff and Jujutsu ownership summary:
- [ ] Rejected alternatives:

## Phase 1 — Correctness and control

# Step 2 — Correct query semantics and add cancellation, progress, and budgets

## Objective ID

`step-2-query-correctness-control`

## Description

Make the existing tools truthful and controllable before optimization: implement real current-session scope (including in-memory sessions), ambiguity-safe resolution, distinct report semantics, structured filters, matching-session output, AbortSignal propagation, progress updates, cost planning, and bounded partial results.

## Dependencies

- Step 1 accepted SessionCatalog/query contract.
- Current SessionManager snapshot adapter shape.
- Existing parser/redaction and metadata-index APIs.

## Parallelization and edit-safety

Serialized around shared public/internal types and the current monolithic shared Session AXI file. Read-only test-case inventories may parallelize. Decompose implementation only after behavior is frozen; avoid simultaneous overlapping edits.

## Inputs / files to read

- `packages/shared/src/session-axi/index.ts`
- `packages/session-axi/index.ts`
- Shared/session package tests
- Shared Pi session index query/adapters
- Pi SessionManager/session-format APIs

## Outputs / files to change

- Shared Session AXI types and decomposed modules as justified, such as `types.ts`, `current.ts`, `query.ts`, `read.ts`, `report.ts`, `format.ts`, and `control.ts`
- `packages/session-axi/index.ts` schemas and adapter wiring
- Shared and extension tests/fixtures
- README only for immediately changed public behavior

## Decision context

Current `scope:"current"` search/report still scans project roots, in-memory sessions cannot resolve `current`, `SessionReportParams.query` is ignored, usage/error report kinds are not meaningfully distinct, search output may include unrelated session metadata, and bare ref resolution chooses a first match from a bounded scan. Long calls ignore cancellation/progress.

## Recommendation

Correct semantics at the existing interface before adding the persistent index. Add additive compatibility where possible: `queries`, structured `filters`, `freshness`, and `maxDurationMs`; retain singular `query`. Use current `ctx.sessionManager` entries for in-memory/current scope. Return explicit `returnedHits`, `hasMore`, `matchingSessions`, work counters, and freshness rather than misleading totals.

## Execution steps

1. Add a current-session snapshot adapter capable of reading active file-backed and in-memory SessionManager branches without persisting them.
2. Make `scope:"current"` query/read/report inspect exactly that snapshot.
3. Define exact/unique-prefix resolution and structured ambiguity errors; use existing metadata aliases instead of a bounded first-match scan where possible.
4. Apply `SessionReportParams.query` or remove it with compatibility handling; implement distinct report-kind result shapes.
5. Return metadata only for sessions producing hits; distinguish returned count, known total, truncation, and unknown total.
6. Add `queries` with `any|all` matching and structured filters for time, cwd, role, tool, error, model/provider, entry ID, and tool-call ID.
7. Thread AbortSignal through roots, scans, streams, parsers, query loops, and reports; check it at bounded intervals.
8. Emit progress updates through an internal callback and extension `onUpdate` with files/candidates/hits/elapsed data.
9. Add query-plan estimates/warnings and `maxDurationMs`; return safe partial results with an explicit stop reason.
10. Keep legacy singular-query/project-scope calls compatible.
11. Add deterministic tests for every corrected semantic and cancellation point.
12. Independently review redaction, current-session visibility, ambiguity, and output truthfulness.

## Acceptance criteria

- Current scope reads exactly one active session and works without a session file.
- Project/global scope behavior remains bounded and explicit.
- Ambiguous refs fail rather than select silently.
- Singular and multi-query semantics are deterministic.
- Structured role/tool/error/time/model/stable-ID filters work.
- Search returns matching session metadata and truthful counts/truncation.
- `usage_stats`, `error_stats`, and other report kinds no longer share misleading semantics.
- Long work honors AbortSignal and streams bounded progress.
- Duration/file/byte budgets produce explicit partial results.
- Existing redaction and path-safety tests remain green.
- Shared/session package tests and typechecks pass.

## Stop conditions

- Current in-memory session access would expose unsupported mutable internals or hidden reasoning.
- Additive compatibility is impossible without a user-approved breaking change.
- Partial-result semantics cannot remain safe/redacted.
- Cancellation cannot reach an underlying stream/scan seam.
- Shared/session paths cannot be isolated from unrelated changes.

## Validation evidence

- [ ] Current file-backed and in-memory tests:
- [ ] Resolve ambiguity tests:
- [ ] Report-kind/query semantics tests:
- [ ] Multi-query/filter tests:
- [ ] Matching-session/count/truncation tests:
- [ ] Abort/progress/budget tests:
- [ ] Redaction/path-safety regression tests:
- [ ] Package typecheck/test results:
- [ ] Independent semantic review:
- [ ] Jujutsu ownership/diff summary:

## Phase 2 — Lifecycle and indexed search

# Step 3 — Add lifecycle-managed process cache and incremental reconciliation

## Objective ID

`step-3-lifecycle-cache-reconciliation`

## Description

Introduce a process-wide, reference-counted SessionCatalog service that reuses metadata and parsed/redacted entry projections across fresh extension instances, coalesces concurrent reads, incrementally tails active sessions, and reconciles external changes in bounded background batches.

## Dependencies

- Steps 1–2 accepted contracts and control semantics.
- Existing shared metadata index/store and storage helpers.
- Pi extension lifecycle behavior for startup, reload, replacement, settled agents, and shutdown.

## Parallelization and edit-safety

Serialized across catalog state, index store, lifecycle acquisition, and invalidation. Independent read-only research on watcher behavior and SessionManager event ordering may parallelize.

## Inputs / files to read

- Shared Pi session index store/scan/parse modules
- Corrected shared Session AXI modules
- `packages/session-axi/index.ts`
- Pi extension lifecycle docs
- Shared storage queue/atomic-write utilities

## Outputs / files to change

- Shared catalog/cache/reconciliation modules
- Metadata index types/store only where version/freshness/cross-process fields are required
- Extension lifecycle adapter and safe configuration
- Shared and extension lifecycle/cache tests
- Focused decision-record addendum if event ordering differs from assumptions

## Decision context

Workflow subagents create fresh in-memory Pi sessions and extension instances, so instance-local caches do not amortize sequential workflows. Multiple concurrent queries can also race on a miss and parse the same files repeatedly. Lifecycle hooks observe this process but not other Pi processes, and shutdown is not guaranteed after crashes.

## Recommendation

Use a process-wide catalog registry keyed by canonical index/session roots, with reference counting and promise single-flight per file/version. On `session_start`, acquire/open existing state and schedule bounded project warming; on settled/message events, tail the active file or refresh the in-memory snapshot; on shutdown, abort owned background tasks, flush durable state, release, and avoid keeping Pi alive. Treat watchers only as hints and reconcile stat/identity deltas for correctness.

## Execution steps

1. Add a process-wide catalog registry with acquire/release, key normalization, reference counts, and idempotent startup.
2. Add per-file cache keys containing real path, file identity where available, size, mtime, parser version, and redaction version.
3. Add promise single-flight so concurrent consumers share one parse/reconcile operation.
4. Track complete-line offsets and partial trailing buffers for append-only active files.
5. Detect append, truncate, replacement, deletion, symlink/realpath changes, and schema-version mismatch; rebuild only affected files.
6. Wire `session_start` to acquire/open and schedule bounded project warming without a full synchronous rebuild.
7. Wire settled/session events to incremental active-session refresh using safe event ordering or file-tail reconciliation.
8. Wire `session_shutdown` to abort/flush/release; make cleanup idempotent across reload/new/resume/fork.
9. Add bounded periodic/stat reconciliation for sessions written by other processes; use watcher notifications only to prioritize candidates.
10. Harden metadata-index cross-process writes or isolate per-process projections according to the accepted Phase 0 adapter.
11. Expose lifecycle/catalog status and internal work counters.
12. Add deterministic concurrent, lifecycle, append/truncate/delete, crash-reopen, and no-keepalive tests.

## Acceptance criteria

- Sequential workflow subagent extension instances share one process catalog.
- N concurrent queries parse each unchanged file at most once.
- Appended complete entries are indexed without reparsing prior entries.
- Truncate/replace/delete/version changes invalidate only affected records.
- Session startup does not synchronously scan the global corpus.
- Background work is abortable and does not keep Pi alive after shutdown.
- Reload/new/resume/fork lifecycle is idempotent.
- External-process changes become visible through bounded reconciliation.
- Metadata/index writes are crash-recoverable and cross-process safe under the selected design.
- Canonical JSONL files are never modified.
- Focused shared/session tests and independent lifecycle review pass.

## Stop conditions

- Catalog state remains extension-instance-local.
- Single-flight or incremental parsing cannot be tested deterministically.
- Lifecycle hooks start duplicate background loops or leak resources.
- Cross-process writes can corrupt index state without a safe mitigation.
- Accurate append handling requires rewriting canonical logs.
- Background work cannot be cancelled or bounded.

## Validation evidence

- [ ] Process-wide/ref-count tests:
- [ ] Single-flight parse-once counters:
- [ ] Append/truncate/replace/delete tests:
- [ ] Lifecycle reload/replacement/shutdown tests:
- [ ] Startup synchronous-budget evidence:
- [ ] External-process reconciliation test:
- [ ] Crash/corruption recovery evidence:
- [ ] Canonical-log immutability check:
- [ ] Package validation and Jujutsu summary:

# Step 4 — Add persistent redacted content search and a multi-query planner

## Objective ID

`step-4-persistent-content-search`

## Description

Implement the accepted persistent content-search adapter, background redacted indexing, multi-query execution, structured candidate filtering, relevance/grouping, cost/freshness diagnostics, and safe ripgrep/pure-TypeScript fallback while preserving the corrected public semantics.

## Dependencies

- Step 1 storage/search adapter decision.
- Step 2 query/filter/result contract.
- Step 3 catalog lifecycle, invalidation, and cross-process coordination.
- Stable redaction/parser versions.

## Parallelization and edit-safety

After index schema and adapter interface are frozen, production adapter and in-memory/fallback test adapter may be implemented in disjoint files. Query planner integration and schema migrations are serialized.

## Inputs / files to read

- Accepted decision record
- Catalog/cache/reconciliation modules
- Shared parser/redaction and metadata index
- Session AXI query/report modules and tests
- Candidate adapter/runtime evidence

## Outputs / files to change

- Persistent content-search adapter and migrations/versioning
- In-memory deterministic adapter
- Ripgrep candidate/fallback adapter if accepted
- Query planner, ranking/grouping, freshness/diagnostics modules
- Extension schemas only for additive query/freshness options
- Shared/session tests and benchmark harness

## Decision context

Caching parsed files avoids repeat JSON parsing within a process but still evaluates every entry for every query and loses benefits across Pi processes/restarts. Historical workflows often launch several semantically related global searches concurrently, each traversing the same corpus. Persistent redacted full-text search and multi-query execution address that critical path, while parser-authoritative filtering preserves safety and schema semantics.

## Recommendation

Index only a versioned redacted searchable projection plus structured fields needed for filters and stable references. Evaluate multiple terms in one query plan. Use metadata aliases/date/cwd to narrow candidates before full-text search. Use ripgrep as cold-start/repair candidate generation or fallback when the selected persistent backend is unavailable; never return raw output. Expose eventual versus strict freshness and query work/cost metrics.

## Execution steps

1. Implement versioned persistent schema for sessions, entries, stable IDs/offsets, role/tool/model/error fields, redacted text, and index provenance.
2. Enforce restrictive permissions and configured metadata-only/off/content modes.
3. Build background project-first and global-idle indexing using Step 3 reconciliation.
4. Implement multi-query `any|all` execution in one planner/corpus pass.
5. Push cwd/time/role/tool/error/model filters into candidate selection where supported, then validate parser-authoritative semantics.
6. Implement relevance ranking and grouping by matching session with bounded snippets.
7. Implement exact `matchingSessions`, `returnedHits`, `hasMore`, known/unknown total, freshness, and work metrics.
8. Implement strict freshness reconciliation for relevant changed files and eventual-mode lag reporting.
9. Implement safe ripgrep JSON candidate adapter and pure TypeScript fallback with equivalence tests.
10. Add corruption/version mismatch detection, rebuild of disposable projections, and no-loss preservation of metadata annotations/links.
11. Add deterministic warm/cold, repeated-query, multi-query, concurrent, fallback, privacy, and migration tests.
12. Run an opt-in local aggregate benchmark comparing current baseline, cold index, and warm index without emitting query text/session content.

## Acceptance criteria

- Persistent content index stores only the accepted redacted projection.
- Warm unchanged searches parse zero canonical session files unless strict reconciliation finds changes.
- Multi-query execution traverses/indexes each candidate once.
- Structured filters and final hits match the pure parser’s semantics.
- Search results are ranked/grouped and reference only matching sessions.
- Freshness/lag/candidate/parsed/cache-hit metrics are visible.
- Ripgrep and pure TypeScript fallbacks preserve bounded redacted output.
- Corrupt/stale/version-mismatched content indexes rebuild safely.
- Metadata annotations/links survive content rebuilds.
- Deterministic work-counter tests pass and opt-in warm benchmarks show a material relative improvement (target: at least 10× over repeated uncached broad search on the same corpus, or an explicitly reviewed explanation).
- Package tests/typechecks and privacy review pass.

## Stop conditions

- Persistent storage requires raw unredacted content.
- Adapter cannot coordinate readers/writers safely across Pi processes.
- Query semantics differ materially between indexed and fallback paths.
- Startup becomes blocked on global indexing.
- Index rebuild threatens canonical logs or metadata annotations.
- Selected dependency/runtime is unavailable in packaged Pi.

## Validation evidence

- [ ] Persistent schema/version/permissions:
- [ ] Redaction-before-write proof:
- [ ] Warm zero-reparse counters:
- [ ] Multi-query one-pass counters:
- [ ] Filter/parser equivalence tests:
- [ ] Freshness strict/eventual tests:
- [ ] Ripgrep/TypeScript fallback tests:
- [ ] Corruption/migration/rebuild tests:
- [ ] Relative benchmark result:
- [ ] Package validation/privacy review/Jujutsu summary:

## Phase 3 — Context and diagnostics

# Step 5 — Add structured context packets, stable references, and lineage

## Objective ID

`step-5-context-lineage-integration`

## Description

Reduce historical-search recovery by exposing deterministic structured context packets, stable entry/tool-call references, parent/fork/handoff lineage, and generic links to related workflow artifacts or external evidence without importing workflows or model summarization into Session AXI.

## Dependencies

- Step 2 corrected current/read/query semantics.
- Step 4 stable indexed entries and references.
- Existing `PiSessionLink` and `parentSession` metadata.

## Parallelization and edit-safety

Read-only design of context fields, lineage, and generic links may parallelize. Shared context/ref types are frozen before implementation. Context extraction and lineage writes are serialized where they touch the same parser/query modules.

## Inputs / files to read

- Parsed session entry and report types
- Shared Pi session index links/aliases
- Pi session format and tree/fork semantics
- `packages/handoff` docs/interfaces for terminology only
- Workflow tool result/artifact reference shape as generic external-link evidence only

## Outputs / files to change

- Shared stable-reference, lineage, and context-packet modules/types
- Session read/report/query integration and formatters
- Extension schemas for entry/tool-call references and context/lineage report kinds
- Synthetic lineage/context fixtures and tests
- README examples

## Decision context

Recovery agents currently search global history for phase labels, workflow IDs, repair text, and filenames even when the relevant run/session could be addressed directly. `handoff_context` presently exposes a small first-user/latest-assistant projection. Line numbers are useful but brittle, and workflow subagent sessions may be in-memory. Better deterministic handoffs should eliminate broad search while preserving evidence provenance.

## Recommendation

Define `SessionEntryRef` using session ID/file plus entry ID, tool-call ID, timestamp/offset fallback, and a content digest. Define a bounded `SessionContextPacket` containing objective, extractive decisions, constraints, changed-file/tool evidence, validation evidence, open questions, stop conditions, and generic related refs. Build lineage from `parentSession`, index links, and session IDs. Treat artifact links as opaque typed refs owned by their source package.

## Execution steps

1. Add stable entry/tool-call reference types and exact read/excerpt selectors.
2. Persist/index entry IDs, tool-call IDs, timestamps, offsets, and digests needed for stable resolution.
3. Implement deterministic parent/child/fork/handoff lineage using metadata aliases and `PiSessionLink`.
4. Detect generic workflow run/artifact references already present in tool results and expose them as opaque links without reading artifact contents.
5. Define a versioned bounded `SessionContextPacket` with provenance, freshness, and `mustRefresh` fields.
6. Extract packet evidence deterministically from user/assistant text previews, tool calls/results, validation commands, changed-file mentions, and explicit custom/link entries.
7. Exclude hidden reasoning/media and preserve redaction.
8. Support current in-memory packet generation through the Step 2 adapter.
9. Add `session_read` selectors and `session_report` kinds/options for context and lineage.
10. Add tests for stable refs after append, ambiguity, broken links, forks, in-memory sessions, workflow opaque refs, and packet bounds.
11. Independently review package boundaries and ensure no workflows/handoff implementation dependency enters shared.

## Acceptance criteria

- Known session/entry/tool-call refs avoid corpus-wide text search.
- Stable references resolve deterministically or fail explicitly.
- Lineage correctly represents parent/fork/link relationships and missing targets.
- Context packets are versioned, bounded, extractive, redacted, and provenance-rich.
- Current in-memory sessions can produce packets.
- Workflow artifact refs remain opaque generic links; Session AXI does not parse workflow storage.
- Appending to a session does not invalidate earlier stable entry refs.
- Context/lineage tests and package typechecks pass.

## Stop conditions

- Stable resolution requires mutating canonical entries.
- Context extraction requires hidden reasoning or model-generated summarization.
- Workflow/handoff package dependencies would enter shared.
- Generic link parsing exposes raw sensitive tool payloads.
- Entry identity cannot survive ordinary append semantics.

## Validation evidence

- [ ] Stable ref/read tests:
- [ ] Append and ambiguity tests:
- [ ] Parent/fork/handoff lineage tests:
- [ ] Opaque workflow-link tests:
- [ ] Current in-memory packet test:
- [ ] Context bounds/redaction/provenance review:
- [ ] Package boundary/typecheck tests:
- [ ] Important diff and Jujutsu summary:

# Step 6 — Implement truthful usage, error, index, and search diagnostics

## Objective ID

`step-6-reports-diagnostics`

## Description

Turn Session AXI reports into reliable operational diagnostics: real usage/model/turn statistics where present, grouped error causes, index readiness/lag/work counters, lineage/context summaries, ranked/grouped search output, and actionable recommendations without pretending unavailable metrics are known.

## Dependencies

- Step 2 truthful report contract.
- Step 4 persistent index/query diagnostics.
- Step 5 context/lineage/stable refs.
- Synthetic fixtures containing usage, retries, compaction, tool failures, and parent links.

## Parallelization and edit-safety

After report result types are frozen, usage, error, and index-status implementations/tests may proceed in disjoint modules. Shared formatter/schema integration is serialized.

## Inputs / files to read

- Shared report/parser/formatter modules
- Pi session message usage and lifecycle entry formats
- Catalog/index diagnostics
- Context/lineage types
- Existing report tests and workflow performance evidence format

## Outputs / files to change

- Report result types and dedicated implementation modules
- Parsed usage/error/lifecycle fields
- Extension report schema/kinds and formatting
- Ranking/grouping and next-step recommendations
- Synthetic report fixtures/tests
- README operational examples

## Decision context

Current `usage_stats` mostly counts messages/tools, `error_stats` lacks meaningful cause grouping, `query` is ignored by reports, and no index status exists. Historical performance analysis required bespoke scripts over workflow artifacts. Session reports should provide bounded, truthful evidence for session-level model/tool behavior while keeping workflow-specific analytics elsewhere.

## Recommendation

Implement distinct typed report results behind one tool. Parse only fields present in canonical entries: provider/model, token/cost usage, turns/messages, tool calls/results/errors, retries/compactions, timestamps, and lineage. Group errors by provider/auth/context/tool-validation/tool-execution/timeout/cancel/retry categories. Add `index_status` with readiness, lag, pending/stale files, schema versions, storage size, cache/single-flight counters, and last reconciliation.

## Execution steps

1. Extend parsed entry/session totals with available provider/model, usage/cost, timestamp, retry, compaction, and error-category fields.
2. Implement `overview` as compact corpus/session metadata rather than a renamed usage report.
3. Implement `usage_stats` with available tokens/cost/models/turns and explicit unavailable fields.
4. Implement `error_stats` with grouped categories, top tools/messages, repeated-error signatures, and bounded redacted samples.
5. Implement `index_status` with readiness, lag, pending/stale/corrupt records, parser/redaction/schema versions, storage bytes, work counters, and reconciliation status.
6. Implement `lineage` and enhanced `handoff_context` report projections using Step 5.
7. Apply report `query`, time, cwd, tool, model, and session filters consistently.
8. Improve search/report ranking, grouping, matching-session summaries, and next-step suggestions such as direct `session_read` refs.
9. Add deterministic fixtures for each report and unknown/unavailable metric behavior.
10. Validate formatter truncation/redaction and structured `details` parity.
11. Independently review that report names and totals match implementation.

## Acceptance criteria

- Every report kind has distinct documented semantics and typed evidence.
- `query` and structured filters affect reports as declared.
- Usage reports include actual available model/token/cost/turn data and mark missing values unavailable.
- Error reports group actionable causes without exposing secrets.
- Index status exposes freshness/performance/privacy-relevant diagnostics.
- Lineage/context reports use stable references.
- Search/report output groups matching sessions and recommends direct reads instead of repeated search.
- Text output remains bounded/redacted and structured details remain accurate.
- Report tests, typechecks, and semantic review pass.

## Stop conditions

- Required metrics are not present and the interface would need fabricated estimates.
- Error grouping requires persisting raw sensitive payloads.
- Index diagnostics expose private paths/content without scrubbing.
- Report schemas become an unbounded union that cannot be documented/tested coherently.
- Cross-package workflow analytics are pulled into Session AXI.

## Validation evidence

- [ ] Overview semantics tests:
- [ ] Usage/model/token/cost tests:
- [ ] Error grouping/redaction tests:
- [ ] Index status/freshness/work-counter tests:
- [ ] Filter/query application tests:
- [ ] Lineage/context report tests:
- [ ] Formatter/details parity tests:
- [ ] Independent semantic/privacy review:
- [ ] Package validation and Jujutsu summary:

## Phase 4 — Documentation and acceptance

# Step 7 — Complete privacy controls, documentation, and deterministic acceptance

## Objective ID

`step-7-docs-privacy-acceptance`

## Description

Align public documentation, extension guidance, shared exports/types, privacy/retention configuration, lifecycle/index diagnostics, tests, and rollout behavior; then run package-local and repository-wide deterministic acceptance plus an opt-in aggregate benchmark.

## Dependencies

- Steps 1–6 complete and committed.
- No unresolved storage migration, redaction, cancellation, or report-semantic issue.
- All background tasks shut down cleanly in tests.

## Parallelization and edit-safety

Documentation review, privacy audit, test-gap analysis, and benchmark analysis may parallelize after production edits stop. Final fixes, migrations, and validation are serialized. Real-corpus benchmarks must not run concurrently with index migration/rebuild tests.

## Inputs / files to read

- Every changed file from Steps 1–6
- `packages/session-axi/README.md`, `AGENTS.md`, package manifest
- Shared exports/README/testing docs
- Root `TESTING.md` and package scripts
- Decision record and old shared session-index plans

## Outputs / files to change

- Session AXI README and prompt guidance
- Shared docs/exports/types comments
- Privacy/index configuration docs and safe defaults
- Missing deterministic shared/extension tests
- Narrowly justified package/root script or testing-doc updates
- Decision record/plan status and evidence if repository convention permits

## Decision context

Persistent redacted indexing changes lifecycle, disk usage, privacy, and operational expectations even though tools remain read-only over canonical sessions. Users need clear controls for off/metadata/content modes, retention/exclusions, strict/eventual freshness, index deletion/rebuild, and performance interpretation. Root tests do include shared/session packages, but targeted gates remain mandatory during iteration.

## Recommendation

Document a conservative rollout with disposable index storage, restrictive permissions, background project-first warming, visible readiness/lag, global-scan guards, and a user-only rebuild/status command if needed. Add deterministic synthetic acceptance and make the real-corpus benchmark opt-in and aggregate-only. Do not auto-enable features whose privacy/backend decision was not accepted in Phase 0.

## Execution steps

1. Document query/read/report contracts, multi-query/filters, current/in-memory behavior, stable refs, and context packets.
2. Document lifecycle indexing, eventual/strict freshness, startup/background behavior, cancellation, and partial results.
3. Document privacy modes, indexed fields, exclusions, retention, permissions, schema versions, deletion/rebuild, and canonical-log immutability.
4. Document index status and troubleshooting for stale/corrupt/version-mismatched state.
5. Align tool prompt guidelines so agents prefer direct refs/current/context packets, batch queries, project scope, and bounded global searches.
6. Add any missing deterministic tests for concurrent fresh sessions, cross-process simulation, shutdown, migration, redaction, report truthfulness, and fallbacks.
7. Run targeted shared/session tests and typechecks.
8. Run `bun run typecheck`, `bun run test`, and generated-artifact hygiene; attribute unrelated adaptive-workflow failures precisely.
9. Run the opt-in aggregate local benchmark only with authorization; record counts/timings, never query text or session content.
10. Have independent semantic, privacy, and performance reviewers inspect the final interface and evidence.
11. Produce closure report with migration/rollback guidance and known limitations.

## Acceptance criteria

- Runtime, shared types, extension schemas, README, and prompt guidance agree.
- Privacy modes/defaults and indexed projection are explicit.
- Index can be disabled, deleted, and rebuilt without canonical-session loss.
- Background work is observable, cancellable, and cleanly shut down.
- Agents are guided away from repeated broad searches when direct refs/context exist.
- Deterministic tests cover correctness, parse-once/single-flight, lifecycle, persistence, fallback, privacy, and reports.
- Shared/session package tests/typechecks pass.
- Root checks pass or unrelated failures are precisely documented.
- Hygiene finds no committed session/index/benchmark artifacts.
- Independent reviews report no unresolved critical/high issue.
- Opt-in benchmark passes the relative target or documents an accepted limitation.

## Stop conditions

- Privacy controls or index deletion/rebuild are incomplete.
- Background tasks leak or keep Pi alive.
- Indexed/fallback semantics diverge.
- Docs promise unavailable metrics or freshness.
- Package tests fail after the repair ceiling.
- A caused root failure cannot be repaired within scope.
- Unrelated working-copy changes cannot be isolated.

## Validation evidence

- [ ] Shared targeted tests:
- [ ] Shared source/test typechecks:
- [ ] Session AXI typecheck/tests:
- [ ] Root `bun run typecheck`:
- [ ] Root `bun run test`:
- [ ] `bash scripts/check-generated-artifacts.sh`:
- [ ] Index disable/delete/rebuild test:
- [ ] Independent semantic/privacy/performance reviews:
- [ ] Opt-in benchmark result or skip reason:
- [ ] Final Jujutsu ownership/status:
- [ ] Known limitations/rollback guidance:

## Suggested implementation order summary

1. Freeze a deep SessionCatalog contract, deterministic repeated-parse baseline, and accepted persistent adapter/privacy decision.
2. Correct current/in-memory scope, ref ambiguity, report semantics, result counts, cancellation, progress, and query budgets before optimizing.
3. Add process-wide single-flight caching, incremental active-session tails, and bounded lifecycle reconciliation.
4. Add persistent redacted content search, multi-query planning, structured filters, ranking/grouping, freshness, and safe fallbacks.
5. Add stable refs, lineage, opaque external links, and bounded context packets to eliminate recovery searches.
6. Implement truthful usage/error/index/context diagnostics.
7. Complete privacy controls, docs, deterministic acceptance, and optional aggregate benchmarking.

Do not start persistent indexing before correctness/privacy/storage contracts are accepted, and do not optimize by weakening parser-authoritative redaction or canonical-log immutability.

## Agent prompt for phased execution

Implement `docs/plans/session-axi-indexing-and-query-improvements-plan.md` one phase at a time using `/workflow-implement-plan`. For every phase, extract only current objectives, inspect Jujutsu ownership, keep shared contracts and storage writes sequential, and parallelize only read-only spikes or explicitly disjoint report/test work. Use synthetic session corpora, separate mechanical validation from semantic/privacy review, and run one bounded repair loop. Workflow subagents must not commit. Stop on storage/runtime incompatibility, canonical-log mutation, unredacted persistence, lifecycle leaks, cancellation gaps, ambiguous semantics, unrelated ownership, or repeated failure. The primary orchestrator commits only explicit validated phase filesets before continuing.

## Agent prompt for dynamic workflow execution

Convert this plan with `/workflow-from-plan` into one workflow per phase. Start with a structured current-phase manifest. Use `parallel(...)` for read-only adapter/lifecycle/privacy research and post-edit reviews; use sequential implementation for catalog contracts, schema/versioning, lifecycle, persistent storage, and extension schemas. Every agent receives only the current phase packet and relevant files; use `reuse:"off"` while the working tree changes. Validators must inspect deterministic work counters, actual AbortSignal/progress behavior, canonical-log immutability, redaction-before-persistence, cross-process recovery, and Jujutsu ownership. Permit one ordinary and one justified semantic/storage repair, then stop. Never commit inside a workflow.

## Non-goals

- Mutating, moving, deleting, or replacing canonical Pi session JSONL files.
- A remote search daemon or cloud session index.
- Indexing hidden reasoning, media, raw credentials, or unrestricted tool payloads.
- Model-generated summaries in the deterministic catalog/index path.
- Session mutation tools or agent-controlled index rebuilds.
- Replacing Pi SessionManager or changing session format.
- Parsing workflow artifact contents inside Session AXI.
- Broad PAM/workflow orchestration integration.
- Hard universal latency guarantees for arbitrary corpora/hardware.
- Committing generated indexes, real-session fixtures, or raw benchmark logs.
- Resolving unrelated adaptive-workflow changes already present in the working copy.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Existing metadata index is duplicated | Divergent session truth/annotations | Compose `pi/session-index`; one metadata authority |
| Persistent adapter incompatible with Pi Node runtime | Extension startup/runtime failure | Phase 0 package/runtime spike and fallback adapter |
| Multiple Pi processes corrupt shared state | Lost/stale index | Cross-process-safe backend/locking, crash tests, disposable rebuild |
| One cache per workflow subagent | No amortization | Process-wide keyed registry and persistent index |
| Parallel misses duplicate parsing | I/O amplification | Promise single-flight and parse-count tests |
| Watcher events are lost | Stale results | Watchers only hints; stat/identity reconciliation authoritative |
| Startup performs global rebuild | Slow Pi startup | Open existing state quickly; project-first background batches |
| Background work leaks/keeps process alive | Shutdown/resource regression | Abortable scheduler, reference counting, shutdown tests |
| Current scope still scans project | Wrong/slow results | Dedicated current snapshot adapter and exact-one-session tests |
| In-memory sessions lack current context | Workflow recovery search persists | SessionManager branch adapter without JSONL requirement |
| Ambiguous prefix resolves incorrectly | Wrong session read | Exact/unique resolution with explicit ambiguity errors |
| Report options/kinds remain misleading | Agents make bad decisions | Typed distinct results and semantic fixture review |
| Global query scans thousands of files | Multi-minute latency | Query planner, defaults, cost warnings, index-first strategy |
| Multi-query still scans once per term | Repeated cost | One-plan/one-traversal work-counter test |
| Index stores sensitive raw content | Privacy breach | Redact before write, restrictive permissions, content modes, audit |
| Same-name parser/redaction changes stale index | Incorrect/unsafe hits | Version fingerprints and rebuild on mismatch |
| Indexed/fallback semantics diverge | Nondeterministic results | Parser-authoritative predicates and equivalence tests |
| Cancellation is ignored inside file parsing | Unresponsive tool | AbortSignal threaded/checkpointed; timeout/partial tests |
| Search totals/sessions are misleading | Incorrect synthesis | Returned/known totals and matching-session semantics |
| Context packet becomes speculative summary | False decisions | Extractive fields/provenance only; model summary deferred |
| Workflow artifact integration couples packages | Architectural erosion | Opaque generic links; source package owns content |
| Wall-clock benchmark is flaky | Unreliable gate | Deterministic work counters plus opt-in relative benchmark |
| Unrelated working-copy changes enter commits | User work loss | Path ownership review and explicit filesets per phase |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| SessionCatalog contract and adapter decision accepted | Decision record and spike evidence | pending |
| Repeated-parse baseline is red-capable | Synthetic work-counter harness | pending |
| Canonical JSONL remains authoritative/unchanged | Immutability tests and semantic review | pending |
| Current scope reads exactly current session | File-backed and in-memory tests | pending |
| Ambiguous refs fail explicitly | Resolution fixtures | pending |
| Query/report parameters are implemented truthfully | Semantic contract tests | pending |
| Long work is cancellable and observable | Abort/progress/partial-result tests | pending |
| Query cost is bounded/visible | Planner and budget fixtures | pending |
| Process-wide catalog spans extension instances | Lifecycle/ref-count test | pending |
| Concurrent queries parse unchanged files once | Single-flight counter test | pending |
| Appends index incrementally | Offset/tail fixture | pending |
| Truncate/replace/delete invalidates safely | Reconciliation fixtures | pending |
| Startup avoids synchronous global scan | Lifecycle work/budget evidence | pending |
| Cross-process changes reconcile safely | Multi-instance/process simulation | pending |
| Persistent content is redacted before write | Storage inspection/privacy test | pending |
| Multi-query uses one traversal | Work-counter fixture | pending |
| Indexed and fallback search agree | Equivalence suite | pending |
| Warm query materially improves repeated search | Relative benchmark or accepted limitation | pending |
| Freshness and lag are visible | Strict/eventual tests | pending |
| Matching-session/count semantics are accurate | Search result fixtures | pending |
| Stable refs avoid broad search | Entry/tool-call resolution tests | pending |
| Context packets are bounded/extractive/redacted | Context fixtures and review | pending |
| Lineage resolves parent/fork/link relations | Lineage fixtures | pending |
| Usage reports expose available actual metrics | Usage-bearing session fixtures | pending |
| Error reports group actionable causes | Error-category fixtures | pending |
| Index status exposes readiness/work/privacy versions | Diagnostics tests | pending |
| Privacy modes and rebuild/delete are documented | README/config tests | pending |
| Shared/session package gates pass | Targeted tests and typechecks | pending |
| Repository-wide checks pass or are attributed | Root typecheck/test evidence | pending |
| Generated artifact hygiene passes | Hygiene script and Jujutsu status | pending |
| Unrelated adaptive-workflow changes remain untouched | Path-scoped diff/ownership reports | pending |
