---
plan: Adaptive workflow model and reasoning orchestration
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: package-local deterministic workflow tests, workflow typecheck/build, command contract review, root typecheck and test gate
default-vcs: jj
workflow-ready: true
---

This plan adds enforceable, observable, and adaptive per-subagent model/thinking selection to `pi-dynamic-workflows`, then teaches the implementation-plan command chain to classify work and request appropriate execution profiles. It assumes the valid task models are `gpt-5.6-sol`, `gpt-5.6-terra`, and `gpt-5.6-luna`; Pi model resolution and supported thinking levels remain authoritative. Baseline prerequisites are Pi SDK model-registry access, deterministic fake-agent coverage, and explicit ownership isolation because the current working copy already contains unrelated changes to the command files.

> **Claim to prove:** Commands can classify each objective by role and risk, while the generic workflows runtime deterministically resolves, enforces, and reports the requested model, thinking level, and tool mode—without hidden heuristics, stale-cache surprises, silent fallback, or loss of durable-loop resumability.

## Before starting

Read these completely before editing:

1. `AGENTS.md`
2. `TESTING.md`
3. `packages/workflows/AGENTS.md`
4. `packages/workflows/README.md`
5. `packages/workflows/types/workflow.d.ts`
6. `packages/workflows/src/agent.ts`
7. `packages/workflows/src/workflow.ts`
8. `packages/workflows/src/workflow-tool.ts`
9. `packages/workflows/src/loop-types.ts`
10. `packages/workflows/src/loop.ts`
11. `packages/workflows/src/loop-store.ts`
12. `packages/workflows/src/artifacts.ts`
13. `packages/workflows/src/display.ts`
14. `packages/workflows/src/dashboard-server.ts`
15. `packages/workflows/tests/workflow-runtime.test.ts`
16. `packages/workflows/tests/workflow-tool.test.ts`
17. `packages/workflows/tests/loop-runtime.test.ts`
18. `packages/workflows/tests/loop-store.test.ts`
19. `packages/workflows/tests/dashboard-server.test.ts`
20. `commands/implementation-plan.md`
21. `commands/workflow-implement-plan.md`
22. `commands/workflow-from-plan.md`
23. Pi SDK model/session documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
24. Pi model/thinking-level documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/models.md`

Before touching any listed output, inspect `jj status`, `jj diff --summary`, and path ownership. At plan creation time, `commands/implementation-plan.md` and `commands/workflow-implement-plan.md` already have uncommitted changes, and the working copy contains many unrelated files. Do not overwrite, reformat, or commit those changes without proving ownership and reviewing their current content.

## Scope and ownership boundaries

In scope:

- Enforced direct-agent model and `thinkingLevel` selection through Pi SDK sessions.
- Generic, deterministic execution-profile resolution with explicit precedence and no task-semantic guessing in the runtime.
- Requested-versus-effective execution metadata in events, artifacts, cache identity, summaries, and dashboard views.
- Equivalent execution settings for durable-loop agent actions, including action hashing and resume compatibility.
- Adaptive role/risk guidance in the three implementation-plan commands.
- Bounded escalation and repair guidance.
- Deterministic fake-agent/unit tests and documentation.

Out of scope for this milestone:

- An autonomous runtime optimizer that learns or changes profiles from historical outcomes.
- Silent cost-based quality degradation.
- Provider benchmarking using real models as a required test gate.
- A hard security sandbox for `mode: "verify"`; Bash remains capable of mutation.
- Worktree isolation, approval UI, or parallel durable-loop actions.
- Broad PAM policy integration.

## Confirmed implementation decisions

1. **Commands classify; runtime enforces.** Slash commands and generated workflows classify task role/risk and select an execution profile. `packages/workflows` resolves and enforces declared settings but does not infer “review,” “implementation,” or risk from prompt text.
2. **Use `thinkingLevel`.** The public option matches Pi’s SDK vocabulary: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`. Do not introduce `medium-high` or a duplicate `reasoning` field.
3. **Use `executionProfile`, not `policy`.** `policy` is already used by durable loops. Profiles are descriptive orchestration presets; loop policy remains execution-control policy.
4. **Explicit precedence.** Agent override > objective profile > phase/role default > workflow default > parent-session configuration.
5. **No silent model fallback.** Unknown, unavailable, unauthenticated, or incompatible model/thinking requests return structured resolution errors or follow an explicitly declared fallback rule. Correctness-sensitive profiles fail closed by default.
6. **Requested and effective settings differ conceptually.** Both must be recorded, including provider/model identity, thinking level, selection reason, and escalation reason.
7. **Profiles remain configurable.** The generic runtime must not hard-code GPT task semantics. The command chain may recommend Sol/Terra/Luna mappings, and reusable workflow metadata/config may declare profile definitions.
8. **Validation is split.** Mechanical test execution and semantic code review are separate agents and may use different model/thinking settings.
9. **Repository scouting does not default to cache reuse.** Current read reuse lacks a workspace-state fingerprint. Use `reuse: "off"` during implementation unless immutable inputs or an explicit trustworthy context fingerprint make staleness acceptable.
10. **Durable loops receive parity.** Model, thinking level, profile, and resolution data participate in action hashing, persistence, events, and resume checks.
11. **Escalation is bounded and cause-aware.** Quality ambiguity may escalate; authentication, network, dependency, and test-infrastructure failures do not become stronger-model retries automatically.
12. **Actual telemetry precedes optimization.** Record available duration/usage/outcome metadata, but do not silently downgrade models based on the current approximate workflow token budget.

## Proposed role/profile defaults

These are command-layer recommendations, not immutable runtime truths. Keep them easy to revise after empirical evaluation.

| Execution profile | Task role | Requested model | Thinking level | Tool mode | Reuse | Escalation guidance |
|---|---|---|---|---|---|---|
| `fast-scout` | File discovery and focused repository research | `gpt-5.6-sol` | `low` | `read` | `off` by default | Raise Sol to `medium` or use Terra when synthesis/ambiguity is substantial |
| `manifest-extraction` | Plan and phase extraction | `gpt-5.6-sol` | `medium` | `read` | `off` | Terra `medium` when the plan is incomplete or contradictory |
| `balanced-implementation` | Routine implementation with clear acceptance criteria | `gpt-5.6-terra` | `medium` | `write` | `off` | Terra `high` or Luna `medium` for elevated risk |
| `deep-implementation` | Architecture, protocol, persistence, concurrency, or cross-package work | `gpt-5.6-luna` | `high` | `write` | `off` | Luna `xhigh` only for exceptional unresolved ambiguity |
| `test-validation` | Deterministic test/typecheck execution | `gpt-5.6-terra` | `low` or `medium` | `verify` | `off` | Do not escalate ordinary command failures without semantic ambiguity |
| `semantic-review` | Independent correctness/security/architecture review | `gpt-5.6-luna` | `high` | `read` where possible | `off` | Luna `xhigh` only when evidence conflicts or impact is critical |
| `adaptive-repair` | Repair after understood validation failure | `gpt-5.6-terra` | `high` | `write` | `off` | One Luna `high` retry for design-level failures; then stop |
| `result-synthesis` | Reconcile reports and produce phase result | `gpt-5.6-terra` | `medium` | `read` | `off` | Luna `high` when independent reports materially conflict |

