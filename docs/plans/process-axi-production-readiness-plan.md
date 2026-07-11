---
plan: Process AXI production-ready managed job lifecycle, durable registry, and observability
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic process registry/job tests, subprocess lifecycle integration tests, platform adapter tests, package typechecks/tests, root local gate, and artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan evolves Process AXI into a reliable local managed-job supervisor while retaining its core safety boundary: it manages only jobs it created, accepts argv arrays or known package scripts rather than shell strings, and limits HTTP checks to loopback. It assumes state/logs remain Pi-owned outside repositories and shared code remains headless.

> **Claim to prove:** Process AXI can identify, start, observe, stop, restart, and clean up its own jobs across concurrent Pi sessions and crashes without PID-reuse mistakes, registry corruption, orphaned process trees, restart races, unbounded logs, leaked secrets, or misleading health states.

## Before starting

Read completely:

1. `AGENTS.md`, `TESTING.md`, `packages/shared/AGENTS.md`
2. `packages/process-axi/AGENTS.md`, `README.md`, `index.ts`
3. `packages/shared/src/process-axi/index.ts`
4. `packages/shared/test/process-axi.test.ts`
5. `packages/process-axi/test/process-axi.test.ts`
6. Shared atomic storage/locking helpers under `packages/shared/src/storage/`
7. `packages/python-axi` subprocess cancellation patterns
8. Pi SDK lifecycle/tool cancellation docs
9. Node subprocess/process-group behavior for supported macOS/Linux/Windows platforms

Inspect `jj_dashboard({view:"current"})`, ownership, and path-scoped diffs before work.

## Scope and ownership boundaries

- Shared owns registry schema/store, job identity, process adapters, lifecycle state machine, log management, checks/waits, and normalized results.
- Extension owns Pi schemas, AbortSignal/progress wiring, shell interception, config, and docs.
- Only Process AXI-created jobs may be signalled or cleaned.
- External/public HTTP remains Web AXI; arbitrary system process management remains out of scope.
- Resource observation is best-effort and adapter-based; hard sandbox/resource enforcement is deferred.

## Confirmed implementation decisions

1. Registry writes are atomic, schema-versioned, corruption-recoverable, and cross-process coordinated.
2. Job identity includes PID plus process-start identity and expected executable/command fingerprint where available.
3. Stop is a state machine: requested signal, grace wait, optional configured escalation, verified exit.
4. Restart waits for confirmed exit and optional port release before starting replacement.
5. Process groups/trees are managed where supported; limitations are explicit per platform.
6. Logs rotate by bounded size/count and retention; reads remain bounded.
7. Start may optionally wait for configured readiness and cleans up failed starts according to explicit policy.
8. Environment injection is explicit and redacted; inheritance policy is configurable and documented.
9. Every mutation remains dry-run/confirm guarded.

## Open decisions to resolve first

- Cross-process lock implementation and stale-lock recovery using existing shared storage primitives.
- Portable process-start identity adapters for macOS/Linux/Windows.
- Default grace/escalation and log rotation values.
- Default environment inheritance: recommend current inheritance for compatibility plus explicit redaction and an opt-in restricted mode.

## Agent execution rules

- Use phase-scoped workflows under `/workflow-implement-plan`.
- The primary session orchestrates workflows, reviews reports, asks approvals, commits validated phases with Jujutsu, and decides continuation.
- Research, edits, tests, review, failure analysis, repair, and synthesis occur within workflows.
- Implement dependencies sequentially; parallelize only read-only platform research or disjoint adapters after contracts freeze.
- Do not begin dependent work until prerequisite acceptance passes or is explicitly deferred.
- After each step, validate, update docs/decisions, and inspect `jj status`/diff.
- Each phase invokes an independent validation agent and one ordinary plus at most one lifecycle-safety repair.
- Only the primary orchestrator commits after validation; subagents never commit or collapse phases.
- Stop and report after repair exhaustion.

## Ground rule for every step and phase

1. Use temporary state roots and short-lived fixture processes; never signal arbitrary host processes.
2. Validate with `cd packages/shared && bun test test/process-axi.test.ts`, `bun run test:process-axi`, process/shared source and test typechecks.
3. Test concurrent writers with separate processes, not only promises in one process.
4. Test PID mismatch through injected process adapters; do not rely on forcing host PID reuse.
5. Thread AbortSignal through waits, start-readiness, stop, and subprocess operations.
6. Independent validators inspect state transitions, identity, lock recovery, tree termination, redaction, retention, and portability.
7. Final acceptance runs `bun run test:local-gate` and hygiene.
8. Phase reports contain changed files, commands/results, skipped platform checks, adapter evidence, decisions, diff, and `jj status`.

