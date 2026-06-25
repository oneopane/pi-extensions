---
plan: pam-orchestration-mvp
status: proposed
owner: oneopane
created: 2026-06-25
default-vcs: jj
workflow-ready: true
---

# PAM Orchestration MVP

## Purpose

Make PAM the practical home for Pi-agent orchestration before creating any separate `pi-agent-axi` runtime or durable store.

The immediate goal is not to finish the entire PAM vision. The goal is to make one narrow path boring and trustworthy:

```text
approved typed agent/composite
  -> pam_run / pam_jobs
  -> real Pi SDK child session
  -> enforced tool/policy profile
  -> structured final output
  -> durable invocation/run/job/artifact/session refs
  -> inspectable result and evidence
```

If this path works well, future Pi-agent-AXI ergonomics should be thin PAM facades or aliases, not a competing orchestration package.

## Verdict

Fold Pi-agent orchestration into PAM, but only through a deliberately small MVP profile.

- PAM owns durable typed orchestration, manifests, policy, runs, child session identity, and evidence refs.
- `process-axi` owns OS process lifecycle, logs, readiness, and waits only.
- `workflows` remains the dynamic/ad hoc fan-out scratchpad and can lower reviewed work into PAM later.
- `session-axi` indexes and summarizes Pi sessions as evidence, not as orchestration owner.
- `jujutsu-axi` supplies workspace/VCS evidence and guarded mutations; PAM must not auto-commit.

## Current Evidence

This plan is based on a workflow investigation run:

- Workflow artifacts: `/Users/oneopane/.pi/workflows/artifacts/runs/wf_mqtt7nrn_96lMZecmkG5G/manifest.json`
- Findings covered `packages/pam`, `packages/workflows`, `packages/process-axi`, and architecture plans.

Key source docs and plans:

- `packages/pam/README.md`
- `packages/pam/AGENTS.md`
- `packages/pam/docs/compact-llm-api.md`
- `packages/pam/docs/agent-dispatch.md`
- `docs/plans/capability-scoped-pi-agent-platform/README.md`
- `docs/plans/daemon-agent-workbench/README.md`
- `docs/plans/pam-loop/README.md`
- `docs/plans/pam-worklist-recursion-primitives/README.md`
- `packages/workflows/README.md`
- `packages/process-axi/README.md`

## Scope

### In Scope

- A documented PAM MVP profile with stable compact tool contracts.
- Real Pi SDK child-session dispatch hardening with deterministic dummy-model tests.
- Enforced child-session policy/tool profiles for the MVP path.
- Durable refs for invocation, run, session, process job, artifacts, and final output.
- Background lifecycle via `pam_jobs`, backed where useful by `process-axi`.
- `pam_doctor` readiness checks for this narrow orchestration path.
- Optional starter userspace agents/composites for practical day-one use.
- Integration evidence from `session-axi`, `jujutsu-axi`, and workflow artifacts.

### Out of Scope

- A separate durable `pi-agent-axi` package/store.
- Natural-language `pam_flow` compilation as the default execution path.
- Arbitrary unreviewed generated TypeScript execution.
- Live steering/follow-up/fork claims unless SDK-backed and tested.
- Automatic Jujutsu commits, rebases, merges, or pushes.
- Full daemon workbench/product UI.
- Cross-machine/cloud orchestration.
- Compatibility shims for old experimental formats unless explicitly requested.

## Target Architecture

```text
PAM compact tools
  pam_run
  pam_jobs
  pam_artifacts
  pam_doctor
  pam_registry_compact
        |
        v
PAM orchestration services
  registry + approvals
  invocation runner
  policy compiler/enforcer
  SDK child-session dispatcher
  background job service
  artifact/evidence service
        |
        +--> Pi SDK AgentSession
        |      - selected model
        |      - selected tools
        |      - structured final output tool
        |      - session indexing annotations
        |
        +--> process-axi substrate
        |      - detached worker process
        |      - bounded logs
        |      - readiness/heartbeat/result refs
        |
        +--> session-axi evidence
        |      - child session lookup
        |      - transcript/tool summaries
        |
        +--> jujutsu-axi evidence
        |      - pre/post status
        |      - diff refs
        |      - workspace/ownership warnings
        |
        +--> workflow artifacts
               - imported evidence only
               - no workflow-owned durable PAM state
```