Risk classification should consider requirement ambiguity, architectural novelty, blast radius, reversibility, security/privacy criticality, concurrency/lifecycle behavior, persistence/protocol compatibility, validation strength, and edit ownership. File count alone is not a sufficient risk measure.

## Agent execution rules

- Implement this plan through one phase-scoped workflow per phase when using `/workflow-implement-plan`.
- The primary agent/session is exclusively the orchestrator: it launches workflows, reviews phase reports, asks for approvals or missing decisions, performs phase-level Jujutsu commits after successful validation, and decides whether to continue or stop.
- Substantive repository research, file edits, test execution, semantic review, failure analysis, repair loops, and synthesis happen inside workflows.
- Execute file-changing objectives in dependency order. Do not parallelize overlapping changes to `workflow.ts`, shared execution contracts, artifacts, loop persistence, or command files.
- Parallelize only read-only research/review or implementation tasks whose edit scopes are explicitly disjoint and ownership-safe.
- Do not begin a dependent objective or phase until prerequisite acceptance criteria pass or a deferral is explicitly documented.
- After every step, run the narrow deterministic validation, update relevant documentation and decision records, and inspect `jj status` and the path-scoped diff.
- Every phase ends with an independent validation agent that did not implement the phase. Mechanical validation and semantic review should be separate when the phase changes runtime behavior.
- A repair agent may run after failed validation. Rerun independent validation after repair. Stop after the planned repair ceiling or when failure cause is external/ambiguous.
- Workflow subagents must not commit, squash, rebase, or start a new Jujutsu change.
- After successful phase validation, the primary orchestrator reviews ownership and commits only the phase files using explicit filesets, then starts/uses a clean fresh working change before the next phase.
- Because the current worktree contains unrelated modifications, any inability to isolate phase files is a hard stop.

## Ground rule for every step and phase

For every step:

1. Read the latest target files rather than relying on this plan’s line numbers.
2. Inspect path ownership and pre-existing changes before editing.
3. Add or update deterministic tests before declaring behavior complete.
4. Run the narrowest applicable checks first:
   - targeted `tsx --test` or package unit test file;
   - `cd packages/workflows && npm run build`;
   - `cd packages/workflows && npm test` for a package phase.
5. For command-only phases, perform a structured independent contract review against all three command files and the ambient workflow API. Add deterministic parser/fixture tests if a reusable command-contract harness is introduced; do not invent a brittle prose snapshot suite solely to check wording.
6. At final acceptance, run `bun run typecheck` and `bun run test` in addition to the explicit workflows package gate. Note that the current root scripts may not include workflows package checks, so package-local validation remains mandatory.
7. Do not use live GPT models as the default test mechanism. Use fake agents and the dummy-model package for SDK/process behavior. Real-model canaries are opt-in and only prove provider-specific resolution behavior.
8. Inspect relevant docs and update `packages/workflows/README.md`, `types/workflow.d.ts`, and command examples whenever the public contract changes.
9. Capture validation command, pass/fail result, skipped checks, important diff summary, outstanding risks, and `jj status` in the phase report.
10. The independent validator checks code, tests, docs, requested/effective metadata, cache/action identity, failure semantics, and unrelated-file preservation.
11. The primary orchestrator commits only after the phase report says `safeToCommit: true` and ownership inspection agrees.

## Forbidden shortcuts

- Do not leave `model` as prompt-only guidance while describing it as enforced.
- Do not set a string directly where Pi requires a resolved model object.
- Do not silently inherit the parent model after an explicit agent request fails.
- Do not silently clamp an unsupported thinking level without reporting requested and effective values.
- Do not hard-code Sol/Terra/Luna role semantics deep inside the generic runtime.
- Do not call the new concept `policy` and collide with durable `LoopPolicy`.
- Do not update direct agents while leaving durable-loop actions inconsistent.
- Do not omit resolved settings from cache keys or durable action hashes.
- Do not default repository scouting to stale-prone `reuse: "auto"`.
- Do not conflate running tests with semantic review.
- Do not treat `verify` as a hard non-mutating security sandbox.
- Do not auto-escalate infrastructure/authentication failures to a stronger model.
- Do not use the approximate workflow token budget to silently reduce correctness.
- Do not persist hidden thinking text or sensitive prompt content merely to collect optimization telemetry.
- Do not allow workflow subagents to commit or collapse all phases into one unreviewable workflow run.
- Do not overwrite or commit pre-existing command-file changes whose ownership is unclear.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-execution-contract` | pending | none | Read-only research may parallelize; contract write serialized | Decision record, workflow public types, test scaffolding only | Frozen terminology, precedence, fallback/error contract, test matrix |
| 2 | `step-2-direct-agent-enforcement` | pending | Step 1 | no | `src/agent.ts`, `src/workflow.ts`, direct-agent tests | Real per-agent model/thinking resolution and session enforcement |
| 3 | `step-3-observability-cache` | pending | Step 2 | no | events, artifacts, display/dashboard, cache tests | Requested/effective execution metadata and correct cache identity |
| 4 | `step-4-durable-loop-parity` | pending | Steps 2–3 | no | loop types/runtime/store/tests | Durable action model/thinking/profile parity and resume safety |
| 5 | `step-5-command-orchestration` | pending | Steps 1–4 | Read-only command review may parallelize; writes serialized | three command files | Adaptive role/risk/profile guidance and generated script contract |
| 6 | `step-6-docs-acceptance` | pending | Steps 2–5 | Docs review and test analysis may parallelize; final fixes serialized | README, ambient types, tests, optional root script docs | Public documentation, deterministic acceptance evidence, closure report |

## Phase execution groups

Each phase workflow implements its listed steps, invokes an independent validation agent, enters a bounded repair loop if validation fails, and returns a structured phase report. The primary orchestrator then reviews ownership and performs the Jujutsu commit before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and baseline | Step 1 | Freeze the generic runtime/command ownership split and deterministic resolution semantics | Decision/contract tests or fixtures pass; no production behavior changed accidentally | `workflows: define adaptive execution contract` |
| Phase 1 — Direct execution | Step 2 | Enforce resolved model and thinking settings for direct agents | Targeted direct-agent tests and package build pass; requested settings demonstrably reach session creation | `workflows: enforce per-agent model settings` |
| Phase 2 — Provenance and durability | Steps 3–4 | Propagate execution provenance and add durable-loop parity | Artifact/cache/dashboard and loop resume/hash tests pass; schema compatibility reviewed | `workflows: persist execution provenance and loop settings` |
| Phase 3 — Adaptive command guidance | Step 5 | Teach plan generation/conversion/execution commands to classify and escalate | Independent cross-command contract review passes; examples use supported runtime fields | `commands: add adaptive workflow orchestration guidance` |
| Phase 4 — Documentation and acceptance | Step 6 | Close public docs, ambient types, deterministic tests, and global validation | Package-local gate, root checks, docs review, and hygiene checks pass or skips are justified | `workflows: document and validate adaptive orchestration` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `adaptive_workflow_orchestration`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with role/risk-aware implementation agent(s), separate mechanical validation and semantic review agents where applicable, a bounded repair loop, a structured phase report, and a primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-execution-contract`
  - Phase 1: `step-2-direct-agent-enforcement`
  - Phase 2: `step-3-observability-cache`, `step-4-durable-loop-parity`
  - Phase 3: `step-5-command-orchestration`
  - Phase 4: `step-6-docs-acceptance`