## Forbidden shortcuts

- No PID-only ownership checks.
- No unlocked read-modify-write registry updates.
- No restart immediately after sending a signal.
- No success before exit/readiness is verified.
- No killing arbitrary or adopted processes.
- No shell strings or unvalidated environment keys.
- No unbounded logs, stderr, regex work, waits, or registry growth.
- No swallowed cleanup failures without diagnostics.
- No platform behavior claimed from one OS fixture.
- No workflow subagent commits, skipped validation, or mega-phase run.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-process-contract-adapters` | pending | none | platform research only | decision, fake adapter, red tests/types | lifecycle/identity/store contract |
| 2 | `step-2-process-durable-registry` | pending | Step 1 | no | shared store/schema/tests | atomic cross-process registry |
| 3 | `step-3-process-lifecycle-state-machine` | pending | Steps 1–2 | adapters disjoint after contract | shared supervisor, extension schemas/tests | verified start/stop/restart/tree control |
| 4 | `step-4-process-logs-health-env` | pending | Step 3 | disjoint modules after types freeze | logs/checks/env/progress/tests | bounded observability/readiness |
| 5 | `step-5-process-acceptance` | pending | Steps 2–4 | review only | docs/integration/platform matrix | production closure |

## Phase execution groups

Each phase workflow implements its steps, invokes an independent validation agent, runs the bounded repair loop, and returns a phase report. The primary orchestrator reviews and commits with Jujutsu before the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and adapters | Step 1 | Freeze identity/state/platform contracts and red harness | decision and red tests accepted | `process-axi: define managed job lifecycle contract` |
| Phase 1 — Durable state | Step 2 | Implement atomic versioned cross-process registry | contention/crash/migration review passes | `process-axi: harden managed job registry` |
| Phase 2 — Supervisor and observability | Steps 3–4 | Implement verified lifecycle, logs, health, env, progress | lifecycle and observability suites pass | `process-axi: add reliable job supervision` |
| Phase 3 — Acceptance | Step 5 | Close docs/platform tests/root gates | final independent review/local gate pass | `process-axi: document and validate production lifecycle` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `process_axi_production_readiness`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase with implementation agent(s), independent validation agent, repair loop, phase report, and primary-orchestrator Jujutsu commit
- `phase-groups`: Phase 0 `step-1-process-contract-adapters`; Phase 1 `step-2-process-durable-registry`; Phase 2 `step-3-process-lifecycle-state-machine`, `step-4-process-logs-health-env`; Phase 3 `step-5-process-acceptance`.
- `parallel-safe-work`: read-only OS/process research; platform adapters and log/env modules after contracts freeze; final test-gap/docs analysis.
- `parallel-unsafe-work`: registry schema/store, lifecycle state transitions, identity checks, extension schemas.
- `global-validation`: process/shared package tests and typechecks; `bun run test:local-gate`; hygiene script.
- `global-stop-conditions`: identity cannot prevent PID reuse; store cannot coordinate processes; process trees cannot be bounded/documented; secrets leak; ownership overlaps unrelated work.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-process-contract-adapters` | 1 | Phase 0 | none | current process core/tests | decision, fake adapter, staged types/tests | red lifecycle/identity tests | research only | portable identity unclear |
| `step-2-process-durable-registry` | 2 | Phase 1 | Step 1 | storage helpers/current registry | store/schema/migration/tests | contention/crash/corruption tests | no | lock/recovery unsafe |
| `step-3-process-lifecycle-state-machine` | 3 | Phase 2 | Steps 1–2 | store/adapters/current jobs | supervisor/platform modules/schemas/tests | start-stop-restart-tree tests | adapters only | ownership/exit verification unsafe |
| `step-4-process-logs-health-env` | 4 | Phase 2 | Step 3 | logs/checks/waits | rotation/readiness/env/progress modules/tests | bounds/redaction/abort tests | disjoint files | secret or retention semantics unclear |
| `step-5-process-acceptance` | 5 | Phase 3 | Steps 2–4 | all changed files/docs | README/integration tests | platform matrix/local gate | review only | docs/runtime mismatch |

### Workflow conversion notes