## MVP Tool Contracts

### `pam_run`

Primary execution tool.

Required result shape should stabilize around:

```ts
{
  status: "succeeded" | "failed" | "blocked" | "cancelled" | "running";
  runId: string;
  invocationId: string;
  target: string;
  mode: "sync" | "background";
  sessionRef?: string;
  processJobRef?: string;
  finalOutputRef?: string;
  finalOutputPreview?: unknown;
  artifactRefs: string[];
  policyRef: string;
  manifestRef: string;
  errorRef?: string;
  next: string[];
}
```

Rules:

- Sync runs return final output or bounded failure evidence.
- Background runs return immediately with refs and next actions.
- Child sessions must not expose recursive orchestration tools by default.
- Structured final output must be required when an output schema exists.

### `pam_jobs`

Background lifecycle surface.

Required actions:

- `list`
- `show`
- `await`
- `logs`
- `cancel`
- `reconcile`

Rules:

- Wording must distinguish terminal/background lifecycle from true live steering.
- `cancel` is best-effort and records lifecycle state; it does not roll back side effects.
- Logs are bounded and should point to process/session/artifact refs.

### `pam_artifacts`

Evidence and bounded artifact access.

Must support:

- final outputs
- manifest snapshots
- child session summaries
- process logs
- jj status/diff evidence
- workflow imported artifacts
- policy decisions

### `pam_doctor`

MVP readiness report.

Must answer:

- Is the registry loaded?
- Are approved agents/composites available?
- Is real SDK dispatch available?
- Is dummy-model smoke passing?
- Which executor mode is active?
- Is policy enforcement active or metadata-only?
- Which child tools would be exposed?
- Is process-axi available for detached/background mode?
- Is session indexing available?
- Is jj available for repo evidence?
- What was the last orchestration failure?

### `pam_registry_compact`

Must be sufficient for day-one routing:

- `list`
- `route`
- `show`
- `reload`
- `validate`
- `install-starter-pack` or equivalent starter-pack discovery

## Data Model Requirements

The MVP can use existing PAM records, but the compact path should consistently expose these stable refs:

- `runId`
- `invocationId`
- `agentId` / `compositeId`
- `agentRevisionId`
- `policyRef`
- `manifestRef`
- `sessionRef`
- `processJobRef`
- `artifactRefs`
- `finalOutputRef`
- `errorRef`
- `jjEvidenceRef`

Policy snapshots must include enforceable fields:

- child tool allowlist/denylist
- recursive orchestration allowed/denied
- filesystem read/write roots
- deny globs
- cwd/repo scope
- model/provider defaults
- timeout/budget limits
- environment handling mode

## Implementation Phases

## Phase 0 — Baseline and Contract Freeze

### Objective

Inventory current PAM compact tool behavior and freeze the intended MVP response contracts before changing implementation.

### Files To Read

- `packages/pam/README.md`
- `packages/pam/AGENTS.md`
- `packages/pam/docs/compact-llm-api.md`
- `packages/pam/src/facade/registerFacadeTools.ts`
- `packages/pam/src/facade/runFacade.ts`
- `packages/pam/src/facade/jobsFacade.ts`
- `packages/pam/src/facade/flowFacade.ts`
- `packages/pam/src/sdkDispatch.ts`
- `packages/pam/test/compact-api-contract.test.ts`
- `packages/pam/test/compact-api-e2e.test.ts`

### Outputs

- Contract notes in this plan or a follow-up `contracts.md`.
- Updated compact API tests that fail on ambiguous or incomplete refs.

### Acceptance Criteria

- `pam_run`, `pam_jobs`, `pam_artifacts`, and `pam_doctor` have explicit result contracts.
- Existing fake-dispatch tests still pass or fail with understood contract deltas.
- No implementation broadening beyond contract stabilization.

## Phase 1 — Real SDK Dispatch Hardening

### Objective