- `parallel-safe-work`:
  - Read-only Pi SDK/model resolver research.
  - Independent inventory of direct-agent, artifact/dashboard, loop, and command touchpoints.
  - Independent semantic review and validation analysis after edits stop.
  - Documentation consistency review against ambient types and examples.
- `parallel-unsafe-work`:
  - Changes to shared agent option/resolution contracts.
  - Changes to `src/workflow.ts`, execution events, cache hashing, or model resolution.
  - Artifact schema and loop action/hash/persistence migrations.
  - Concurrent edits to any of the three command files while they contain pre-existing changes.
  - Repair edits while independent validation is still running.
- `global-validation`:
  - `cd packages/workflows && npm test`
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
  - path-scoped `jj diff` and `jj status` review
- `global-stop-conditions`:
  - Pi model resolver or session API cannot enforce per-agent model/thinking without unsafe global mutation.
  - Requested/effective settings cannot be distinguished reliably.
  - Durable action hashing cannot include the new execution contract without an explicit compatibility strategy.
  - Command-file ownership cannot be isolated from pre-existing edits.
  - Validation fails after one ordinary repair and one explicitly justified escalated repair.
  - Scope expands into PAM, approval UI, worktree isolation, or provider benchmarking without approval.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-execution-contract` | 1 | Phase 0 | none | `packages/workflows/AGENTS.md`, `README.md`, `src/agent.ts`, `src/workflow.ts`, `src/loop-types.ts`, Pi SDK/model docs | `docs/decisions/adaptive-workflow-execution-contract.md` or equivalent, `types/workflow.d.ts`, focused test fixtures | parser/type contract tests; package build | research only | resolver semantics, profile ownership, or fallback behavior remains ambiguous |
| `step-2-direct-agent-enforcement` | 2 | Phase 1 | `step-1-execution-contract` | `src/agent.ts`, `src/workflow.ts`, `src/workflow-tool.ts`, direct runtime/tool tests | `src/agent.ts`, `src/workflow.ts`, optional new resolver module, direct-agent tests | targeted runtime/tool tests; `npm run build` | no | model cannot be resolved/validated per session or fake-agent seam cannot prove it |
| `step-3-observability-cache` | 3 | Phase 2 | `step-2-direct-agent-enforcement` | `src/artifacts.ts`, `src/display.ts`, `src/dashboard-server.ts`, cache/dashboard tests | artifact/event/display/dashboard/cache files and tests | artifact, runtime, dashboard tests | no | provenance is misleading, sensitive thinking text is required, or migration strategy is unclear |
| `step-4-durable-loop-parity` | 4 | Phase 2 | `step-2-direct-agent-enforcement`, `step-3-observability-cache` | `src/loop-types.ts`, `src/loop.ts`, `src/loop-store.ts`, loop tests | loop types/runtime/store/ambient types/tests | loop runtime/store/schema tests | no | action hash/resume compatibility or incomplete-write safety regresses |
| `step-5-command-orchestration` | 5 | Phase 3 | `step-1-execution-contract`, `step-4-durable-loop-parity` | all three command files, runtime README/types | `commands/implementation-plan.md`, `commands/workflow-implement-plan.md`, `commands/workflow-from-plan.md` | independent contract review; generated-script parse smoke | review only | pre-existing ownership unclear or command guidance exceeds implemented runtime |
| `step-6-docs-acceptance` | 6 | Phase 4 | `step-2-direct-agent-enforcement`, `step-3-observability-cache`, `step-4-durable-loop-parity`, `step-5-command-orchestration` | all changed files and package/root testing docs | `packages/workflows/README.md`, `types/workflow.d.ts`, tests, narrowly justified script docs | `cd packages/workflows && npm test`; root checks; hygiene | analysis only | package gate fails, docs disagree with runtime, or root failures cannot be attributed |

### Workflow conversion notes

- The initial manifest-extraction subagent should read this plan and return only the current phase’s objective IDs, dependencies, owned edit scopes, validation commands, risk signals, and stop conditions.
- `/workflow-implement-plan` should launch one workflow for each phase listed above. Never combine all production/runtime and command changes into one run.
- Use `parallel(...)` for read-only touchpoint research, independent API confirmation, documentation review, and post-edit semantic review.
- Use a sequential `for ... of` loop for file-changing objectives within a phase. Phase 2 must execute Step 3 before Step 4 because loop provenance should reuse the direct-agent provenance contract.
- The independent validator for runtime phases must inspect actual session-option forwarding, failure semantics, requested/effective metadata, cache/action hashes, tests, docs, and VCS ownership—not only test command exit codes.
- The independent command validator must compare all three commands with the implemented ambient/runtime API and reject examples containing unsupported fields or invalid thinking levels.
- Run one ordinary repair for localized defects. Permit one stronger-model repair only for genuine semantic/design ambiguity. Stop on unresolved ownership, external failures, schema migration uncertainty, or repeated validation failure.
- Final synthesis must reconcile mechanical test results, semantic review, skipped validation, changed files, artifact/schema compatibility, and `jj status`.
- Workflow subagents must not commit. Only the primary orchestrator commits after successful phase validation using explicit filesets.
- Resulting workflows are expected to write the phase’s approved files. A `--dry-run` or `--review-only` invocation should only produce manifest/profile recommendations and must not mutate files.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- `approval-policy`: require approval before Phase 1 production changes and before any scope expansion; Phase 0 contract output may be reviewed independently
- `fresh-session-execution`: use a fresh session for each phase and an independent fresh validation session
- `phase-checkpoints`: checkpoint after every phase report and phase-level Jujutsu commit
- `phase-commit-policy`: primary orchestrator only; explicit filesets; never include unrelated command or package changes
- `max-iterations`: one implementation attempt, one ordinary repair, and at most one explicitly escalated repair per phase
- `checkpoint-guidance`: persist objective status, requested/effective execution profiles, validation evidence, changed files, ownership findings, and stop reason

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-execution-contract` | `packages/workflows/src/agent.ts:15-45`, `packages/workflows/src/workflow.ts:121-131`, `packages/workflows/types/workflow.d.ts:40-59` | `packages/workflows/README.md`, Pi SDK/model docs | contract/parser tests and build | unresolved public API or fallback semantics |
| `step-2-direct-agent-enforcement` | `packages/workflows/src/agent.ts:106-169`, `packages/workflows/src/workflow.ts:213-290`, `packages/workflows/src/workflow.ts:814-893` | `packages/workflows/src/workflow-tool.ts`, direct runtime/tool tests | targeted runtime/tool tests and build | no safe per-session resolver/enforcement seam |
| `step-3-observability-cache` | `packages/workflows/src/artifacts.ts:1-180`, `packages/workflows/src/display.ts:1-80`, `packages/workflows/src/workflow-tool.ts:120-190` | `packages/workflows/src/dashboard-server.ts`, artifact/dashboard tests | artifact/cache/dashboard tests | actual settings cannot be reported accurately |
| `step-4-durable-loop-parity` | `packages/workflows/src/loop-types.ts:1-112`, `packages/workflows/src/loop.ts:180-273`, `packages/workflows/src/loop-store.ts` | loop tests, `types/workflow.d.ts` | loop runtime/store/schema tests | resume/hash/incomplete-write safety ambiguity |
| `step-5-command-orchestration` | `commands/implementation-plan.md`, `commands/workflow-implement-plan.md`, `commands/workflow-from-plan.md` | workflow README/types and current plan | command contract review and generated-script parse smoke | command ownership unclear or runtime support incomplete |
| `step-6-docs-acceptance` | `packages/workflows/README.md`, `packages/workflows/types/workflow.d.ts`, `TESTING.md` | all changed tests and package metadata | package test, root typecheck/test, hygiene | docs/runtime disagreement or unattributed root failure |