- Initial manifest extraction returns current phase objectives, ownership, adapter assumptions, validation, and stop conditions.
- Run one `/workflow-implement-plan` workflow per phase; Step 3 precedes Step 4 contract integration.
- Use `parallel(...)` for read-only OS research and independent reviews; use sequential `for ... of` for store, state machine, schemas, and lifecycle wiring.
- Validators check Phase 0 red harness; Phase 1 contention/crash recovery; Phase 2 identity/tree/exit/readiness/log/env behavior; Phase 3 docs/platform/root closure.
- Repair localized defects only; stop on ownership, identity, lock, secret, or process-tree uncertainty.
- Final synthesis checks commands, skipped OS checks, state migrations, artifacts, docs, and Jujutsu ownership.
- Workflow subagents never commit; primary orchestrator commits only after successful phase validation.
- Workflows write approved files unless explicitly requested as review-only.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- approval policy: approve registry/identity/platform decisions before implementation
- fresh-session execution: fresh phase implementation and independent validation
- phase checkpoints: schema/state version, adapters, process handles, tests, risks, changed files
- phase commit policy: primary orchestrator only, explicit filesets, fresh change per phase
- max iterations: implementation plus one ordinary and one lifecycle repair

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-process-contract-adapters` | `packages/shared/src/process-axi/index.ts`, `packages/process-axi/index.ts` | process tests, Node subprocess docs | red adapter tests | identity contract unclear |
| `step-2-process-durable-registry` | `packages/shared/src/process-axi/index.ts:182-205` | shared storage helpers | multi-process contention/crash tests | corruption risk |
| `step-3-process-lifecycle-state-machine` | `packages/shared/src/process-axi/index.ts:337-408` | Python process termination | supervisor integration | wrong process may be killed |
| `step-4-process-logs-health-env` | process log/check/wait modules | Web AXI loopback guards | retention/redaction/abort tests | secret leakage |
| `step-5-process-acceptance` | `packages/process-axi/README.md`, all changed tests | TESTING/package scripts | local gate/hygiene | closure gaps |

## Phase 0 — Baseline, identity, and lifecycle decisions

# Step 1 — Freeze process identity, state-machine, and platform adapter contracts

## Objective ID

`step-1-process-contract-adapters`

## Description

Define job identity, registry state, lifecycle transitions, signals/grace/escalation, process-tree, readiness, environment, log, error, and platform contracts with injectable deterministic adapters.

## Dependencies

Current shared process core and supported Node platforms.

## Parallelization and edit-safety

Read-only OS research may parallelize; contract/harness writes are serialized.

## Inputs / files to read

Before starting list and existing fixtures.

## Outputs / files to change

Decision record, fake process/platform/clock adapters, red tests, staged types.

## Decision context

Current liveness uses PID existence, registry writes are unlocked, and restart starts immediately after signalling.

## Recommendation

Model jobs as durable records plus observed runtime identity, with explicit transitions and adapter capabilities.

## Execution steps

1. Define registry/job schema and migration rules.
2. Define start identity fields and platform confidence levels.
3. Define lifecycle states and legal transitions.
4. Define signal/grace/escalation/readiness policies.
5. Define log retention/environment redaction contracts.
6. Build fake adapter/clock/process table and red tests for PID reuse, races, corruption, and restart.
7. Record platform limitations and decisions.

## Acceptance criteria

- Contract prevents PID-only ownership.
- Every transition and degraded platform behavior is explicit.
- Red harness reproduces current registry/restart/identity gaps.
- No arbitrary-process control enters scope.

## Stop conditions

- No adequate process-start identity exists for a supported platform without an explicit degraded policy.
- Cross-process store strategy is unresolved.

## Validation evidence

- [ ] Decision record:
- [ ] Fake adapter/red tests:
- [ ] Platform matrix:
- [ ] Typechecks/diff/`jj status`:

## Phase 1 — Durable registry and recovery

# Step 2 — Implement atomic cross-process registry storage

## Objective ID

`step-2-process-durable-registry`

## Description

Replace unlocked JSON read-modify-write with versioned atomic coordinated storage, migrations, corruption recovery, and bounded retention.

## Dependencies

Step 1 schema/locking decision.

## Parallelization and edit-safety

Serialized in store/schema/migration modules.

## Inputs / files to read

Current registry functions and shared storage primitives.

## Outputs / files to change

Shared registry store/schema/migrations/tests; callers adapted without lifecycle behavior changes yet.

## Decision context

Concurrent Pi sessions can lose updates or corrupt `registry.json`.

## Recommendation

Use lock-guarded transactions and temp-file/fsync/rename where applicable, preserving recoverable backup metadata and treating registry as Pi-owned durable state.

## Execution steps

1. Decompose store from supervisor logic.
2. Implement schema validation/migrations.
3. Implement lock acquisition, timeout, stale-lock recovery, and atomic replacement.
4. Preserve/recover last known-good state on malformed/truncated files.
5. Add bounded history/tombstone cleanup if needed.
6. Add separate-process contention, crash injection, migration, permission, and corruption tests.

## Acceptance criteria

- Concurrent transactions do not lose unrelated jobs.
- Crash/corruption recovery is deterministic and diagnostic.
- Migrations are idempotent.
- Store permissions are restrictive.

## Stop conditions

- Lock recovery can permit simultaneous writers.
- Atomicity assumptions fail on supported state locations without mitigation.

## Validation evidence

- [ ] Contention tests:
- [ ] Crash/corruption tests:
- [ ] Migration/permissions tests:
- [ ] Shared/package validation:
- [ ] Independent review and `jj status`:

## Phase 2 — Managed lifecycle and observability

# Step 3 — Implement verified start, stop, restart, and process-tree control

## Objective ID

`step-3-process-lifecycle-state-machine`

## Description

Build the lifecycle state machine with runtime identity validation, verified exit, readiness-aware start, restart serialization, and bounded tree termination.

## Dependencies

Steps 1–2.

## Parallelization and edit-safety

Core state machine serialized; platform adapters may be disjoint after interfaces freeze.

## Inputs / files to read

Current start/stop/restart code, registry API, platform adapter decision.

## Outputs / files to change

Supervisor/state-machine/platform modules, extension params/progress wiring, tests.

## Decision context

Current stop marks stopped immediately, restart does not wait, and PID reuse can target a foreign process.

## Recommendation

Perform every mutation as a store-backed transition with identity revalidation before signalling and observed completion before success.

## Execution steps

1. Record spawning/starting/running/failure transitions transactionally.
2. Capture and verify process identity.
3. Implement graceful stop wait and optional escalation.
4. Handle groups/trees with platform capability reporting.
5. Serialize restart and wait for exit/port release.
6. Integrate optional start readiness and failure cleanup.
7. Thread AbortSignal/progress without abandoning ownership records.
8. Add real fixture-process and fake-adapter race tests.

## Acceptance criteria

- Foreign/reused PIDs are never signalled.
- Stop success means verified exit.
- Restart cannot overlap old/new instances unintentionally.
- Cancellation leaves recoverable truthful state.
- Process-tree limitations are explicit.

## Stop conditions

- Identity revalidation races remain exploitable.
- Cancellation can orphan an untracked child.

## Validation evidence

- [ ] Identity/PID reuse tests:
- [ ] Grace/escalation tests:
- [ ] Restart/port-release tests:
- [ ] Tree/platform tests:
- [ ] Abort/recovery tests and `jj status`:

# Step 4 — Add bounded logs, readiness, environment, and health observability

## Objective ID

`step-4-process-logs-health-env`

## Description

Add log rotation/retention, richer health/uptime/restart summaries, explicit environment policy, and integrated bounded readiness/progress.

## Dependencies

Step 3 state machine.

## Parallelization and edit-safety

Log, environment, and health adapters may proceed in disjoint modules after result types freeze; extension schemas serialized.

## Inputs / files to read

Current log tail/check/wait code, job schema, extension formatters.

## Outputs / files to change

Log manager, env validator/redactor, health/metrics adapters, formatters/schemas/tests.

## Decision context

Logs never rotate, inherited environment is implicit, and start readiness is separate from lifecycle.

## Recommendation

Make observability bounded and policy-driven while preserving concise defaults.

## Execution steps

1. Rotate logs by size/count and clean by age/count.
2. Bound regex matching and stderr.
3. Add uptime, restart count, exit/signal, readiness, and identity-confidence fields.
4. Validate environment keys and redact configured secret patterns in output/registry.
5. Add `waitForReady` start options and progress updates.
6. Add retention, redaction, regex, timeout, and unavailable-platform tests.

## Acceptance criteria

- Logs and registry state remain bounded.
- Secrets are not rendered in commands/results.
- Readiness outcomes are integrated and truthful.
- Checks/waits honor cancellation and budgets.

## Stop conditions

- Environment values must be persisted unredacted.
- Rotation can delete active logs unsafely.

## Validation evidence

- [ ] Rotation/retention tests:
- [ ] Environment redaction tests:
- [ ] Readiness/progress/abort tests:
- [ ] Formatter/schema parity:
- [ ] Package validation/review/`jj status`:

## Phase 3 — Documentation and acceptance

# Step 5 — Complete platform, integration, documentation, and acceptance gates

## Objective ID

`step-5-process-acceptance`

## Description

Align docs/prompts/configuration, add ExtensionAPI and subprocess integration, execute platform-aware acceptance, and document recovery/limitations.

## Dependencies

Steps 2–4 complete.

## Parallelization and edit-safety

Read-only docs/platform review may parallelize; fixes serialized.

## Inputs / files to read

All changes, README/AGENTS/TESTING/package manifests.

## Outputs / files to change

README, integration tests, decision/plan status, narrowly justified testing docs.

## Decision context

Supervisor behavior must be operationally understandable after crashes, missing tools, stale records, and platform degradation.

## Recommendation

Document state layout/schema migration, identity confidence, stop/restart policy, retention, environment, readiness, cleanup, and troubleshooting; expose a concise status/doctor path.

## Execution steps

1. Add fake ExtensionAPI schema/cancellation tests.
2. Add real short-lived job E2E without model/network dependencies.
3. Add platform adapter contract tests and record unrun OS checks.
4. Update docs/prompts/status command.
5. Run targeted/root gates, hygiene, and independent lifecycle/security review.

## Acceptance criteria

- Runtime/docs/schemas agree.
- Recovery and platform limitations are explicit.
- No test leaves processes or logs behind.
- Local gate/hygiene and final review pass.

## Stop conditions

- Tests leak children/handles.
- Docs claim unsupported platform guarantees.
- Caused root failures remain.

## Validation evidence

- [ ] Extension/subprocess E2E:
- [ ] Platform matrix/skips:
- [ ] Package/root validation:
- [ ] Leak/hygiene checks:
- [ ] Final ownership/diff/`jj status`:

## Suggested implementation order summary

1. Freeze lifecycle, identity, storage, and platform contracts.
2. Build atomic cross-process registry storage.
3. Implement verified start/stop/restart and tree control.
4. Add bounded logs, environment, readiness, and observability.
5. Close platform tests, docs, integration, and acceptance.

## Agent prompt for phased execution

Implement `docs/plans/process-axi-production-readiness-plan.md` phase by phase through `/workflow-implement-plan`. Use only fixture jobs and temporary state, keep the primary session orchestration-only, independently validate identity/store/lifecycle safety, and let only the primary orchestrator commit validated explicit filesets.

## Agent prompt for dynamic workflow execution

Convert this plan into one workflow per phase. Parallelize read-only platform research and disjoint adapters only after contracts freeze; serialize registry and lifecycle work. Validators must test real concurrency, PID identity, verified exit, restart ordering, bounds, redaction, cancellation, and leaks. Subagents never commit.

## Non-goals

- Managing or killing arbitrary system processes.
- System service managers, containers, remote hosts, or public HTTP.
- Arbitrary shell strings.
- Guaranteed CPU/memory enforcement or sandboxing.
- Full terminal attachment/interactive stdin.
- Persisting plaintext secrets as job metadata.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| PID reuse | Kill foreign process | start identity + pre-signal verification |
| Concurrent registry writes | Lost/corrupt state | cross-process transactions/crash tests |
| Restart race | duplicate/port conflict | verified exit and release wait |
| Orphan process tree | resource leak | group/tree adapters and limitations |
| Log growth | disk exhaustion | rotation/retention tests |
| Environment leakage | credential exposure | explicit policy/redaction |
| Cancellation mid-mutation | orphaned state | durable transitions/reconciliation |
| Platform overclaim | broken behavior | capability matrix and degraded statuses |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Lifecycle/identity contract accepted | Decision record | pending |
| Registry is atomic and coordinated | Contention tests | pending |
| Corruption/migration recover safely | Recovery tests | pending |
| PID reuse cannot target foreign process | Adapter tests | pending |
| Stop verifies exit | Lifecycle integration | pending |
| Restart is serialized | Race tests | pending |
| Process trees bounded/documented | Platform tests | pending |
| Logs rotate and retain boundedly | Retention tests | pending |
| Environment is explicit/redacted | Security tests | pending |
| Readiness and cancellation work | Progress/abort tests | pending |
| Runtime/docs/schemas agree | Independent review | pending |
| Package/root gates pass | Command evidence | pending |
| No leaked processes/artifacts | Handle/hygiene evidence | pending |