Make the real Pi SDK child-session path trustworthy enough to be the default PAM orchestration substrate.

### Files To Read

- `packages/pam/src/sdkDispatch.ts`
- `packages/pam/src/core/runtime/modelExecutor.ts`
- `packages/pam/src/core/runtime/invocationRunner.ts`
- `packages/pam/src/core/runtime/sdkSessionWorkerBackend.ts`
- `packages/dummy-model/README.md`
- `packages/dummy-model/index.ts`
- `test/pi-sdk-session.ts`
- Pi SDK docs under `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`

### Work

- Add deterministic dummy-model tests for real `createAgentSession` dispatch.
- Verify streaming event capture.
- Verify tool-call capture.
- Verify `pam_final_output` termination and schema validation.
- Verify model/provider config propagation.
- Verify cancellation/error recording.
- Verify child session indexing annotations.

### Acceptance Criteria

- A package-local test lane exercises real SDK dispatch without real model credentials.
- Fake dispatch is no longer the only green path for compact orchestration.
- Failures produce actionable `pam_doctor` output.

## Phase 2 — Enforce Policy Profiles

### Objective

Make policy snapshots affect actual child-session capabilities, not just manifests.

### Files To Read

- `packages/pam/src/core/policy/compiler.ts`
- `packages/pam/src/core/policy/runtimeGate.ts`
- `packages/pam/src/policy.ts`
- `packages/pam/src/sdkDispatch.ts`
- built-in Pi tool creation docs/examples
- `packages/fs-axi` and `packages/workspace-axi` for safe tool patterns

### Work

- Compile PAM policy/tool profile into actual child SDK tool exposure.
- Exclude PAM/workflow/process orchestration tools from child sessions by default.
- Enforce filesystem roots/deny globs through wrapped tools or SDK tool config.
- Record policy decisions as bounded artifacts/evidence.
- Add tests for denied tools and denied paths.

### Acceptance Criteria

- Child sessions cannot call recursive orchestration tools unless explicitly allowed.
- Filesystem denials fail predictably and are recorded.
- `pam_run` result includes a policy/manifest ref that matches enforced behavior.

## Phase 3 — Background Lifecycle via process-axi Substrate

### Objective

Use `process-axi` as PAM’s operational substrate for detached/background workers where useful, while keeping PAM events canonical.

### Files To Read

- `packages/process-axi/README.md`
- `packages/process-axi/index.ts`
- `packages/shared/src/process-axi/index.ts`
- `packages/pam/src/core/runtime/backgroundInvocationRunner.ts`
- `packages/pam/src/core/executor/queueOwner.ts`
- `packages/pam/src/core/executor/daemonProcess.ts`
- `packages/pam/src/core/executor/daemonServer.ts`
- `packages/pam/src/core/executor/activeSessionRegistry.ts`
- `packages/pam/src/core/executor/daemonRecovery.ts`

### Work

- Decide whether PAM imports shared process APIs directly or records process-axi-compatible refs.
- Add process job refs/log refs to PAM background invocation records.
- Capture stdout/stderr to managed logs for background workers.
- Add heartbeat/result/handoff refs if missing.
- Update `pam_jobs logs/show/await/reconcile` to surface process refs.
- Add locking/atomicity where required before relying on process registry concurrently.

### Acceptance Criteria

- Background PAM runs are inspectable through `pam_jobs` without raw shell/nohup.
- Process logs are bounded and linked from PAM artifacts.
- PAM state remains canonical for invocation status and final output.

## Phase 4 — Starter Userspace Pack

### Objective

Make PAM useful immediately without hardcoding semantic roles into PAM core.

### Starter Agents/Composites

- `scout` — read-only repository/docs investigator.
- `planner` — turns goal/context into bounded implementation plan.
- `worker` — performs one bounded write task under policy.
- `reviewer` — reviews diff/evidence against requirements.
- `implement-with-review` — composite loop: worker then reviewer, bounded retries.

### Files To Read

- `packages/pam/src/sdk/index.ts`
- registry examples/tests
- `packages/pam/test/program-registry.test.ts`
- `packages/pam/test/facade-registry.test.ts`
- `packages/pam/test/facade-run.test.ts`