## Phase 0 — Contract and baseline

# Step 1 — Freeze the execution-profile and resolution contract

## Objective ID

`step-1-execution-contract`

## Description

Define a generic runtime contract for requested and effective model/thinking settings before changing execution behavior. Specify profile terminology, model-reference syntax, thinking-level vocabulary, precedence, capability/availability checks, fallback/error semantics, cache/action identity, telemetry boundaries, and compatibility requirements for direct and durable agents.

## Dependencies

- Confirmed decisions in this plan.
- Current Pi SDK/model resolver behavior.
- Current workflow parser, agent option, cache, event, and loop action shapes.

## Parallelization and edit-safety

Read-only research may fan out across Pi model resolution, direct-agent execution, durable loops, and artifact/dashboard provenance. Contract and public-type edits must be serialized because they define all later work. Avoid editing pre-existing command changes in this step.

## Inputs / files to read

- All “Before starting” workflow runtime and Pi SDK files.
- `packages/workflows/tests/workflow-parser.test.ts`
- `packages/workflows/tests/workflow-runtime.test.ts`
- `packages/workflows/tests/loop-schema.test.ts`

## Outputs / files to change

- Prefer a focused decision record such as `docs/decisions/adaptive-workflow-execution-contract.md` if repository decision-record conventions support it.
- `packages/workflows/types/workflow.d.ts` for the proposed public shape or staged contract comments.
- Focused parser/type fixtures/tests needed to freeze accepted values.

Do not implement session enforcement yet unless a minimal compile-safe type seam is inseparable from the contract.

## Decision context

The runtime currently accepts `model?: string` for direct agents but treats it as generated prompt guidance, while Pi’s SDK requires a resolved model object and supports `thinkingLevel`. The dashboard can display parent context metadata, and durable actions do not expose model/thinking selection. A contract-first phase prevents incompatible fixes across those paths.

## Recommendation

Define:

- `WorkflowThinkingLevel` using Pi’s exact seven-level vocabulary.
- `executionProfile?: string` as an orchestration label, not a hard-coded runtime role table.
- `model?: string` using a documented Pi/CLI-compatible model reference syntax.
- `thinkingLevel?: WorkflowThinkingLevel`.
- requested/effective execution metadata objects rather than one ambiguous `model` field.
- explicit resolution errors and fallback configuration; default explicit requests fail closed.
- precedence as confirmed above.

If reusable profile definitions are added to workflow metadata, keep them literal, generic, validated, and optional. Alternatively, keep profile mapping in generated script constants for the first milestone. Choose one approach in the decision record before production implementation.

## Execution steps

1. Confirm the exported Pi resolver APIs and the shape returned by `resolveCliModel` for model-plus-thinking syntax.
2. Confirm how availability/authentication is checked through `ModelRegistry` and how unsupported thinking levels are surfaced.
3. Map direct-agent, loop-action, cache, artifact, dashboard, and ambient-type touchpoints.
4. Specify requested/effective metadata and error/fallback behavior.
5. Specify whether profile definitions live in literal `meta`, workflow `args`, or generated script constants; avoid runtime task semantics.
6. Specify compatibility rules for existing scripts that only set `model` or omit all new fields.
7. Add contract-level tests or fixtures that fail on invalid thinking levels and preserve legacy scripts.
8. Record deferred telemetry fields when Pi usage metadata is unavailable without persisting reasoning content.

## Acceptance criteria

- A reviewed decision record or equivalent contract exists.
- All supported thinking levels match Pi documentation.
- `executionProfile` does not conflict with `LoopPolicy`.
- Resolution precedence and no-silent-fallback behavior are explicit.
- Existing scripts without new fields remain valid.
- Direct and durable agents share one conceptual execution request/result contract.
- Cache/action identity and requested/effective provenance requirements are defined.
- Narrow parser/type tests and package build pass.

## Stop conditions

- Pi’s resolver cannot safely resolve per-agent model references without mutating parent/global state.
- The team cannot choose where profile definitions are declared.
- Fallback semantics or legacy compatibility remain disputed.
- Existing uncommitted changes overlap the proposed decision/type files with unclear ownership.

## Validation evidence

- [ ] Decision record/path:
- [ ] Resolver/API evidence:
- [ ] Targeted tests and result:
- [ ] `cd packages/workflows && npm run build` result:
- [ ] Important diff summary:
- [ ] Skipped validation and reason:
- [ ] `jj status` / ownership summary:
- [ ] Decision records created or updated:

## Phase 1 — Direct execution

# Step 2 — Enforce model and thinking settings for direct agents

## Objective ID

`step-2-direct-agent-enforcement`

## Description

Replace prompt-only model guidance with actual per-agent model resolution and `createAgentSession` configuration while preserving test injection, tool modes, structured output, cancellation, and legacy parent-session inheritance.

## Dependencies

- Step 1 contract accepted.
- Model registry and resolver available through workflow tool/session options.
- Deterministic fake session/agent seam identified.

## Parallelization and edit-safety

Read-only inspection of test seams and resolver APIs may parallelize. Production edits are serialized because `src/agent.ts` and `src/workflow.ts` jointly own option normalization, execution, events, caching, and session creation.

## Inputs / files to read

- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/tests/workflow-runtime.test.ts`
- `packages/workflows/tests/workflow-tool.test.ts`
- Pi SDK/model docs and resolver implementation/types as needed

## Outputs / files to change

- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/workflow-tool.ts` if model registry/parent thinking context must be forwarded
- Optional focused module such as `packages/workflows/src/execution-profile.ts` or `model-resolution.ts`
- `packages/workflows/tests/workflow-runtime.test.ts`
- `packages/workflows/tests/workflow-tool.test.ts`
- New focused resolver/session tests if clearer than enlarging existing files

## Decision context

`WorkflowAgent` currently creates an in-memory Pi session with constructor-level session options. Direct `agent()` calls accept a model string, but `buildAgentInstructions()` merely appends “Requested model.” Per-run enforcement requires translating a string into a model object and applying a supported thinking level before prompting without mutating the parent session.

## Recommendation

Resolve the execution request before session creation and pass effective `model` and `thinkingLevel` into that subagent’s `createAgentSession()` call. Keep prompt guidance only as transparent role/context guidance, not as the enforcement mechanism. Preserve parent inheritance only when no explicit model/thinking request exists.

## Execution steps

1. Extend normalized direct-agent options with `thinkingLevel` and `executionProfile` according to Step 1.
2. Add a resolver using the workflow-provided `modelRegistry` and Pi resolver helpers.
3. Validate explicit model availability/auth and thinking-level compatibility before launching the agent.
4. Produce a structured requested/effective resolution result or typed error.
5. Pass the effective model object and thinking level into the per-agent session creation options.
6. Ensure injected fake agents receive normalized execution options so deterministic tests can assert forwarding without live models.
7. Preserve `mode`, tool replacement, schema output, abort handling, and legacy inheritance.
8. Remove or reword prompt-only “Requested model” guidance so it cannot be mistaken for enforcement.
9. Add tests for explicit model/thinking, inheritance, unknown model, unavailable model, unsupported thinking level, and no-silent-fallback behavior.

## Acceptance criteria

- A direct `agent()` call can request model and thinking level through public options.
- The actual subagent session receives the resolved model object and effective thinking level.
- Explicit invalid/unavailable requests fail with actionable errors.
- Legacy calls without model/thinking preserve parent/default behavior.
- Fake-agent tests prove option propagation without network credentials.
- Structured output, tool modes, cancellation, and concurrency tests remain green.
- Package build and targeted tests pass.

## Stop conditions

- Resolution requires accessing credentials or mutable state in a way incompatible with isolated subagents.
- Pi resolver behavior silently clamps levels and cannot expose the effective value.
- The injected-agent test seam would require a breaking redesign not covered by Step 1.
- Scope expands into custom-provider configuration changes.

## Validation evidence

- [ ] Targeted direct-agent test command/result:
- [ ] Error/fallback cases covered:
- [ ] Parent inheritance case covered:
- [ ] `cd packages/workflows && npm run build` result:
- [ ] Independent semantic review result:
- [ ] Important diff summary:
- [ ] Skipped validation and reason:
- [ ] `jj status` / ownership summary:

## Phase 2 — Provenance and durability

# Step 3 — Propagate requested/effective provenance and safe cache identity

## Objective ID

`step-3-observability-cache`

## Description

Make actual execution choices visible and auditable in workflow events, artifacts, dashboard snapshots, summaries, and read-cache keys. Prevent requested labels or parent metadata from being displayed as if they were effective subagent settings.

## Dependencies

- Step 2 produces a stable resolution result.
- Step 1 defines provenance and compatibility fields.

## Parallelization and edit-safety

Read-only inventories of artifact, dashboard, display, and cache paths may parallelize. Production changes must be serialized around the shared event/provenance schema. Dashboard rendering and artifact tests may be implemented in disjoint files only after the schema is fixed.

## Inputs / files to read

- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/src/artifacts.ts`
- `packages/workflows/src/display.ts`
- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/src/run-registry.ts`
- artifact, dashboard, display, and runtime tests

## Outputs / files to change

- The files above as required
- `packages/workflows/types/workflow.d.ts`
- `packages/workflows/tests/artifacts-store.test.ts`
- `packages/workflows/tests/dashboard-server.test.ts`
- `packages/workflows/tests/workflow-display.test.ts`
- `packages/workflows/tests/workflow-runtime.test.ts`

## Decision context

The workflow tool currently seeds snapshots from parent `ctx` metadata and prefers the requested model string when present. Cache identity includes a model string but no requested/effective thinking level. Joint optimization is impossible to evaluate if actual execution cannot be distinguished from requested intent.

## Recommendation