### Work

- Add starter pack as optional userspace registry entries/fixtures.
- Keep prompts short, editable, and policy-bound.
- Add `pam_registry_compact route` coverage for starter agents.
- Add E2E dummy-model tests for the starter composite.

### Acceptance Criteria

- A user can install/discover the starter pack and run a bounded implement-with-review flow.
- Starter agents are not required PAM core semantics.
- Tests prove routing and execution without real model credentials.

## Phase 5 — Evidence Integrations

### Objective

Make PAM runs gather useful evidence without owning every subsystem.

### Integrations

- `session-axi`: child session lookup and summaries.
- `jujutsu-axi`: pre/post status, diff summary, ownership warnings, commit plans.
- `workflows`: import workflow artifact manifests as evidence; do not make workflows durable PAM state.
- `obsidian/logseq`: only through explicit tool/policy profiles.

### Work

- Annotate child sessions with PAM metadata.
- Capture pre/post VCS evidence for write-mode agents.
- Add artifact refs for workflow imports.
- Ensure `pam_artifacts` can read bounded summaries.

### Acceptance Criteria

- `pam_artifacts` can show child session, jj, process, and final output evidence.
- PAM does not auto-commit or mutate VCS without explicit `jj_*` confirmation.
- Workflow evidence is linked/imported without coupling PAM to workflow internals.

## Phase 6 — Documentation and Doctor Closeout

### Objective

Make the MVP honest and discoverable.

### Work

- Update `packages/pam/README.md` with the MVP path.
- Update `packages/pam/docs/compact-llm-api.md` with final contracts.
- Update `AGENTS.md` or package docs with the orchestration layering:
  - PAM = durable orchestration
  - workflows = ad hoc scratchpad
  - process-axi = OS process substrate
  - session-axi = evidence/session lookup
  - jujutsu-axi = guarded VCS
- Add `pam_doctor` readiness checks and examples.

### Acceptance Criteria

- Docs do not overpromise live steering, daemon maturity, or policy enforcement beyond what tests prove.
- `pam_doctor` gives an actionable MVP readiness report.

## Validation Strategy

Package-local first:

```bash
bun run typecheck:pam
bun run test:pam
```

When touching shared/process/session/workflow integrations:

```bash
bun run typecheck:shared
bun run test:shared
bun run typecheck:process-axi
bun run test:process-axi
bun run typecheck:session-axi
bun run test:session-axi
bun run typecheck:workflows
bun run test:workflows
```

Before broad handoff:

```bash
bun run typecheck
bun run test
```

Required deterministic tests:

- Dummy-model real SDK dispatch test for `pam_run`.
- Policy enforcement tests for child tool allowlists and filesystem denial.
- Background worker/process-log lifecycle tests.
- Starter pack route/run/review loop tests.
- Artifact/evidence ref tests.
- Doctor readiness tests for missing/broken dependencies.

## Dynamic Workflow Metadata

- execution-mode: sequential-implementation-with-parallel-research
- recommended-workflow-name: pam_orchestration_mvp
- requires-approval-before-execution: true
- global-validation:
  - `bun run typecheck:pam`
  - `bun run test:pam`
  - `jj status --no-pager`
- global-stop-conditions:
  - Real SDK dispatch cannot be tested deterministically with dummy-model.
  - Policy enforcement remains manifest-only after Phase 2.
  - Background lifecycle requires raw shell/nohup instead of managed PAM/process refs.
  - Starter pack requires hardcoding semantic roles into PAM core.
  - Any automatic VCS mutation is introduced.

### Workflow Objective Manifest