Introduce additive requested/effective provenance with clear names. Use effective provider/model identity and effective thinking level in cache identity. Preserve requested profile/model/thinking and selection/escalation rationale for audit. Do not persist raw hidden reasoning content to obtain telemetry.

## Execution steps

1. Extend start/end event contracts with requested and effective execution metadata.
2. Ensure resolution completes before the start event displayed to users, or add a dedicated resolution event that updates the same agent record deterministically.
3. Extend artifact records and summaries with additive provenance fields; review whether a manifest version bump is necessary.
4. Include effective model identity and thinking level in read-cache hashes.
5. Keep `reuse: "off"` as the default and document workspace-staleness constraints.
6. Update dashboard and text display to show effective settings and optionally requested differences/escalation reasons.
7. Capture duration and available non-sensitive usage/outcome metadata where Pi exposes it reliably; defer unavailable cost fields explicitly.
8. Add tests proving parent metadata cannot masquerade as an overridden subagent setting.
9. Add cache tests showing different effective model/thinking settings do not collide.

## Acceptance criteria

- Requested and effective settings are distinguishable in events and artifacts.
- Dashboard metadata reflects the actual subagent session.
- Cache keys vary with effective model and thinking level.
- Legacy artifact readers tolerate additive fields or a documented migration/version strategy exists.
- No reasoning text is newly persisted as optimization telemetry.
- Existing artifact, dashboard, display, and runtime tests remain green.

## Stop conditions

- Effective session metadata is unavailable before events/artifacts are reserved and no safe update path exists.
- Artifact schema changes break existing readers without a migration decision.
- Usage telemetry requires retaining sensitive thinking content.
- Cache semantics would still permit workspace-stale scouting to appear fresh without explicit warning.

## Validation evidence

- [ ] Artifact tests/result:
- [ ] Cache identity tests/result:
- [ ] Dashboard/display tests/result:
- [ ] Requested/effective mismatch case:
- [ ] Sensitive-data review:
- [ ] Important diff summary:
- [ ] `jj status` / ownership summary:

# Step 4 — Add durable-loop execution-setting parity

## Objective ID

`step-4-durable-loop-parity`

## Description

Extend durable-loop agent actions with the same model, thinking level, execution profile, resolution, events, and observability contract as direct agents while preserving deterministic action hashing and incomplete-write safety.

## Dependencies

- Step 2 direct resolution API.
- Step 3 provenance representation.
- Existing durable loop state/action compatibility behavior.

## Parallelization and edit-safety

Serialized. Loop action types, normalization, hashing, persistence, runtime execution, emitted events, and ambient types form one compatibility boundary.

## Inputs / files to read

- `packages/workflows/src/loop-types.ts`
- `packages/workflows/src/loop.ts`
- `packages/workflows/src/loop-store.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/types/workflow.d.ts`
- all loop tests

## Outputs / files to change

- The files above
- `packages/workflows/tests/loop-runtime.test.ts`
- `packages/workflows/tests/loop-store.test.ts`
- `packages/workflows/tests/loop-schema.test.ts`
- `packages/workflows/tests/loop-tool-modes.test.ts`
- Dashboard/display tests if loop action metadata becomes visible there

## Decision context

Durable `AgentLoopAction` currently contains `kind`, `mode`, prompt, schema, and version but no model/thinking/profile fields. Completed actions are reused by action hash, and incomplete write actions block retry. New execution settings must affect identity so a stronger repair or changed thinking level cannot accidentally reuse a result from a different execution request.

## Recommendation

Reuse the direct-agent resolution primitive. Include declared execution settings in normalized actions and action hashes, and persist requested/effective provenance without weakening incomplete-write safeguards. Treat changed model/thinking/profile as a changed action contract; require a new action key/version where current loop-store semantics demand it.

## Execution steps

1. Extend `AgentLoopAction` and ambient declarations with `model`, `thinkingLevel`, and `executionProfile`.
2. Validate thinking values and model reference shape during action normalization.
3. Route loop execution through the shared resolver before `agentRunner.run()`.
4. Pass effective settings through the agent runner/session creation seam.
5. Include relevant declared/resolved settings in action hashing and records.
6. Define resume behavior when a persisted action predates the new fields.
7. Emit requested/effective metadata in loop events and dashboard snapshots.
8. Preserve incomplete write-action blocking and stop-on-failure policy.
9. Add tests for cache reuse with identical settings, hash mismatch with changed settings, legacy actions, failed resolution, and resumed loops.

## Acceptance criteria

- Durable loop actions can request the same settings as direct agents.
- Changed execution settings cannot reuse an incompatible completed action.
- Resume behavior is deterministic and documented.
- Incomplete write safety remains unchanged.
- Loop events and dashboard records expose actual execution settings.
- All targeted loop tests and package build pass.

## Stop conditions

- Adding fields creates ambiguous compatibility with existing persisted loops.
- Action hashing cannot distinguish effective settings deterministically.
- A resolver failure could leave a write action recorded as started before any agent session exists; define ordering before proceeding.
- Loop changes require parallel-action or approval features outside this milestone.

## Validation evidence

- [ ] Loop runtime/store/schema tests/result:
- [ ] Action hash differentiation evidence:
- [ ] Legacy/resume compatibility evidence:
- [ ] Incomplete-write safety evidence:
- [ ] Independent semantic review result:
- [ ] Important diff summary:
- [ ] `jj status` / ownership summary:

## Phase 3 — Adaptive command guidance

# Step 5 — Update the implementation-plan command chain

## Objective ID

`step-5-command-orchestration`

## Description

Update plan generation, plan conversion, and phased implementation commands to classify objectives by role/risk, select configurable execution profiles, split mechanical validation from semantic review, and apply bounded escalation using only fields the runtime now enforces.

## Dependencies

- Step 1 terminology and profile contract.
- Steps 2–4 runtime and durable-loop support complete and documented.
- Explicit ownership review of current uncommitted command changes.

## Parallelization and edit-safety

Independent read-only reviews of the three commands may run in parallel. Actual edits must be serialized and reconciled as one command-chain contract, especially because two files have pre-existing changes.

## Inputs / files to read

- `commands/implementation-plan.md`
- `commands/workflow-implement-plan.md`
- `commands/workflow-from-plan.md`
- `packages/workflows/README.md`
- `packages/workflows/types/workflow.d.ts`
- This plan’s profile table and confirmed decisions

## Outputs / files to change

- `commands/implementation-plan.md`
- `commands/workflow-implement-plan.md`
- `commands/workflow-from-plan.md`
- Optional focused command fixture/example under `docs/workflows/` only if it improves deterministic validation and is not generated clutter

## Decision context

The current command chain specifies phase-scoped workflows but lacks enforceable role-based model/thinking guidance. Existing generated examples omit these settings. The commands must remain adaptive per objective rather than assigning one model to an entire workflow indiscriminately.

## Recommendation

Add a shared vocabulary and a compact profile/risk manifest to generated plans. Require every generated agent to declare `mode`, `executionProfile`, and either explicit model/thinking settings or a deterministic profile mapping. Keep selection rationale visible. Use Sol for focused scouting, Terra for routine implementation/mechanical validation/synthesis, and Luna for high-risk implementation or semantic review, subject to configurable mapping and actual availability.

## Execution steps

1. Add an “Adaptive workflow orchestration” contract to `commands/implementation-plan.md`.
2. Require plans to classify each objective’s role, risk signals, recommended profile, escalation triggers, and validation/review split.
3. Add bootstrap/plan-synthesis/phase role defaults to `workflow-implement-plan.md`.
4. Require preflight classification before launching file-changing agents; do not let a subagent self-switch models after launch.
5. Define bounded escalation: one routine repair and at most one stronger semantic repair; external failures stop rather than escalate.
6. Require phase reports to include requested/effective model, thinking level, profile, selection rationale, escalation rationale, and skipped checks.
7. Update `workflow-from-plan.md` schemas and examples to emit supported options and check null branches.
8. Keep scouting reuse off by default and document the existing stale-workspace risk.
9. Separate `test-validation` from `semantic-review` agents in generated phase workflows.
10. Ensure high-risk signals include ambiguity, blast radius, reversibility, security, concurrency, persistence/protocol, validation weakness, and ownership—not merely file count.
11. Add or run a deterministic parse smoke for representative generated scripts.
12. Independently review all three commands for contradictions and unsupported runtime promises.

## Acceptance criteria

- All three commands use the same role/profile/thinking terminology.
- Generated scripts request only runtime-supported fields and valid Pi thinking levels.
- Model/profile selection occurs per objective or agent role, not only per phase.
- Mechanical validation and semantic review are distinct.
- Escalation is bounded, cause-aware, and reported.
- Commands do not hard-code semantic policy into the generic runtime.
- Commands warn that profile mappings are defaults subject to availability and empirical calibration.
- Read-cache reuse is conservative during changing-worktree implementation.
- Representative generated scripts parse and satisfy workflow invariants.
- Pre-existing command changes are preserved and attributed.

## Stop conditions

- Command-file ownership cannot be established.
- The implemented runtime differs materially from the Step 1 contract.
- A command example requires unsupported profile metadata or thinking behavior.
- Adaptive rules require unresolved product choices about fallback or cost limits.

## Validation evidence

- [ ] Ownership/diff baseline for each command:
- [ ] Cross-command contract review:
- [ ] Generated-script parse smoke/result:
- [ ] Valid model/thinking/profile examples checked:
- [ ] Important diff summary:
- [ ] Skipped validation and reason:
- [ ] `jj status` / ownership summary:

## Phase 4 — Documentation and acceptance

# Step 6 — Complete public documentation and deterministic acceptance

## Objective ID

`step-6-docs-acceptance`

## Description

Align README, ambient workflow types, tool prompt guidance, tests, artifacts, dashboard behavior, and command examples; then run package-local and repository-wide deterministic acceptance checks.

## Dependencies

- Steps 2–5 complete.
- All phase-level repairs resolved.
- No unresolved artifact/loop compatibility issue.

## Parallelization and edit-safety

Documentation consistency review, test-gap analysis, and semantic audit may parallelize after production edits stop. Final fixes and validation are serialized. Do not run tests concurrently if they share workflow artifact or loop-store locations without isolated temporary roots.

## Inputs / files to read

- Every changed file from Steps 1–5
- `packages/workflows/README.md`
- `packages/workflows/types/workflow.d.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/package.json`
- `TESTING.md`
- Root `package.json`

## Outputs / files to change

- `packages/workflows/README.md`
- `packages/workflows/types/workflow.d.ts`
- `packages/workflows/src/workflow-tool.ts` prompt guidelines
- Missing deterministic tests under `packages/workflows/tests/`
- Root/package scripts or testing docs only if required to expose an existing promised workflows gate, and only after ownership review
- Decision record status and this plan’s evidence/status fields if project convention permits plan updates during execution

## Decision context

The package README currently says `model` is guidance and documents verify-mode Bash mutability and stale read-cache behavior. Ambient types lack thinking/profile options. Root testing guidance names workflows scripts that may not exist in the current root package scripts, so package-local `npm test` remains the authoritative workflow gate unless script ownership is explicitly resolved.

## Recommendation

Document exact requested/effective semantics, fallback behavior, mode limitations, profile ownership, cache caveats, loop parity, and examples. Use fake agents/dummy model for deterministic coverage. Treat real GPT calls as optional canaries only.

## Execution steps

1. Update README direct-agent and durable-loop examples.
2. Update ambient types and comments to match runtime exactly.
3. Update workflow tool prompt guidelines so generated scripts know when and how to request profiles/model/thinking.
4. Verify dashboard/artifact documentation distinguishes requested and effective settings.
5. Add any missing unit/SDK integration tests using fake sessions or dummy model.
6. Run targeted tests while repairing failures.
7. Run `cd packages/workflows && npm test`.
8. Run `bun run typecheck` and `bun run test`; attribute unrelated failures rather than editing unrelated packages.
9. Run generated-artifact hygiene and inspect `jj status`/diff.
10. Have an independent Luna/high semantic reviewer inspect the final runtime/command contract for silent fallback, misleading telemetry, stale-cache hazards, and escalation contradictions.
11. Produce the final phase report with actual settings used by validation/review agents when available.

## Acceptance criteria

- Runtime, ambient types, README, tool guidance, and all three commands agree.
- Direct and loop execution settings are enforced and observable.
- Deterministic tests cover success, invalid/unavailable requests, inheritance, unsupported thinking, cache identity, durable hashing/resume, and dashboard provenance.
- No required test uses a live model.
- Workflows package test/build passes.
- Root typecheck/test pass or unrelated failures are precisely documented and accepted by the user.
- No generated `.pi`, `.pdw`, artifact, or test fixture noise is included.
- Independent semantic review reports no unresolved critical/high issue.

## Stop conditions