| Objective ID | Phase | Depends On | Files To Read | Files To Change | Validation | Parallel Safe? | Stop Conditions |
|---|---|---|---|---|---|---|---|
| phase-0-contract-freeze | Baseline and Contract Freeze | none | `packages/pam/README.md`, `packages/pam/docs/compact-llm-api.md`, `packages/pam/src/facade/*`, compact API tests | compact API tests, docs/plan notes | `bun run typecheck:pam`, `bun run test:pam` | no | Compact contracts cannot be made explicit without redesigning public surface |
| phase-1-real-sdk | Real SDK Dispatch Hardening | phase-0-contract-freeze | `packages/pam/src/sdkDispatch.ts`, runtime executor files, dummy-model package, Pi SDK docs | SDK dispatch tests, dispatch/runtime code | `bun run typecheck:pam`, targeted PAM tests, dummy-model smoke | no | Cannot run deterministic real SDK test without real credentials |
| phase-2-policy | Enforce Policy Profiles | phase-1-real-sdk | policy compiler/runtime gate, sdk dispatch, tool creation docs | policy compiler/enforcer, SDK dispatch, tests | `bun run typecheck:pam`, policy tests | no | Tool/path policy cannot affect child SDK session behavior |
| phase-3-background | Background Lifecycle via process-axi | phase-1-real-sdk | process-axi shared code, PAM background/daemon executor files | PAM executor/background jobs, maybe shared process APIs | PAM/process tests | no | Requires unsafe raw shell/nohup or unbounded logs |
| phase-4-starter-pack | Starter Userspace Pack | phase-2-policy | PAM SDK/registry docs and tests | starter pack fixtures/registry docs/tests | PAM facade/registry tests | partly | Starter pack must become PAM core semantics |
| phase-5-evidence | Evidence Integrations | phase-1-real-sdk | session-axi, jujutsu-axi, workflow artifacts, PAM artifacts | artifact/evidence adapters/tests | PAM plus touched package tests | partly | Integration creates cross-package ownership or auto VCS mutation |
| phase-6-docs-doctor | Documentation and Doctor Closeout | all implementation phases | README/docs/doctor files | PAM docs, doctor output/tests | `bun run typecheck:pam`, `bun run test:pam` | yes after contracts stable | Docs would overpromise unimplemented behavior |

## Implementation Rules

- Execute file-changing work in dependency order.
- Parallelize only read-only research or disjoint documentation updates.
- Do not commit unless explicitly asked.
- Inspect VCS status before and after each phase.
- Prefer clean breaking changes over compatibility shims.
- Keep PAM core role-neutral; place starter agent behavior in userspace fixtures/pack.
- Stop on validation failure or policy ambiguity.

## Open Questions

- Should the starter userspace pack live under `packages/pam` examples/fixtures, a `.pi/pam` sample registry, or a separate package?
- Should background process management import shared process APIs directly, or go through process-axi-compatible registry records?
- What should the default executor mode be during MVP: local sync, detached managed process, or existing daemon path?
- How strict should filesystem policy enforcement be before the MVP is considered usable?
- Should workflow artifact import be a PAM artifact command only, or a workflow-side export command as well?

## Risks

| Risk | Mitigation |
|---|---|
| PAM appears safer than it is if policy is metadata-only | Phase 2 must enforce child tool/path policies before broader rollout |
| Fake dispatch hides SDK drift | Phase 1 requires deterministic real SDK/dummy-model tests |
| Background jobs overpromise live control | Keep `pam_jobs` language honest; implement true live control only when SDK-backed |
| process-axi registry races under concurrency | Add locking/atomic writes before relying on it for long-lived PAM workers |
| workflows becomes a second durable runtime | Keep workflow integration evidence/import-only unless lowered into reviewed PAM IR |
| starter agents ossify into core semantics | Keep them optional, editable, and userspace-owned |
| VCS operations become too automatic | Capture jj evidence only; require explicit jj confirmation for mutations |

## Completion Criteria

This plan is complete when:

- `pam_run` can run an approved typed agent through a real Pi SDK child session with deterministic dummy-model validation.
- `pam_run` returns stable durable refs and structured final output.
- Child sessions expose only policy-allowed tools by default.
- `pam_jobs` can manage/inspect background runs without raw shell/nohup.
- `pam_artifacts` can show final output, session, process, and VCS evidence refs.
- `pam_doctor` gives a clear MVP readiness report.
- A starter implement-with-review composite works under dummy-model tests.
- Documentation clearly states boundaries and non-goals.