- Package-local tests fail after the bounded repair loop.
- README or command promises cannot be implemented by the runtime.
- Root failures appear caused by this change and cannot be repaired within scope.
- Real-provider behavior becomes necessary for correctness rather than an optional canary.
- Unrelated worktree changes cannot be separated for phase commit.

## Validation evidence

- [ ] Targeted test commands/results:
- [ ] `cd packages/workflows && npm test` result:
- [ ] `bun run typecheck` result:
- [ ] `bun run test` result:
- [ ] `bash scripts/check-generated-artifacts.sh` result:
- [ ] Independent semantic review result:
- [ ] Skipped real-model canary and reason:
- [ ] Final `jj status` / ownership summary:
- [ ] Known risks/deferrals:

## Suggested implementation order summary

1. Freeze the generic execution request/resolution/provenance contract and fallback semantics.
2. Enforce direct-agent model and thinking selection through actual Pi subagent sessions.
3. Make requested/effective settings observable and cache-safe.
4. Extend the same contract to durable-loop actions and resume identity.
5. Update the three implementation-plan commands to classify roles/risks and choose bounded adaptive profiles.
6. Align docs/types/tool guidance, close deterministic test gaps, and run package/root acceptance.

Do not reorder command changes ahead of runtime support: command examples must never promise options that remain prompt-only or unsupported.

## Agent prompt for phased execution

Implement `docs/plans/adaptive-workflow-model-orchestration-plan.md` one phase at a time using `/workflow-implement-plan`. For each phase, first extract only that phase’s objectives and inspect current Jujutsu ownership. Use read-only Sol scouting for focused context, Terra for routine implementation/mechanical validation, and Luna for high-risk implementation or independent semantic review according to the plan’s configurable profiles. Keep file-changing work sequential, split mechanical validation from semantic review, run one bounded repair loop, and return a structured phase report. Workflow subagents must not commit. Stop on unclear ownership, unsupported Pi model resolution, schema/resume ambiguity, external failures, or repeated validation failure. After validation, the primary orchestrator must commit only the phase’s explicit filesets before continuing.

## Agent prompt for dynamic workflow execution

Convert this plan with `/workflow-from-plan` into one workflow per phase. Start each workflow with a structured manifest-extraction agent. Parallelize only read-only research and independent review. Execute current-phase objectives in dependency order. Every direct agent should declare a unique label, `mode`, `executionProfile`, and the model/thinking request resolved from the command-layer profile mapping; use `reuse: "off"` unless inputs are demonstrably immutable. Use separate test-validation and semantic-review agents. Record requested/effective execution settings and selection/escalation rationale in the phase report. Permit one ordinary repair and one explicitly justified stronger-model repair, then stop. Never commit inside the workflow.

## Non-goals

- Learning an optimal model policy automatically from historical runs.
- Guaranteeing a universal quality ranking among Sol, Terra, and Luna without benchmarks.
- Automatically minimizing dollar cost at the expense of review/implementation correctness.
- Persisting chain-of-thought or hidden reasoning content.
- Replacing Pi’s model registry, provider configuration, authentication, or thinking-level maps.
- Making Bash-backed verification a hard read-only sandbox.
- Adding worktree isolation, approval dashboards, parallel durable actions, or PAM orchestration.
- Refactoring unrelated workflow UI/runtime code.
- Resolving or committing unrelated current-worktree changes.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Model string resolves ambiguously or lacks auth | Agent runs on wrong model or fails late | Use Pi resolver plus availability check; record provider/id; fail explicit requests clearly |
| Unsupported thinking level is silently clamped | Misleading quality/cost assumptions | Validate against Pi capability mapping; record requested/effective values; no silent clamp |
| Runtime hard-codes command semantics | Generic package becomes brittle | Keep profiles declarative/configurable; commands own task classification |
| Parent metadata displayed as subagent reality | False observability | Resolve before events or update with an explicit resolution event; test overrides |
| Cache reuses stale repository research | Incorrect implementation context | Default implementation scouting to reuse off; require context fingerprint/immutability for reuse |
| New settings omitted from durable action hash | Wrong result reused after escalation | Include execution request/effective identity in hash and resume tests |
| Persisted loop compatibility breaks | Existing workflows cannot resume safely | Define version/backward-compat behavior in Phase 0; test legacy records |
| Verify agent mutates files via Bash | Validation contaminates implementation | Document mode limitation, prompt explicitly, inspect diff before/after validation |
| Escalation retries external failures | Wasted cost and no progress | Classify failure cause; only semantic ambiguity/quality failures escalate |
| Approximate budget causes silent downgrade | Correctness regression | No automatic quality downgrade in this milestone; gather telemetry first |
| Real-model tests are flaky/costly | Unreliable gate | Fake-agent/dummy-model deterministic tests; canaries optional |
| Pre-existing command edits are overwritten | User work lost | Path ownership inspection, exact edits, explicit filesets, hard stop if unclear |
| Root tests omit workflows package | False green result | Require `cd packages/workflows && npm test` independently of root gate |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Direct agents enforce requested model | Fake-session assertion of resolved model passed to `createAgentSession` | pending |
| Direct agents enforce requested thinking level | Fake-session assertion plus invalid/unsupported-level tests | pending |
| Legacy calls inherit parent/default settings | Regression tests | pending |
| Explicit resolution failures are actionable and not silently downgraded | Unknown/unavailable/auth/fallback tests | pending |
| Runtime remains semantically generic | Decision record and review of profile resolution | pending |
| Requested/effective settings are distinguishable | Event/artifact/dashboard tests | pending |
| Cache identity includes effective model/thinking | Cache collision/differentiation tests | pending |
| Scouting reuse remains conservative | Command guidance and README caveat | pending |
| Durable loop actions have setting parity | Loop runtime/type tests | pending |
| Changed loop settings change action identity | Hash/resume tests | pending |
| Incomplete write safety remains intact | Existing and new loop tests | pending |
| Mechanical validation and semantic review are separate | Command schemas/examples and phase workflow review | pending |
| Objective-level adaptive profiles are documented | All three command files agree | pending |
| Escalation is bounded and cause-aware | Command guidance and representative workflow parse/test | pending |
| Ambient types and README match runtime | Independent documentation review | pending |
| Package deterministic gate passes | `cd packages/workflows && npm test` | pending |
| Repository-wide checks pass or are attributed | `bun run typecheck`, `bun run test` | pending |
| Generated artifact hygiene passes | `bash scripts/check-generated-artifacts.sh` and `jj status` | pending |
| Unrelated worktree changes remain untouched | Path-scoped diff and explicit fileset reports | pending |
