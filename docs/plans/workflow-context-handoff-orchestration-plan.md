---
plan: Workflow context handoff and context-efficient orchestration
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic packet/schema/runtime/loop tests, generated-workflow parse fixtures, package workflow gate, independent semantic review,
optional real-provider comparison, root typecheck/test, and artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan follows—and must not overlap with—the in-progress `docs/plans/adaptive-workflow-model-orchestration-plan.md`. It introduces optional, bounded,
typed, provenance-aware context handoff between sequential `pi-dynamic-workflows` subagents. The purpose is to reduce avoidable rediscovery, repeated
model turns, and duplicated mechanical validation while preserving fresh-file checks, independent review/test boundaries, and the consumer agent’s
separately resolved execution authority. It assumes the preceding adaptive-execution plan has completed all phase commits, including effective
model/thinking/tool-surface enforcement and direct/durable provenance.

> **Claim to prove:** A workflow can pass the smallest sufficient, validated context packet from a completed producer to a sequential consumer, with
explicit byte limits, artifact provenance, freshness state, cache/action identity, and no authority expansion—reducing deterministic proxies for
duplicated discovery and prompt input without weakening correctness, freshness, test independence, review independence, or durable-loop resume safety.

## Before starting

Read these completely before editing:

1. `AGENTS.md`
2. `TESTING.md`
3. `.pi/skills/pi-extensions-testing/SKILL.md`
4. `packages/workflows/AGENTS.md`
5. `packages/workflows/README.md`
6. `docs/plans/adaptive-workflow-model-orchestration-plan.md`
7. `docs/decisions/adaptive-workflow-execution-contract.md`
8. `packages/workflows/docs/plans/durable-agent-artifacts.md`
9. `packages/workflows/types/workflow.d.ts`
10. `packages/workflows/src/workflow.ts`
11. `packages/workflows/src/agent.ts`
12. `packages/workflows/src/artifacts.ts`
13. `packages/workflows/src/loop.ts`
14. `packages/workflows/src/loop-types.ts`
15. `packages/workflows/src/loop-store.ts`
16. `packages/workflows/src/schema.ts`
17. `packages/workflows/src/stable-json.ts`
18. `packages/workflows/src/workflow-tool.ts`
19. `packages/workflows/src/display.ts`
20. `packages/workflows/src/run-registry.ts`
21. `packages/workflows/src/dashboard-server.ts`
22. `packages/workflows/tests/workflow-runtime.test.ts`
23. `packages/workflows/tests/artifacts-store.test.ts`
24. `packages/workflows/tests/loop-runtime.test.ts`
25. `packages/workflows/tests/loop-store.test.ts`
26. `packages/workflows/tests/loop-schema.test.ts`
27. `packages/workflows/tests/workflow-tool.test.ts`
28. `packages/workflows/tests/workflow-display.test.ts`
29. `packages/workflows/tests/dashboard-server.test.ts`
30. `commands/implementation-plan.md`
31. `commands/workflow-implement-plan.md`
32. `commands/workflow-from-plan.md`
33. Pi SDK documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
34. Pi extensions documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
35. The package-resolved Pi SDK `agent-session`, `resource-loader`, and structured-output implementation/types when injection or session behavior must be
proved.

Before touching a target path, use `jj_dashboard({view:"current"})`, `jj_changes({mode:"ownership"})`, and a path-scoped diff. Verify the preceding
adaptive-execution plan is complete, its phase commits are present, its public types/docs/tests are authoritative, and no active worktree changes belong
to it or another session. This new plan writes a new document now only; its implementation must begin later from a fresh, ownership-safe working change.

## Scope and ownership boundaries

In scope:

- A generic `WorkflowContextPacket` v1 schema containing conclusions and evidence, never hidden reasoning.
- An explicit, optional context-reference interface for direct agents and durable-loop agent actions.
- A command-level ContextPacket v0 experiment before runtime automation.
- Consumer-specific generic field projections, exact byte budgets, deterministic ordering, required/optional source semantics, and failure modes.
- Current-workflow-run context sources backed by completed direct-agent artifacts and completed loop action results.
- Runtime-owned provenance, digests, injection metadata, freshness status, cache/action identity, artifact records, dashboard/display summaries, and
phase reports.
- Safe relative-path validation and optional digest-based file freshness verification.
- `mustRefresh` instructions that make downstream file rereads explicit without pretending the runtime can prove semantic compliance.
- Direct-agent and durable-loop parity, including pre-start failure ordering and persisted-loop resume compatibility.
- Command guidance for optional handoff, independent test/review boundaries, validation-evidence reuse, and bounded performance measurement.
- Deterministic fake-agent/fake-artifact/fake-loop/SDK tests plus an opt-in real-provider comparison that is never a required gate.

Out of scope:

- Changing or reopening the active adaptive-execution plan’s committed behavior except for a clearly approved compatibility fix discovered after its
completion.
- Automatically passing all prior outputs, all artifacts, all conversation history, or all tool results to every consumer.
- Arbitrary filesystem reads or arbitrary cross-workflow/cross-run artifact references from workflow scripts.
- Context sources outside the current workflow run in v1; cross-run reuse is a later explicit design.
- Prompt-text inference of which context a task “probably” needs.
- Context changing a consumer’s model, thinking level, mode, tool allowlist, working directory, write scope, Jujutsu authority, user approval state, or
agent role.
- Skill filtering, capability grants, sandboxing, worktree isolation, nested workflow recursion, parallel durable-loop actions, or PAM integration.
- Replacing the existing artifact/reuse model with a general knowledge base.
- Global session indexing or `session_query` optimization; that work belongs to its separate session/package effort.
- `literature_source`, `workspace_check`, Bash child-process, or other owner-package performance work beyond recording bounded validation evidence once.
- A required live-model performance gate, hidden-reasoning persistence, provider benchmarking, or automatic model optimization.

## Confirmed implementation decisions

1. **Sequencing is strict.** This plan begins only after `adaptive-workflow-model-orchestration-plan.md` is complete, committed by phase, and its actual
public/runtime contract is re-read. If its final interface differs from assumptions here, stop and amend this plan before implementation.
2. **Context handoff is opt-in.** No agent receives producer context unless the workflow explicitly declares it. Omitted `context` preserves current
fresh-agent behavior.
3. **V0 precedes automation.** First establish a command-generated manual ContextPacket convention and deterministic experiment. Do not build
artifact-native automatic injection until the v0 contract and evidence pass an independent checkpoint.
4. **Use one generic producer identity.** Context references use a stable `producerKey`, not a role-specific `fromAgent` or `fromAction` field, so direct
agents and durable actions share one external seam. A reference is valid only if exactly one eligible completed source matches that key; ambiguity fails
loudly.
5. **V1 source scope is current-run only.** A direct consumer may resolve a completed producer from the current workflow run. A resumed durable action
may resolve prior completed actions persisted in its own loop store. Cross-run/cross-workflow references are deferred.
6. **Packets are typed evidence, not authority.** `WorkflowContextPacket` v1 contains objective, summary, decisions, constraints, file references,
validation evidence, questions, stop conditions, and refresh requirements. It contains no hidden reasoning, policy overrides, executable code,
credentials, or tool instructions.
7. **Projection is generic; recipes own semantics.** The runtime exposes a stable set of packet fields. Commands map consumers such as implementation,
mechanical validation, semantic review, and repair to field selections. The runtime does not hard-code role names or infer which fields a prompt needs.
8. **The public context interface remains narrow.** The proposed direct and durable action options are:

   ```ts
   interface WorkflowContextRef {
     producerKey: string;
     required?: boolean;
     fields?: WorkflowContextField[];
     freshness?: "allow-unverified" | "require-current";
   }

   interface WorkflowAgentOptions {
     // existing execution options
     context?: WorkflowContextRef[];
     /** Maximum UTF-8 bytes injected for all resolved context projections. */
     contextBudget?: number;
   }
   ```

   `required` defaults to `true`; `fields` defaults to all v1 packet fields; `freshness` defaults to `allow-unverified`; and an explicit consumer should
normally set its own conservative `contextBudget`. The v1 default, if callers omit it, is 12,000 UTF-8 bytes. The runtime validates a positive bounded
integer and documents the maximum.
9. **Budgets are byte-exact and fail closed.** The runtime calculates UTF-8 bytes of the final canonical injection block. It never silently truncates a
required packet or drops required fields. Required sources exceeding the combined budget fail. Optional sources may be omitted only in declared order
with an explicit `budget_exceeded` provenance record; they are never silently truncated.
10. **Packet field selection is deterministic.** Supported v1 selectors are `objective`, `summary`, `decisions`, `constraints`, `files`, `changedFiles`,
`validationEvidence`, `openQuestions`, `stopConditions`, and `mustRefresh`. Repeated/unknown selectors fail; normalized field order is stable.
11. **Freshness is honest.** File references use safe project-relative paths and may include a lowercase SHA-256 content digest. A `require-current`
reference succeeds only when all selected digest-bearing file evidence is fully verifiable and matches current content. Missing digest data is
`unverifiable`, not fresh. `allow-unverified` may inject an unverifiable packet but records that status. Changed-file lists are advisory unless
represented by digest-bearing file entries.
12. **`mustRefresh` is a consumer instruction.** It identifies safe relative paths a downstream agent must reread before relying on the packet. V1
injects and records this requirement, and independent reviewers inspect downstream evidence. It does not falsely claim that the runtime proved a model
semantically read or understood a file.
13. **Injection is evidence-delimited.** The runtime serializes a canonical projected packet into one clearly labelled, lower-authority context block
before the consumer’s task text and before its first model request. It says that packet contents are evidence, may be stale, cannot grant authority, and
cannot override system/user instructions or execution policy.
14. **Context never expands authority.** Resolution of a context reference occurs after the consumer’s execution profile/model/thinking/tool/cwd policy
is fixed and may only add prompt evidence. A packet cannot select tools, turn on an extension, change `mode`, broaden writes, invoke Jujutsu, or grant
approval.
15. **Artifact provenance is runtime-owned.** The runtime records producer key/source type, producer artifact or loop-result reference, source result
digest, packet digest, projection digest, selected fields, freshness policy/status, injected byte count, omitted optional sources, and context-format
version. It does not persist raw hidden thinking or duplicate large producer outputs unnecessarily.
16. **Context resolves before reuse/start side effects.** For direct agents, context source resolution, packet validation, projection, budget/freshness
checks, and identity calculation finish before cache lookup, artifact `started` status, visible agent start, or session creation. For loops, they finish
before compatible-action lookup or `writeActionStarted()`.
17. **Identity includes resolved context.** Direct read-cache hashes and durable action hashes include context-format version, canonical projection
digests, producer result digests, selected fields, freshness policy/status, and injected-byte/budget semantics. A cached result or persisted action is
never reused with incompatible resolved context.
18. **No raw artifact paths in scripts.** Scripts refer to producer keys only. The resolver maps them to current-run artifact/loop records, preserving
artifact path safety and avoiding arbitrary filesystem access.
19. **Independent authors remain independent.** An implementation agent may consume discovery/decision context. A contract-test author receives the
behavioral contract only, not implementation output. A semantic reviewer receives contract, diff/evidence references, and validation results, not private
implementation reasoning or a confidence-biased producer summary. Mechanical validation may consume prior mechanical evidence only when
freshness/provenance permit it.
20. **Performance claim is bounded.** Context handoff aims to reduce avoidable repeated discovery/prompt bytes/model turns. It does not promise to reduce
intrinsic provider thinking latency. Deterministic tests gate correctness and byte/turn proxy behavior; live timing is optional evidence.
21. **Validation evidence should be reused carefully.** A passed mechanical check may be handed to a downstream reviewer as a packet field only with its
command, status, summary, artifact reference, relevant files/revision/fingerprint, duration when available, and explicit staleness conditions. It does
not replace independent semantic review.

### WorkflowContextPacket v1

The contract decision record must freeze a strict JSON-compatible schema conceptually equivalent to:

```ts
interface WorkflowContextPacket {
  version: 1;
  objective: string;
  summary: string;
  decisions: string[];
  constraints: string[];
  files: Array<{
    path: string;
    reason: string;
    ranges?: string[];
    /** SHA-256 of current file content when freshness is to be verified. */
    digest?: string;
  }>;
  changedFiles: string[];
  validationEvidence: Array<{
    command: string;
    status: "passed" | "failed" | "skipped";
    summary: string;
    artifactRef?: string;
  }>;
  openQuestions: string[];
  stopConditions: string[];
  mustRefresh: string[];
}
```

All paths, ranges, digests, enums, arrays, maximum item counts, string lengths, and total canonical packet bytes must be validated deterministically. The
decision record owns final bounds. The runtime-owned provenance envelope is additive and separate from producer-authored packet content.

## Agent execution rules

- Implement this plan through one phase-scoped workflow per phase with `/workflow-implement-plan` after the prerequisite adaptive plan is closed.
- The primary agent/session is exclusively the orchestrator: it launches workflows, reviews phase reports, asks for approval or unresolved decisions,
performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive repository research, packet/schema edits, runtime edits, tests, validation, semantic review, failure analysis, repair loops, benchmark
execution, and synthesis happen inside workflow runs.
- The primary agent must not directly inspect or edit implementation targets after bootstrap; it may inspect Jujutsu state for commit gating and commit
explicit approved filesets.
- Execute file-changing objectives in dependency order. Do not parallelize edits to context schema/resolution, `workflow.ts`, artifact records, cache
hashing, loop persistence, ambient types, or command files.
- Parallelize only read-only source/API research, independent design review, benchmark analysis, and post-edit semantic review when edit scopes are
disjoint.
- Do not start a dependent step or phase until prerequisite acceptance criteria pass or are explicitly deferred in a decision record.
- After every step, run the narrowest deterministic validation, update decision/docs when the contract changes, record benchmark evidence without hidden
reasoning, and inspect Jujutsu status and path-scoped ownership.
- Workflow subagents must never commit, squash, rebase, describe, create a new change, provision workspaces, or mutate Jujutsu history.
- After a phase passes independent validation, the primary orchestrator reviews ownership and commits only explicit phase filesets, then starts/uses a
fresh working change before the next phase.
- A required context source that is missing, ambiguous, malformed, stale under `require-current`, oversized, or authority-expanding is a hard stop—not an
opportunity to silently pass all prior output instead.
- Stop after one ordinary repair and at most one explicitly justified semantic repair per phase. Do not retry provider/auth/infrastructure failures as
context repairs.

## Ground rule for every step and phase

For every step:

1. Read the latest target files and the completed adaptive-execution contract; do not rely on this plan’s line numbers or assumptions after the
prerequisite plan evolves.
2. Inspect `jj_dashboard({view:"current"})`, `jj_changes({mode:"ownership"})`, and path-scoped diffs before editing.
3. Add/update deterministic tests before declaring behavior complete. Use fake agents/artifact stores/loop stores for packet, provenance, cache, and
resume behavior.
4. Use the cheapest proving layer first:
   - pure schema/projection/path/freshness unit tests;
   - workflow runtime tests with injected fake agents/artifact stores;
   - loop runtime/store tests;
   - generated script parser/fixture tests;
   - optional dummy-model/SDK integration tests when actual session injection needs proof;
   - opt-in live-provider benchmark only after deterministic correctness passes.
5. Run narrow package tests first, then `cd packages/workflows && npm run build`, then `cd packages/workflows && npm test`. The root scripts currently
may not include the workflows package, so the package gate remains mandatory.
6. Do not use a live provider as a required correctness or duration gate. If an approved canary is run, record model, thinking level, active tools,
packet bytes, prompt bytes if available, turns, duration, and quality verdict—but not hidden reasoning or credentials.
7. Do not benchmark with a changed model/tool profile unless the comparison explicitly records and holds those inputs constant. Separate context-handoff
effects from provider/model effects.
8. Update README, ambient types, workflow tool guidance, command examples, and the context decision record when public or observable behavior changes.
9. The independent validator must inspect authority non-expansion, path safety, packet/schema bounds, context injection delimiters, artifact provenance,
freshness behavior, cache/action identity, direct/durable parity, independent-author boundaries, and unrelated-file preservation—not only test exits.
10. Phase reports must capture producer/consumer keys, context digests/bytes/status, required/optional omissions, `mustRefresh` handling evidence,
validation commands/results, benchmark proxies, skipped checks/reasons, risks, changed files, and Jujutsu status.
11. The primary orchestrator commits only after the report says `safeToCommit: true` and ownership review agrees. It must use explicit filesets whenever
prior changes exist.

## Forbidden shortcuts

- Do not begin while the preceding adaptive-execution plan has uncommitted, failed, ambiguous, or incompatible phase output.
- Do not inject all prior agent outputs, whole artifacts, session transcripts, or unbounded JSON into consumers.
- Do not pass hidden reasoning, raw thinking events, credentials, arbitrary tool results, or arbitrary filesystem paths as context.
- Do not use a context packet to change a consumer’s execution profile, model, thinking level, mode, tool allowlist, cwd, write scope, role, approval, or
Jujutsu authority.
- Do not add prompt-text heuristics that infer needed context or projections from task wording.
- Do not silently truncate a required packet, silently drop a required field, silently substitute a different producer, or silently fall back from stale
context to legacy discovery.
- Do not call unverifiable context fresh, or treat `changedFiles` alone as a content digest.
- Do not claim `mustRefresh` proves the consumer reread or understood a file.
- Do not permit absolute paths, `..`, symlink escapes, or cross-run raw artifact refs in packet files or context references.
- Do not let an optional context reference silently affect cache/action identity without recording whether it was injected or omitted.
- Do not add a role-specific runtime projection such as `implementationContext`; commands own role-to-field recipes.
- Do not use implementation output to author supposedly independent contract tests, or confidence-biased summaries to replace semantic review.
- Do not reuse mechanical validation evidence after changed files or declared freshness inputs invalidate it.
- Do not let direct context support land while durable actions silently ignore the same declared contract.
- Do not permit a resolution failure to create a started durable write action.
- Do not treat a live-model timing result as a deterministic acceptance gate.
- Do not solve `session_query`, literature download, arbitrary Bash, workspace-check child command, or global provider performance in this package/plan.
- Do not let workflow subagents commit or collapse all steps into one unreviewable run.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-context-contract-baseline` | pending | Adaptive plan complete | Read-only research only; contract/schema writes serialized | Decision record, pure context schema/projection module, tests | Frozen packet/reference/budget/freshness/authority contract and deterministic baseline |
| 2 | `step-2-manual-context-v0-experiment` | pending | Step 1 | Benchmark analysis only; command writes serialized | Three command files, workflow fixtures, deterministic experiment tests | ContextPacket v0, consumer projection matrix, benchmark evidence |
| 3 | `step-3-direct-context-runtime` | pending | Step 2 checkpoint | no | Direct runtime, prompt assembly, artifact store, types, tests | Direct context refs, bounded injection, provenance, cache safety |
| 4 | `step-4-durable-context-parity` | pending | Step 3 | no | Loop types/runtime/store, artifacts/display/dashboard, tests | Durable context refs, resume/hash safety, direct/durable parity |
| 5 | `step-5-command-context-integration` | pending | Steps 3–4 | Read-only review only; command writes serialized | Three command files and generated script fixtures | First-class context recipes, authority/independence rules, phase reports |
| 6 | `step-6-context-docs-acceptance` | pending | Steps 1–5 | Docs/test analysis only; fixes serialized | README, ambient types, tool guidance, tests, decision record | Public documentation, deterministic acceptance, optional benchmark closure |

## Phase execution groups

Each phase workflow implements its listed step(s), invokes an independent validation agent, uses a bounded repair loop only after an actionable failure, and returns a structured phase report. The primary orchestrator reviews ownership and performs the Jujutsu commit before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and baseline | Step 1 | Freeze generic packet/reference/freshness/authority semantics and deterministic measurement | Prerequisite plan closed; contract/schema tests and independent design review pass | `workflows: define context handoff contract` |
| Phase 1 — Manual protocol experiment | Step 2 | Teach commands bounded ContextPacket v0 and measure it before automation | Generated fixture and deterministic proxy benchmark pass; no authority/independence leak | `commands: add bounded workflow context protocol` |
| Phase 2 — Direct runtime handoff | Step 3 | Add artifact-backed context resolution, projection, bounded injection, provenance, and direct-cache identity | Direct runtime/artifact/cache tests and independent session/authority review pass | `workflows: add direct context handoff` |
| Phase 3 — Durable parity and observability | Step 4 | Extend the contract to loop actions, persistence, resume, artifacts, and dashboard | Loop hash/resume/order tests and direct/durable parity review pass | `workflows: persist durable context handoff` |
| Phase 4 — Command integration | Step 5 | Convert ContextPacket v0 recipes to first-class refs and protect independent roles | Cross-command review and representative generated scripts parse/run with fake agents | `commands: use workflow context handoff` |
| Phase 5 — Documentation and acceptance | Step 6 | Close public docs/types/tool guidance, deterministic tests, and optional benchmark evidence | Package gate, root checks, hygiene, and semantic review pass or skips are justified | `workflows: document context handoff` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `workflow_context_handoff`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with implementation agent(s), an independent validation agent, bounded repair when necessary, a
structured phase report, and a primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-context-contract-baseline`
  - Phase 1: `step-2-manual-context-v0-experiment`
  - Phase 2: `step-3-direct-context-runtime`
  - Phase 3: `step-4-durable-context-parity`
  - Phase 4: `step-5-command-context-integration`
  - Phase 5: `step-6-context-docs-acceptance`
- `parallel-safe-work`:
  - Read-only inventories of packet/artifact/runtime/loop/command touchpoints.
  - Independent review of Pi session prompt injection, artifact safety, cache behavior, and durable-store behavior.
  - Deterministic benchmark analysis after a fixed fixture/run has completed.
  - Documentation consistency review after production edits stop.
- `parallel-unsafe-work`:
  - Packet schema, projection normalization, byte-budget, freshness, and authority contract changes.
  - Direct runtime context resolution, prompt construction, artifact schema, cache hashing, and start-event ordering.
  - Loop action/hash/store/resume changes.
  - Concurrent edits to command files.
  - Repair edits while independent validation is still running.
- `global-validation`:
  - targeted `tsx --test` context packet/runtime/loop tests
  - `cd packages/workflows && npm run build`
  - `cd packages/workflows && npm test`
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
  - path-scoped Jujutsu ownership/diff review
- `global-stop-conditions`:
  - The adaptive-execution prerequisite is not complete/committed or its public contract is unstable.
  - Context source identity, byte budget, packet fields, freshness semantics, or authority boundary cannot be made explicit and deterministic.
  - Current-run artifact/loop sources cannot be resolved safely without arbitrary filesystem exposure.
  - Required context cannot be included in direct cache or durable action identity before reuse/start behavior.
  - Durable resume compatibility or incomplete-write safety becomes ambiguous.
  - Manual v0 reveals an authority/independence regression or no credible deterministic correctness path.
  - Command-file ownership cannot be isolated.
  - Validation fails after one ordinary and one explicitly justified semantic repair.
  - Scope expands into cross-run knowledge storage, automatic context inference, provider optimization, session indexing, or workspace isolation without
approval.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-context-contract-baseline` | 1 | Phase 0 | Adaptive plan closure | Active plan/docs, artifact/runtime/loop sources, types, tests, command docs | Context decision record, pure schema/projection module, focused tests | Unit/schema/projection/path/freshness tests; package build; design review | research only | Prerequisite unstable or contract cannot be deterministic |
| `step-2-manual-context-v0-experiment` | 2 | Phase 1 | Step 1 | Command files, packet module, workflow parser/runtime tests | Three command files, generated workflow fixtures, benchmark/proxy tests | Fixture parse/run, prompt/projection/authority tests, optional canary protocol | benchmark analysis only | Packet leaks authority/independence or v0 cannot stay bounded |
| `step-3-direct-context-runtime` | 3 | Phase 2 | Step 2 checkpoint | `workflow.ts`, `agent.ts`, `artifacts.ts`, `stable-json.ts`, types, direct tests | Context resolver, direct runtime, prompt assembly, artifact records, cache identity, types/tests | Direct runtime/artifact/cache/session tests; package build | no | Source/projection/injection/cache semantics cannot be proved |
| `step-4-durable-context-parity` | 4 | Phase 3 | Step 3 | Loop types/runtime/store, artifacts/display/dashboard, loop tests | Loop context resolver wiring, persisted identity/provenance, display/dashboard/types/tests | Loop runtime/store/schema/resume/parity tests | no | Resume/hash/order/incomplete-write behavior is ambiguous |
| `step-5-command-context-integration` | 5 | Phase 4 | Steps 3–4 | Three commands, README/types, context decision record | Three command files and representative generated-workflow fixtures | Independent command review; parser/runtime fake-agent smoke | review only | Commands promise unsupported handoff or violate independence |
| `step-6-context-docs-acceptance` | 6 | Phase 5 | Steps 1–5 | All changed files, README, types, testing docs | README/types/tool guidance/decision status/missing tests | Package gate, root checks, hygiene, optional canary evidence | analysis only | Docs/runtime disagree or caused failures remain unresolved |

### Workflow conversion notes

- The initial manifest-extraction subagent reads this plan and returns only the current phase’s objectives, dependencies, edit scopes, packet/authority
risks, validation commands, and stop conditions.
- `/workflow-implement-plan` must refuse Phase 0 until it verifies the adaptive-execution plan’s final phase report/commits and a safe fresh working
state.
- Run one workflow per listed phase. Never combine command-v0, direct-runtime, loop persistence, and final acceptance changes into one implementation
run.
- Use `parallel(...)` for read-only source/API inventories, independent schema/security reviews, and post-edit benchmark analysis only. File-changing
objectives remain sequential.
- Phase 0 writes the context contract/schema before Phase 1 writes commands. Phase 2 writes direct runtime before Phase 3 writes loop parity. Phase 4
modifies commands only after direct/durable runtime support exists.
- The Phase 1 workflow must generate a compact v0 packet from a structured producer, explicitly project fields for each consumer, and compare it with a
no-handoff fixture. It must not inline all prior outputs or invoke real providers by default.
- The Phase 2 validator must inspect source completion, ambiguous key behavior, packet validation, field ordering, exact byte budget, optional omission,
freshness, injection delimiters, authority non-expansion, artifact refs, direct cache identity, and start ordering.
- The Phase 3 validator must inspect current-run/loop source resolution, action hash identity, legacy records, pre-start resolution failure, post-start
write interruption, persisted provenance, and direct/durable metamorphic parity.
- The Phase 4 validator must compare all command docs/examples with the actual ambient/runtime interface and reject generated scripts that expose
implementation output to independent tests/reviews or assume automatic context.
- Repair only localized deterministic defects. Stop for missing/stale required sources, contract ambiguity, authority leaks, artifact path-safety
defects, cache/resume uncertainty, command ownership uncertainty, or repeated validation failure.
- Final synthesis checks deterministic behavior, performance proxies, optional canary evidence, docs, current Jujutsu state, artifact hygiene, and all
intentional deferrals.
- Workflow subagents never commit. The primary orchestrator commits only explicit phase filesets after a successful phase report.
- Resulting workflows write approved phase files. `--dry-run` and `--review-only` outputs may produce a v0 packet/benchmark proposal but must not mutate
package or command files.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- `approval-policy`: require approval before Phase 1 command edits, Phase 2 runtime changes, any optional live-provider comparison, and every scope
expansion beyond current-run context sources
- `fresh-session-execution`: use a fresh session for each phase and a separate fresh validation session; do not let validation inherit implementation
reasoning
- `phase-checkpoints`: checkpoint after the adaptive-plan prerequisite confirmation, every phase report, each phase-level Jujutsu commit, the v0
experiment evidence, and the direct/durable context compatibility decision
- `phase-commit-policy`: primary orchestrator only; explicit filesets; never include active-plan, unrelated workflow, command, or generated artifact
changes
- `max-iterations`: one implementation attempt, one ordinary repair, and at most one stronger semantic repair per phase
- `checkpoint-guidance`: persist objective status, packet/version decisions, producer/consumer keys, selected fields, bytes, freshness/provenance,
cache/action identity evidence, test/benchmark outcomes, changed files, ownership, and stop reason

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-context-contract-baseline` | `packages/workflows/src/workflow.ts:1-430`, `src/artifacts.ts:1-620`, `src/loop.ts`, `src/loop-types.ts`, `src/loop-store.ts:160-380`, `types/workflow.d.ts` | Active plan, durable artifacts plan, commands, tests | Packet/schema/projection/path/freshness unit tests and build | Adaptive prerequisite or contract ambiguity |
| `step-2-manual-context-v0-experiment` | `commands/implementation-plan.md`, `commands/workflow-implement-plan.md`, `commands/workflow-from-plan.md`, context schema module | Workflow runtime/parser tests, testing skill | Generated script parse/run fixture; deterministic proxy benchmark | V0 is unbounded, leaks authority, or compromises independence |
| `step-3-direct-context-runtime` | `src/workflow.ts:170-430`, `src/agent.ts`, `src/artifacts.ts:240-620`, `src/stable-json.ts`, `types/workflow.d.ts` | `src/workflow-tool.ts`, display/registry/dashboard, direct tests | Direct runtime/artifact/cache/session tests and build | Resolver/injection/cache path is unsafe or ambiguous |
| `step-4-durable-context-parity` | `src/loop-types.ts`, `src/loop.ts:100-280`, `src/loop-store.ts:160-380`, context resolver | Artifact/display/dashboard/types and all loop tests | Loop store/runtime/schema/parity/resume tests | Hash/resume/start-order/write safety ambiguity |
| `step-5-command-context-integration` | Three command files, README/types/context decision | Generated fixtures and parser/runtime tests | Cross-command semantic review and fake-agent script smoke | Unsupported field, authority leak, or ownership conflict |
| `step-6-context-docs-acceptance` | All changed sources/tests, README/types/tool guidance, TESTING.md | Root/package manifests and decision record | Package gate, root checks, hygiene, optional canary | Docs/runtime disagreement or unresolved caused failure |

## Phase 0 — Context contract and deterministic baseline

# Step 1 — Define the context handoff contract and baseline seam

## Objective ID

`step-1-context-contract-baseline`

## Description

Confirm the active adaptive-execution plan is safely complete, then freeze the generic ContextPacket v1, reference, projection, byte-budget, freshness,
provenance, authority, and identity contracts. Introduce only pure validation/canonicalization primitives and deterministic baselines; do not yet inject
context into runtime sessions or update command behavior.

## Dependencies

- All phases/commits of `docs/plans/adaptive-workflow-model-orchestration-plan.md` are complete and its final public contract is stable.
- Current workflow artifacts and durable loops remain readable under their existing compatibility contract.
- Existing artifact path safety and stable JSON hashing are understood.

## Parallelization and edit-safety

Read-only research may parallelize across direct runtime/artifacts, loop persistence, Pi session injection, commands, and test seams. The decision
record, pure packet module, exported types, and baseline fixtures are one serialized contract write. Do not edit commands, direct session construction,
loop execution, dashboard, or cache behavior in this step.

## Inputs / files to read

- The complete active adaptive plan and its phase reports/commits.
- `docs/decisions/adaptive-workflow-execution-contract.md`.
- `packages/workflows/docs/plans/durable-agent-artifacts.md`.
- `packages/workflows/src/workflow.ts`, `artifacts.ts`, `loop.ts`, `loop-types.ts`, `loop-store.ts`, `schema.ts`, and `stable-json.ts`.
- Ambient types and artifact/runtime/loop tests.
- All three command files.
- Pi SDK session/message/resource documentation necessary to decide how an injected context block is represented.

## Outputs / files to change

- `docs/decisions/workflow-context-handoff-contract.md`.
- A focused pure module such as `packages/workflows/src/context-packet.ts`.
- `packages/workflows/src/index.ts` only for intentional public type exports.
- `packages/workflows/tests/context-packet.test.ts`.
- Focused fixtures under `packages/workflows/tests/fixtures/` if they improve parser/schema coverage.
- `packages/workflows/types/workflow.d.ts` only for stable type declarations explicitly accepted in the decision record; do not expose runtime behavior
that does not exist yet.

## Decision context

Direct agents already persist prompts/results in current-run artifacts, and loop actions persist results in loop stores. Scripts can manually inline one
agent’s structured output into another prompt, but that is token-inefficient, weakly typed, lacks freshness/provenance, and cannot safely drive
cache/resume identity. The active plan fixes execution authority but does not create a context seam.

## Recommendation

Define a deep `context-packet` module with a small external interface and substantial hidden behavior. It owns strict packet validation, safe relative
paths, digest normalization, canonical field projection, exact UTF-8 sizing, context-envelope construction, and deterministic hashes. Keep
producer/consumer role recipes in commands, not this module. Freeze v1 as current-run only and byte-budgeted; defer cross-run artifact references,
arbitrary projections, and automatic discovery.

## Execution steps

1. Verify the active adaptive plan’s phase closure, public types, artifact format, direct cache identity, loop action hash behavior, and ownership state.
Stop if not complete.
2. Write the context decision record, including v1 schema, public `producerKey` reference interface, source scope, field selectors, byte-budget
semantics, optional-source behavior, freshness statuses, error taxonomy, injection boundary, authority invariant, cache/action identity, and durable
compatibility rules.
3. Define stable errors such as `context_source_missing`, `context_source_not_completed`, `context_source_ambiguous`, `context_packet_invalid`,
`context_projection_invalid`, `context_budget_exceeded`, `context_freshness_unverifiable`, `context_stale`, and `context_source_not_resumable`.
4. Implement pure packet parsing/validation with strict array/string/path/digest bounds and no arbitrary filesystem reads.
5. Implement deterministic generic projection by selector, canonical serialization, UTF-8 byte measurement, source/projection digest calculation, and
envelope metadata construction.
6. Implement digest-verification helper seams against injected safe filesystem adapters; do not wire them into runtime yet.
7. Add deterministic fixtures for valid compact packets, invalid fields/enums, unsafe paths, duplicate/unknown selectors, malformed digest, budget
overflow, verified/stale/unverifiable freshness, and canonical-equivalence hashing.
8. Define a provider-independent benchmark record format containing producer/consumer keys, packet bytes, selected fields, repeated-discovery proxy
counts, agent-turn proxy counts, quality verdict, and explicit limitations.
9. Have an independent architectural/security reviewer inspect whether the proposed interface is deep, generic, bounded, and authority-preserving.

## Acceptance criteria

- The prerequisite adaptive plan is complete/committed and its actual interface is cited.
- A reviewed decision record defines all v1 semantics and deferrals.
- `WorkflowContextPacket` accepts conclusions/evidence but rejects hidden reasoning-like fields, unsafe paths, malformed references, and excess bounds.
- Projection is deterministic, generic, stable, and role-neutral.
- UTF-8 byte accounting and source/projection hashes are deterministic.
- Freshness distinguishes verified, stale, and unverifiable evidence honestly.
- Context cannot carry or alter execution authority in the accepted schema/interface.
- Pure tests pass without a model/provider/session.
- No runtime injection, command behavior, cache, loop, or dashboard behavior changes accidentally land in Phase 0.

## Stop conditions

- The adaptive prerequisite is incomplete, uncommitted, or semantically incompatible.
- The team cannot choose current-run-only source scope, byte unit, field selectors, or strict freshness meaning.
- The schema cannot exclude unsafe paths/authority-bearing fields without losing required evidence.
- A proposed interface requires prompt-semantic inference, arbitrary artifacts, or cross-run storage.
- Contract files cannot be isolated from unrelated changes.

## Validation evidence

- [ ] Adaptive prerequisite commit/report references:
- [ ] Context decision record path and reviewer result:
- [ ] Valid/invalid packet fixture results:
- [ ] Projection/canonical-hash tests:
- [ ] Path/digest/freshness tests:
- [ ] Byte-budget tests:
- [ ] `cd packages/workflows && npm run build`:
- [ ] Independent architectural/security review:
- [ ] Jujutsu ownership/diff summary:
- [ ] Skipped checks/reasons:

## Phase 1 — Manual ContextPacket v0 experiment

# Step 2 — Add bounded command-level context protocol and measure it

## Objective ID

`step-2-manual-context-v0-experiment`

## Description

Teach the plan-generation/conversion/execution command chain to produce and consume a compact structured ContextPacket manually, using existing
`agent(..., {schema})`, `await`, and explicit JSON projection. Demonstrate correctness and deterministic proxy improvements before runtime-owned context
references are introduced.

## Dependencies

- Step 1 contract/schema/test fixtures accepted and committed.
- Command-file ownership is established after the preceding adaptive plan’s command phase commits.
- Current workflow VM supports schema output, sequential `await`, basic JavaScript projection, and bounded artifact refs as documented.

## Parallelization and edit-safety

Read-only command reviews and benchmark analysis may parallelize. All three command files are one serialized contract write. Generated fixture changes
may proceed only after the command vocabulary is fixed. Do not alter runtime context resolution in this step.

## Inputs / files to read

- `docs/decisions/workflow-context-handoff-contract.md`.
- All three command files.
- Context packet module/fixtures from Step 1.
- `packages/workflows/src/workflow.ts`, ambient types, README, and parser/runtime tests.
- Existing artifact/reuse documentation and performance diagnostic evidence where available.

## Outputs / files to change

- `commands/implementation-plan.md`.
- `commands/workflow-implement-plan.md`.
- `commands/workflow-from-plan.md`.
- Representative v0 workflow fixtures under `packages/workflows/tests/fixtures/` or a focused docs fixture only if it is deterministic and non-generated.
- `packages/workflows/tests/context-handoff-v0.test.ts` or another focused fixture/runtime test.
- Optional decision-record evidence/status update; do not add runtime public `context` options yet.

## Decision context

Today a script can pass a producer’s return value manually, but generic generated examples stringify large prior results or cause each consumer to
rediscover the plan/repository. A manual v0 proves packet usefulness and command ergonomics without committing to artifact lookup, context injection,
cache keys, or loop persistence before evidence exists.

## Recommendation

Require commands to use context only where a concrete sequential consumer benefits. Generate one structured phase/preflight producer with a stable key,
construct consumer-specific projections explicitly, and pass one bounded evidence-delimited JSON block to the consumer prompt. Do not blanket-pass
context to every role. Tests, reviewers, and repair agents receive only the data appropriate to their independent responsibility.

## Execution steps

1. Add a ContextPacket v0 section to `implementation-plan.md`: plans declare optional producer/consumer edges, selected packet fields, byte/character
cap, freshness requirement, `mustRefresh`, authority boundary, and independence restrictions.
2. Add a compact context handoff matrix to generated workflow-ready plans, with producer key, consumer key, field selectors, budget, freshness policy,
required/optional status, and reason.
3. Update `workflow-implement-plan.md` so each phase may create one phase-context/preflight producer before sequential consumers. It must pass a
projection only when the plan declares the edge, not inject all findings by default.
4. Update `workflow-from-plan.md` to generate deterministic v0 code that awaits the producer, validates null branches, projects listed fields in a stable
order, enforces the v0 bounded size, labels the packet as evidence, and passes it only to declared consumers.
5. Define command-layer recipes:
   - implementation: objective, decisions, constraints, relevant files, stop conditions, and `mustRefresh`;
   - mechanical validation: acceptance criteria, changed files, exact validation evidence, and freshness/revision inputs;
   - semantic review: behavioral contract, diff/artifact refs, validation evidence, risks, and questions;
   - repair: concrete failures, affected files, stop conditions, and validation evidence;
   - contract-test author: behavioral contract only, never implementation findings.
6. Generate a representative fixture with a producer plus implementation/validation/review consumers. Assert that each receives only its declared
projection and that independent-test/review prompts exclude forbidden producer fields.
7. Build a deterministic fake-agent benchmark that compares a no-handoff fixture with the v0 fixture using stable proxies: repeated plan/discovery prompt
bytes, number of producer/consumer prompts, selected context bytes, declared tool/read requirements, and correctness of structured outputs.
8. Define an optional approved real-provider comparison protocol using one small representative objective, fixed model/thinking/tool surface, one
baseline and one v0 run, identical acceptance criteria, bounded timeouts, and a compact report of prompt/context bytes, model turns, tool calls,
duration, validation outcome, and review-quality verdict. It is evidence only, never a correctness gate.
9. Run the deterministic fixture/proxy benchmark. If an optional live comparison is authorized, run it only after deterministic tests pass and keep its
artifacts outside the repository.
10. Record a decision checkpoint: proceed to runtime automation only if v0 is bounded, preserves authority/independence, gives a credible deterministic
repeated-discovery or prompt-input reduction, and leaves validation quality intact. If it does not, stop and ask whether to redesign or defer the
first-class feature.
11. Have an independent command/architecture reviewer compare v0 behavior with the packet contract and inspect whether any consumer received
unnecessary producer output.

## Acceptance criteria

- The three command files agree on ContextPacket v0 vocabulary, byte/character bound, producer key, selected fields, freshness, authority, and
independence rules.
- Generated workflows create a structured producer only when a declared sequential consumer benefits; they do not inject all previous results.
- Each consumer receives a stable, bounded, clearly delimited projection containing only its declared packet fields.
- The command fixture handles producer failure/null output and budget overflow by stopping or reporting a declared fallback, never by passing unbounded
context.
- Implementation, mechanical validation, semantic review, repair, and contract-test recipes use the correct field/independence boundary.
- The deterministic benchmark demonstrates reduced duplicate prompt/discovery proxy bytes or repeated-read obligations without a structured-output or
quality regression.
- Any optional live comparison is recorded as non-gating evidence with fixed execution settings and no hidden reasoning persisted.
- Parser/runtime fixture tests and an independent command review pass.
- No runtime `context` option, artifact resolver, cache change, loop change, or dashboard behavior lands in this phase.

## Stop conditions

- Command files have unresolved pre-existing ownership or cannot be edited as one consistent contract.
- A v0 projection exceeds its declared bound, loses required evidence, or requires dynamic prompt inference to decide what to include.
- A consumer context changes execution authority or exposes implementation output to an independent test/review role.
- A benchmark can only show improvement by changing model, thinking level, tool surface, task, acceptance criteria, or provider conditions.
- A real-provider result becomes necessary to prove correctness.
- The v0 checkpoint has no credible deterministic benefit and no approved reason to continue toward automation.

## Validation evidence

- [ ] Cross-command ownership baseline:
- [ ] Context matrix and v0 recipe review:
- [ ] Generated workflow parse fixture:
- [ ] Fake-agent projection/independence assertions:
- [ ] Deterministic no-handoff versus v0 proxy benchmark:
- [ ] Optional live comparison, model/settings, and rationale:
- [ ] Independent command/architecture review:
- [ ] Important diff and Jujutsu ownership summary:
- [ ] Step-2 go/no-go decision recorded:
- [ ] Skipped checks/reasons:

## Phase 2 — Direct runtime context handoff

# Step 3 — Add artifact-backed context references for direct agents

## Objective ID

`step-3-direct-context-runtime`

## Description

Implement the first-class optional `context` and `contextBudget` interface for direct `agent()` calls. A consumer resolves only completed,
current-run producers, validates and projects their packets, checks budget/freshness, records provenance, injects a bounded evidence block before its
first request, and includes the resolved context identity in direct read-cache behavior.

## Dependencies

- Step 1 packet/reference contract and Step 2 go/no-go decision are accepted and committed.
- The active adaptive-execution runtime has complete execution resolution and effective tool-surface enforcement.
- Current artifact-store path-safety and direct-agent persistence behavior are understood and tested.
- A deterministic source registry seam can distinguish direct completed producer results without exposing arbitrary artifact paths.

## Parallelization and edit-safety

Read-only inventories of artifact records, direct runtime flow, prompt construction, cache identity, and SDK prompt-session seams may parallelize.
All production edits are serialized: packet source resolution, artifact record changes, prompt construction, direct cache hashing, and start-event
ordering are one compatibility boundary.

## Inputs / files to read

- `docs/decisions/workflow-context-handoff-contract.md` and Step 2 benchmark/decision evidence.
- `packages/workflows/src/context-packet.ts` or the final Step 1 module.
- `packages/workflows/src/workflow.ts` direct-agent lifecycle, cache hash, `createArtifactsGlobal`, and VM globals.
- `packages/workflows/src/agent.ts` prompt construction/session creation and execution-resolution integration.
- `packages/workflows/src/artifacts.ts` manifest/record/ref safety/flush methods.
- `packages/workflows/src/stable-json.ts`, `src/workflow-tool.ts`, `src/display.ts`, and `src/run-registry.ts`.
- `packages/workflows/types/workflow.d.ts`, direct runtime/artifact/tool tests, and Pi SDK session/message docs.

## Outputs / files to change

- A focused deep resolver module such as `packages/workflows/src/context-resolution.ts`.
- `packages/workflows/src/context-packet.ts` as required by the accepted contract.
- `packages/workflows/src/workflow.ts`.
- `packages/workflows/src/agent.ts`.
- `packages/workflows/src/artifacts.ts`.
- `packages/workflows/src/stable-json.ts` only if an explicit canonical digest helper belongs there.
- `packages/workflows/src/index.ts`, `packages/workflows/types/workflow.d.ts`, and `packages/workflows/src/workflow-tool.ts` only for the finalized
public surface/guidance.
- Focused tests such as `packages/workflows/tests/context-runtime.test.ts`, `context-artifacts.test.ts`, and updates to
`workflow-runtime.test.ts`, `artifacts-store.test.ts`, and `workflow-tool.test.ts`.
- The decision record for any exact public/error/compatibility wording change.

## Decision context

The current runtime can persist an agent result and expose safe `artifacts.read(...)`, but it does not know that a result is a context packet, cannot
resolve a producer by key, cannot validate freshness, and has no way to inject a packet before session prompting. Script-level JSON passing works but
duplicates prompt construction, cannot participate reliably in cache identity, and is fragile across artifacts and durable resumes.

## Recommendation

Add one deep `ContextResolver` seam, owned by `packages/workflows`, rather than exposing artifact paths or raw filesystem APIs to workflow scripts. It
accepts normalized references plus the current execution context and returns either a `ResolvedWorkflowContext` or a structured resolution error. It
hides source lookup, packet validation, generic projection, safe-digest freshness checks, byte accounting, canonical envelope construction, provenance,
and identity material. The direct agent lifecycle owns when it invokes that seam; the agent session receives only the resulting lower-authority text
block and unchanged execution options.

## Execution steps

1. Extend direct `AgentOptions`, ambient types, parser/runtime normalization, workflow tool guidance, and test fixtures with accepted `context` and
`contextBudget` shapes. Reject invalid option objects, duplicate producer keys where ambiguous, duplicate/unknown fields, invalid freshness values, and
out-of-range budgets.
2. Establish a current-run completed-source registry keyed by stable producer key. It must distinguish direct producer results, source status, source
result digest, artifact handle/ref, and ambiguity. It may not expose arbitrary artifact file paths to the VM.
3. Materialize or safely locate a canonical packet representation only after a producer completes. If a producer result is not a valid v1 packet,
context resolution fails with `context_packet_invalid`; it does not reinterpret free-form text as a packet.
4. Extend artifact records/allowed refs with runtime-owned context metadata and, if needed, a safe packet sidecar such as `context.json`. Avoid duplicate
large result storage where the validated `result.json` can be safely referenced. Preserve existing manifest readers through additive fields or an
explicit version strategy.
5. Resolve every direct consumer context in declared order before direct cache lookup, `artifactStore.startAgent`, `onAgentStart`, or
`WorkflowAgent.run`. Required missing/not-completed/ambiguous/invalid/stale/oversized sources fail without creating a started consumer artifact.
6. For each source, validate packet fields, build the generic selected-field projection, calculate canonical UTF-8 bytes, and apply optional-source
omission rules. A required context budget error is terminal; an optional one records an omission reason and is excluded from identity/injection.
7. Implement safe freshness verification using only safe cwd-relative packet file entries and injected file/digest adapters. Record `verified`, `stale`,
or `unverifiable`; enforce `require-current` exactly as frozen in Step 1.
8. Construct one canonical evidence-delimited context envelope that identifies packet version, producer key, projection/freshness status, and
`mustRefresh` paths. It must explicitly state that its contents cannot modify execution policy and may be stale/unverified when applicable.
9. Pass the envelope into the direct agent’s first prompt through an explicit `WorkflowAgent` prompt-construction input. Do not add a second hidden
session, user turn, system prompt override, or authority-bearing extension message. Preserve structured output, cancellation, and current task text.
10. Extend direct read-cache identity with context-format version, canonical injected projection digest(s), producer result digest(s), selected fields,
freshness policy/status, budget semantics, and omission metadata. Resolve this identity before cache lookup.
11. Emit requested/resolved context summaries in direct start/end events and artifact summaries without embedding packet bodies or hidden reasoning.
12. Preserve mode/model/thinking/profile/tool/cwd resolution exactly as provided by the preceding adaptive plan. Assert that context resolution cannot
change any effective execution field.
13. Add deterministic direct-runtime tests for valid projection/injection, no-context legacy behavior, missing/not-completed/ambiguous producer,
malformed packet, required/optional budget behavior, canonical field order, verified/stale/unverifiable freshness, `mustRefresh` inclusion, source
sidecar/ref safety, cache hit/miss differentiation, and failure-before-start ordering.
14. Add an SDK/fake-session assertion that the first prompt contains the one bounded evidence block and unchanged consumer task/execution surface. Do
not require a live provider.
15. Have an independent reviewer attempt prompt-injection/authority escalation through packet text, unsafe paths, stale evidence, optional omission,
and cache reuse.

## Acceptance criteria

- Direct `agent()` accepts only the documented optional `context`/`contextBudget` interface; calls without context preserve legacy behavior.
- A context ref resolves only exactly one completed current-run producer with a valid v1 packet.
- Packet field selection, ordering, UTF-8 byte measurement, required/optional behavior, and errors are deterministic.
- Required source/context/freshness/budget failures occur before cache lookup, artifact start, visible start, or session creation.
- A resolved envelope is injected once before the consumer task and explicitly cannot grant authority.
- Consumer model, thinking, mode, tool surface, cwd, write scope, and role are identical with and without equivalent context.
- Artifact records provide safe producer/result/packet/projection/freshness/byte provenance without arbitrary ref reads or duplicated hidden reasoning.
- Direct cache identity differentiates incompatible resolved context and may reuse only compatible context.
- `mustRefresh` is visible to the consumer and provenance/reviewer without a false semantic-compliance claim.
- Existing structured output, cancellation, tool-surface, cache, artifact path-safety, and no-context tests remain green.
- Focused runtime/artifact/cache/session tests, build, and independent semantic/security review pass.

## Stop conditions

- A current-run producer cannot be identified safely without exposing arbitrary artifact paths.
- Context resolution requires hidden prompt inference, implicit waiting, or dynamic authority changes.
- Byte/freshness behavior cannot be made deterministic or can silently lose required evidence.
- Artifact changes would break readers without an approved compatibility decision.
- Cache identity cannot include resolved context before lookup.
- First-prompt injection cannot remain evidence-delimited and preserve structured output/session semantics.
- Direct context behavior would require changing the adaptive execution resolver’s authority contract.

## Validation evidence

- [ ] Public option/parser/type fixture results:
- [ ] Source registry completion/ambiguity tests:
- [ ] Packet materialization/ref/path-safety tests:
- [ ] Projection/order/UTF-8 budget/optional omission tests:
- [ ] Freshness verified/stale/unverifiable tests:
- [ ] First-prompt envelope and authority non-expansion test:
- [ ] Cache identity hit/miss differentiation tests:
- [ ] Failure-before-start/cache/session-order tests:
- [ ] No-context compatibility/structured-output/cancellation regressions:
- [ ] `cd packages/workflows && npm run build`:
- [ ] Independent semantic/security review:
- [ ] Important diff and Jujutsu ownership summary:
- [ ] Skipped checks/reasons:

## Phase 3 — Durable-loop parity and observability

# Step 4 — Add durable context sources, identity, resume safety, and visibility

## Objective ID

`step-4-durable-context-parity`

## Description

Extend the same optional context-reference contract to durable-loop agent actions. A loop action can consume only safely resumable completed sources,
resolves context before compatible-action lookup or started-write persistence, includes the resolved context identity in action hashing, and records
context provenance in loop records, artifacts, display, dashboard, and final summaries.

## Dependencies

- Step 3 direct context resolver, source/provenance schema, and cache identity semantics.
- Existing durable loop action/store compatibility behavior.
- The accepted Step 1 rule that resumed loop sources must be current-loop action results or otherwise explicitly resumable; arbitrary direct-run sources
are not silently followed across runs.

## Parallelization and edit-safety

Serialized. Loop action type/normalization, context source lookup, hash identity, persistent records/results, event ordering, display metadata, and
resume behavior form one compatibility seam. Read-only inventories/reviews can fan out only before the schema is fixed.

## Inputs / files to read

- `packages/workflows/src/context-packet.ts` and `context-resolution.ts` from Steps 1–3.
- `packages/workflows/src/loop-types.ts`, `loop.ts`, and `loop-store.ts`.
- `packages/workflows/src/workflow.ts` loop callbacks and artifact handling.
- `packages/workflows/src/artifacts.ts`, `display.ts`, `run-registry.ts`, `dashboard-server.ts`, and ambient types.
- All loop runtime/store/schema/tool-mode tests and direct context tests.

## Outputs / files to change

- `packages/workflows/src/loop-types.ts`.
- `packages/workflows/src/loop.ts`.
- `packages/workflows/src/loop-store.ts`.
- Context resolver/source adapters and `workflow.ts` loop integration.
- Artifact/display/run-registry/dashboard files only where context provenance becomes observable.
- `packages/workflows/types/workflow.d.ts`.
- Loop context tests such as `packages/workflows/tests/context-loop.test.ts` plus updates to `loop-runtime.test.ts`, `loop-store.test.ts`,
`loop-schema.test.ts`, `loop-tool-modes.test.ts`, dashboard/display tests, and fixtures.
- Decision record/README for exact persisted compatibility behavior.

## Decision context

`AgentLoopAction` currently has a prompt, schema, mode, key, and opaque kind. `LoopStore.hashLoopAction()` hashes the declared action before launch;
completed actions are reused and incomplete write actions are blocked. Context must therefore resolve before compatibility checks and become a durable
effective identity, not merely be appended to a prompt after an action has been declared started.

## Recommendation

Keep `WorkflowContextRef` structurally identical for direct and durable actions. Internally use source adapters: direct completed sources are eligible
only in the current workflow run, while resumed loops resolve only completed action results persisted in the same loop store. Add a resolved-context
identity/provenance object to the effective action record rather than mutating the user route callback’s declared object. Hash declared context semantics
plus the resolved canonical identity. Old actions without context retain no-context compatibility only when their normalized legacy hash remains
identical; any ambiguous legacy/resolved mismatch stops loudly.

## Execution steps

1. Extend `AgentLoopAction` and ambient declarations with optional `context` and `contextBudget` using the same parser/normalizer/type vocabulary as
direct agents.
2. Define loop source lookup: resolve a completed result by producer key from the current loop store, or an explicitly available current-run source before
resume; reject sources that cannot be safely reconstructed on resume with `context_source_not_resumable`.
3. Resolve packet/projection/budget/freshness through the shared resolver before `getCompatibleActionRecord`, `hashLoopAction`,
`writeActionStarted`, and `agentRunner.run`.
4. Introduce an internal resolved-action identity that stores context format, producer result digest, projection digest, selected fields, freshness
policy/status, bytes, and omission metadata. Do not mutate callbacks or expose runtime-only fields to workflow scripts.
5. Update `hashLoopAction` and action/store records so incompatible context cannot reuse a completed result. Preserve clear conflicts when an action key
is reused with a different context or execution setting.
6. Define legacy persisted action behavior explicitly: actions without context retain old semantics only when routed without context; adding context to an
existing key/version fails with a migration/action-key error rather than silently treating it as equivalent.
7. Ensure required resolution failure happens before action-start persistence. Ensure a write action that actually begins remains blocked on interruption
under existing incomplete-write rules.
8. Persist resolved context provenance beside action records/results without storing duplicated packet bodies or hidden reasoning. Link artifact summaries
where current-run workflow artifacts exist.
9. Add loop events/display/dashboard summaries that show source count, producer keys, byte totals, freshness state, and omission/error status without
exposing full packet body.
10. Add tests for same-context reuse, changed projection/source digest/freshness/budget mismatch, missing/stale/ambiguous source, legacy no-context
resume, resume of persisted loop-source packet, failure-before-start, interrupted write after start, and direct/durable semantic parity.
11. Have an independent reviewer inspect that a resumed loop cannot accidentally read a stale direct-agent artifact from a different run and that
context does not bypass tool/model policy.

## Acceptance criteria

- Durable actions expose the same optional context/reference/budget semantics as direct agents.
- A resumed loop resolves only safely persisted/resumable context sources; unsupported cross-run sources fail clearly.
- Resolved context is included before compatible-action lookup and action-start persistence.
- Changed source/result/projection/freshness/budget semantics cannot reuse an incompatible completed action.
- A required context failure creates no started action; an interrupted started write preserves incomplete-write blocking.
- Legacy no-context actions remain compatible only under an explicit documented no-context rule.
- Loop artifacts/events/display/dashboard record bounded context provenance without packet-body leakage.
- Direct/durable metamorphic tests show equivalent declared context yields equivalent normalized identity/injection semantics.
- Loop runtime/store/schema/tool-mode, display/dashboard, and package build tests pass.

## Stop conditions

- Context cannot be resolved before action hash/start behavior.
- Loop source lookup requires arbitrary artifact paths or cross-run storage not approved in v1.
- Existing action records cannot remain safe under an explicit compatibility decision.
- Context identity weakens incomplete-write safety or action-key conflict detection.
- Display/dashboard provenance would expose packet bodies, hidden reasoning, or sensitive paths.
- The change requires parallel durable actions, approval gates, or workspace isolation.

## Validation evidence

- [ ] Loop action/type normalization tests:
- [ ] Current-loop/resume source lookup tests:
- [ ] Action hash/context identity differentiation tests:
- [ ] Legacy no-context resume/migration evidence:
- [ ] Required failure-before-action-start tests:
- [ ] Interrupted write/incomplete-write safety tests:
- [ ] Direct/durable parity tests:
- [ ] Artifact/event/display/dashboard provenance tests:
- [ ] Loop runtime/store/schema/tool-mode package tests:
- [ ] Independent resume/security review:
- [ ] Important diff and Jujutsu ownership summary:
- [ ] Skipped checks/reasons:

## Phase 4 — First-class command integration

# Step 5 — Compile declared context edges into enforceable workflow references

## Objective ID

`step-5-command-context-integration`

## Description

Replace the manual v0 JSON-passing recipes with first-class `context` references after direct and durable support exists. Update plan authoring,
plan conversion, and phased implementation guidance so context handoff is declared, optional, bounded, independently safe, and observable in phase
reports rather than inferred or copied wholesale.

## Dependencies

- Steps 1–4 complete and committed.
- Public ambient/runtime documentation for `context`, `contextBudget`, field selectors, provenance, and durable limitations is stable.
- Command ownership is established and the final adaptive-execution command contract is re-read.

## Parallelization and edit-safety

Independent read-only reviews of the three commands, generated fixtures, and completed runtime types may parallelize. Command writes are serialized as a
single contract. Do not revise runtime field semantics in this phase; stop and route back to the preceding phase if a command needs unsupported
behavior.

## Inputs / files to read

- `docs/decisions/workflow-context-handoff-contract.md` and v0 benchmark evidence.
- The completed direct/durable context runtime/types/README.
- `commands/implementation-plan.md`, `commands/workflow-implement-plan.md`, and `commands/workflow-from-plan.md`.
- Representative generated v0 fixtures and direct/loop context tests.

## Outputs / files to change

- `commands/implementation-plan.md`.
- `commands/workflow-implement-plan.md`.
- `commands/workflow-from-plan.md`.
- Representative generated-workflow fixtures and parser/fake-agent smoke tests.
- Optional focused docs example only if it remains non-generated and improves contract validation.

## Decision context

V0 establishes which context packets are useful and safe, but hand-built JSON serialization cannot provide artifact provenance, freshness checks,
identity, or durable parity. Once runtime support is real, commands should declare context edges and let the generic runtime resolve them. Commands
still own which edge and field selection are appropriate for a role; runtime still owns no role semantics.

## Recommendation

Add a compact context-edge table to workflow-ready plans and compile it into first-class options using stable producer keys:

```js
await agent('Implement the objective.', {
  key: 'implementation',
  mode: 'write',
  context: [{
    producerKey: 'phase-context',
    required: true,
    fields: ['objective', 'summary', 'decisions', 'constraints', 'files', 'stopConditions', 'mustRefresh'],
    freshness: 'require-current',
  }],
  contextBudget: 12000,
})
```

Use generic field lists and explicit budgets. No generated script may assemble raw producer JSON, request arbitrary artifacts, or let a context packet
select authority.

## Execution steps

1. Add an “Optional context handoff” contract to `implementation-plan.md`. Require every edge to declare producer key, consumer key, selected generic
fields, required/optional status, freshness policy, byte budget, reason, authority boundary, and independence classification.
2. Require plan authors to omit an edge when rediscovery is cheaper, context is stale/unverifiable, the consumer is independent, or the source would
exceed the smallest sufficient packet.
3. Update `workflow-implement-plan.md` bootstrap and phase guidance to generate a producer only after preflight decides it is beneficial. Require phase
reports to include resolved context source/provenance/bytes/freshness/omissions and whether expected duplicate discovery was avoided.
4. Update `workflow-from-plan.md` schemas and examples to compile context-edge declarations to `context`/`contextBudget` options, check null branches,
and stop if an edge references unsupported producer state.
5. Encode recipe projections only in commands:
   - implementation gets decisions/constraints/files/refresh requirements;
   - mechanical validation gets acceptance/changed-file/validation evidence;
   - semantic review gets contract, diff/evidence refs, risks/questions, but no private implementation confidence summary;
   - repair gets concrete failure evidence and affected files;
   - contract-test authors get contract-only data.
6. Require validation-evidence reuse to carry command/status/fingerprint/artifact reference and freshness conditions. A stale or incomplete mechanical
result triggers a new bounded validation, not blind reuse.
7. Preserve context-free paths for simple objectives and `--dry-run`/`--review-only` modes. Do not force a producer solely to satisfy a template.
8. Add representative parser/fake-agent scripts for direct and durable contexts, optional omissions, required missing producer failure, budget/freshness
failure, and independent-role non-transfer.
9. Independently review all three commands for accidental authority expansion, incorrect byte units, unsupported cross-run behavior, stale evidence,
or model/tool escalation through packets.

## Acceptance criteria

- All three command files use one consistent declared edge vocabulary and only runtime-supported fields.
- Generated workflows use first-class refs after runtime support exists; they no longer manually stringify producer output for normal v1 handoff.
- Context edges remain optional, bounded, field-selective, and explicit in plans/scripts/reports.
- Generated role recipes preserve implementation/test/review independence.
- Validation evidence is reused only under declared freshness/provenance conditions.
- Generated scripts handle required failures/optional omissions and parse/run with fake agents.
- No command makes context automatic, grants authority, uses arbitrary artifact paths, or requests cross-run sources.
- Existing no-context workflows remain valid.
- Independent command review passes and pre-existing command changes are preserved/attributed.

## Stop conditions

- Command files cannot be safely isolated from unrelated changes.
- Commands require a role-specific runtime projection, arbitrary tool selection, cross-run lookup, or dynamic prompt inference.
- Generated code requires unsupported JS/VM features, invalid context field values, or non-deterministic budget logic.
- A recipe compromises test/review independence or treats old validation evidence as fresh without proof.

## Validation evidence

- [ ] Ownership/diff baseline for every command:
- [ ] Context-edge table/schema review:
- [ ] Generated direct/loop/no-context fixture parse smoke:
- [ ] Fake-agent projection/failure/independence smoke:
- [ ] Validation-evidence freshness/reuse example:
- [ ] Cross-command independent semantic review:
- [ ] Important diff and Jujutsu summary:
- [ ] Skipped checks/reasons:

## Phase 5 — Documentation, measurement, and acceptance

# Step 6 — Document, validate, and close context handoff

## Objective ID

`step-6-context-docs-acceptance`

## Description

Align public docs, types, tool guidance, commands, artifacts, dashboard behavior, tests, and performance evidence with the final context-handoff
contract. Run deterministic package/repository acceptance and make an explicit decision about whether optional real-provider evidence supports the
expected performance benefit without treating it as a release gate.

## Dependencies

- Steps 1–5 complete and committed.
- All direct/durable compatibility and command contract repairs resolved.
- No unresolved authority, artifact path-safety, context freshness, cache/action identity, or independent-role issue.

## Parallelization and edit-safety

Documentation consistency review, deterministic test-gap analysis, artifact/dashboard audit, and benchmark evidence review may parallelize after
production edits stop. Final documentation/test fixes and validation are serialized. Do not run concurrent tests if they share loop/artifact roots
without isolated temporary roots.

## Inputs / files to read

- All changed files and phase reports from Steps 1–5.
- `packages/workflows/README.md`.
- `packages/workflows/types/workflow.d.ts`.
- `packages/workflows/src/workflow-tool.ts`, `artifacts.ts`, `display.ts`, `dashboard-server.ts`, and `run-registry.ts`.
- The context decision record, all command files, `TESTING.md`, package manifest, and root manifest.
- Deterministic benchmark fixture outputs and any explicitly approved optional provider comparison report.

## Outputs / files to change

- `packages/workflows/README.md`.
- `packages/workflows/types/workflow.d.ts`.
- `packages/workflows/src/workflow-tool.ts` prompt guidance.
- `docs/decisions/workflow-context-handoff-contract.md` status/evidence.
- Missing focused deterministic tests under `packages/workflows/tests/`.
- Testing documentation or root/package scripts only when ownership-safe and necessary to expose a promised existing gate.
- This plan’s evidence/status fields if project convention permits closure updates.

## Decision context

The public API must explain that context is optional evidence, not inherited conversation or authority. It must state current-run source scope, exact
UTF-8 budget semantics, no silent truncation, freshness limits, `mustRefresh` limits, cache/resume identity, independent-role rules, and live-benchmark
non-gating status. Documentation must not imply that context creates a hard sandbox, proves a downstream reread, or makes provider latency disappear.

## Recommendation

Document direct and durable examples with the smallest useful packet. Surface concise context provenance in artifacts/dashboard instead of raw bodies.
Use deterministic fake-agent/loop tests as release gates. Record optional real-provider comparisons as bounded decision evidence only and report no
performance conclusion when controls are inadequate.

## Execution steps

1. Update README direct-agent and durable-loop examples to show producer key, selected fields, budget, freshness, optional context, errors, and
no-context compatibility.
2. Update ambient types/comments and workflow tool prompt guidelines to match final runtime exactly.
3. Document artifact/context summary fields, dashboard indicators, source scope, cache/action identity, packet bounds, privacy limits, and
`mustRefresh` caveat.
4. Add any missing deterministic tests for public type acceptance/rejection, source safety, context injection, optional omission, cache/action identity,
loop resume, command fixture generation, and display/dashboard provenance.
5. Run targeted tests while repairing failures, then `cd packages/workflows && npm test`.
6. Run `bun run typecheck`, `bun run test`, and `bash scripts/check-generated-artifacts.sh`; attribute unrelated root failures rather than editing
unrelated packages.
7. If the user explicitly approves a live comparison, run the fixed protocol from Step 2 after deterministic gates pass. Record only bounded metrics and
quality review; do not persist prompts, hidden reasoning, credentials, or raw session content in the repository.
8. Have an independent high-reasoning semantic reviewer attempt to disprove packet authority isolation, source safety, freshness honesty, identity,
resume safety, independent-role protection, and docs/runtime agreement.
9. Produce a final report mapping every acceptance-matrix row to evidence, skips, risks, deferrals, and Jujutsu state.

## Acceptance criteria

- README, types, tool guidance, decision record, artifacts/dashboard, commands, and runtime agree.
- Direct and durable context refs are optional, bounded, current-run scoped, provenance-aware, freshness-honest, and authority-preserving.
- Deterministic tests cover all required valid/invalid/legacy/cache/resume/independence paths without a live provider.
- Public docs explain that `mustRefresh` is an instruction, not proof of semantic reread, and that context does not promise provider-latency reduction.
- Package workflow build/test passes.
- Root typecheck/test pass or unrelated failures are precisely documented and accepted.
- Artifact hygiene passes; no `.pi`, `.pdw`, real-provider trace, or generated benchmark noise is committed.
- Independent semantic review has no unresolved critical/high issue.
- Optional provider evidence, if present, is controlled and non-gating; if absent, the release remains valid with the limitation documented.

## Stop conditions

- Package tests fail after the bounded repair loop.
- Docs or commands promise authority, freshness, cross-run access, independence, or performance behavior the runtime cannot prove.
- Context packet/provenance leaks hidden reasoning, unsafe paths, sensitive raw results, or a consumer’s execution policy.
- Root failures caused by this change cannot be repaired within scope.
- A real-provider benchmark becomes required for correctness.
- Unrelated changes cannot be separated for final commits.

## Validation evidence

- [ ] Targeted packet/direct/loop/command tests:
- [ ] `cd packages/workflows && npm run build`:
- [ ] `cd packages/workflows && npm test`:
- [ ] `bun run typecheck`:
- [ ] `bun run test`:
- [ ] `bash scripts/check-generated-artifacts.sh`:
- [ ] Optional live-provider comparison/reason skipped:
- [ ] Independent final semantic review:
- [ ] Final Jujutsu ownership/status:
- [ ] Known risks/deferrals:

## Suggested implementation order summary

1. Wait for the adaptive-execution plan to be complete and committed, then re-read its actual public/runtime contract from a clean working change.
2. Freeze the context packet/reference/budget/freshness/authority contract and pure deterministic validation seam.
3. Run the manual command-level ContextPacket v0 experiment and use its checkpoint to decide whether first-class automation remains justified.
4. Implement the deep direct context resolver, artifact-backed source registry, bounded evidence injection, provenance, and cache identity.
5. Add durable-loop source resolution, effective action identity, pre-start ordering, resume safety, and observability.
6. Convert command recipes from manual v0 serialization to declared first-class context edges.
7. Align documentation and run deterministic/global acceptance; treat any live comparison as optional evidence only.

Do not merge v0 command work with direct runtime, loop persistence, or command-v1 integration in a single change. Each boundary must be independently
reviewable and committed.

## Agent prompt for phased execution

Implement `docs/plans/workflow-context-handoff-orchestration-plan.md` only after the adaptive-execution plan has completed and its commits/types/tests
are verified. Use `/workflow-implement-plan` with one workflow per phase. First extract the current phase and inspect Jujutsu ownership. Keep
file-changing objectives sequential; parallelize only read-only research and independent reviews. Phase 0 freezes packet semantics. Phase 1 runs a
manual bounded ContextPacket v0 experiment and records a go/no-go checkpoint. Phase 2 implements direct artifact-backed resolution; Phase 3 adds
durable parity; Phase 4 updates commands; Phase 5 closes docs/tests. Every consumer context is optional, producer-keyed, field-selective,
byte-budgeted, freshness-labelled, and evidence-delimited. Never let context expand model/tool/write/VCS authority or compromise independent tests and
reviews. Run separate mechanical validation and semantic review, allow one ordinary and one justified semantic repair, return a structured phase
report, and never commit inside a workflow. The primary orchestrator commits only explicit validated filesets after ownership review.

## Agent prompt for dynamic workflow execution

Convert this plan with `/workflow-from-plan` into one workflow per phase. Start every workflow with a structured manifest/context extractor. Use
`parallel(...)` only for read-only source/API research, contract/security review, and benchmark analysis. Use a sequential `for ... of` loop for
file-changing objectives. For the v0 phase, generate a structured `WorkflowContextPacket` producer and manually pass only a declared projection. For
runtime phases, use the implemented `context`/`contextBudget` API only after it exists; do not stringify all prior results or refer to raw artifact
paths. Require producer keys, selected fields, required/optional status, freshness, exact budget, and authority/independence rationale in every edge.
Use separate mechanical validation and semantic-review agents, ensure contract-test authors do not receive implementation context, and record context
provenance/bytes/freshness/omissions in phase reports. Stop on missing, stale, unverified-required, oversized, ambiguous, or authority-expanding
context; never commit inside a workflow.

## Non-goals

- A broad cross-run context database, session-history retrieval system, or `session_query` optimization.
- Passing all workflow history, all artifacts, hidden reasoning, or raw tool transcripts to consumers.
- Automatic prompt-semantic context selection or opaque agent-memory inference.
- Context-driven model/tool/mode/cwd/write/VCS/approval escalation.
- Context as an OS sandbox, a proof that a model reread a file, or a guaranteed provider-latency accelerator.
- Cross-workflow artifact references, workspace isolation, nested workflows, approval UI, parallel durable loops, or PAM orchestration.
- Generic performance refactors for `literature_source`, `workspace_check`, Bash child processes, provider queues, or session indexing.
- Required live-model tests, provider benchmarks, or hidden reasoning telemetry.
- Reopening the preceding adaptive-execution plan except for an approved compatibility defect.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Adaptive-execution prerequisite differs or remains incomplete | Context implementation targets stale/unsafe contract | Hard preflight gate; re-read final public types/runtime and amend this plan before Phase 0 |
| Broad packet injection increases prefill/dilutes attention | Slower or weaker consumers | Explicit field projections, byte budget, v0 benchmark, no all-context default |
| Packet contains stale file claims | Incorrect implementation/validation | Safe relative paths, digest status, `require-current`, `mustRefresh`, honest `unverifiable` status |
| Context expands authority | Unsafe model/tool/write/VCS behavior | Context evidence delimiter; immutable consumer execution resolution; authority-negative tests |
| Producer text prompt-injects consumer | Consumer follows hostile/irrelevant instructions | Strict schema, evidence-only envelope, no policy fields, independent security review |
| Producer key is missing/ambiguous/not completed | Wrong evidence or hidden dependency | Current-run registry; exact-one source rule; structured errors; no implicit waiting/fallback |
| Required packet exceeds budget | Lost evidence or hidden truncation | Exact UTF-8 accounting and fail-closed required source; recorded optional omission only |
| Artifact reference escapes run root | Arbitrary file disclosure | Producer keys only in scripts; existing safe refs; path/symlink tests |
| Cache/action reuse ignores resolved packet | Stale incompatible output reused | Include canonical context identity before direct cache/action compatibility lookup |
| Durable resume cannot reconstruct source | Incorrect resumed action | Current-loop persisted result rule; explicit `context_source_not_resumable` error |
| Context resolution creates started write record on failure | Unknown side effects / blocked loop | Resolve context before action hash/record start; ordering tests |
| V0 leaks implementation to independent test/review | Biased or weak validation | Recipe matrix and negative prompt fixture assertions |
| Reused validation evidence is stale | False green validation | Evidence fingerprint/status/freshness fields and bounded revalidation rule |
| Live benchmark is noisy | Bad performance conclusion | Non-gating, fixed settings, repeated controlled protocol, record limitations |
| Command edits overlap other work | User work lost | Ownership review, serialized edits, explicit filesets, hard stop |
| Generated artifacts enter commit | Repository noise/sensitive data | External artifact roots, hygiene script, path-scoped status review |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Adaptive prerequisite is complete and stable | Final phase reports/commits and preflight review | pending |
| ContextPacket v1 is strict and bounded | Schema/path/digest/field/budget tests and decision record | pending |
| Context is optional and no-context behavior remains valid | Direct/loop legacy regression tests | pending |
| Producer identity is exact and current-run scoped | Missing/not-completed/ambiguous/cross-run negative tests | pending |
| Projection is generic and consumer-specific | Canonical projection and command fixture assertions | pending |
| Required context is never silently truncated/dropped | Budget/error tests | pending |
| Freshness is verified/stale/unverifiable honestly | Digest/freshness tests | pending |
| `mustRefresh` is visible but not overclaimed | Prompt/provenance/docs review | pending |
| Context cannot expand authority | Model/tool/mode/cwd/write/VCS negative tests | pending |
| Direct context injection is bounded and evidence-delimited | Captured first-prompt/session tests | pending |
| Artifact provenance is safe and complete | Artifact record/ref/summary tests | pending |
| Direct cache identity includes context | Cache differentiation/hit tests | pending |
| Durable action identity includes context | Hash/resume/mismatch tests | pending |
| Durable failure occurs before started write state | Store/event ordering tests | pending |
| Incomplete started write safety remains intact | Interrupted loop test | pending |
| Independent tests/reviews do not see forbidden output | Command projection fixture tests | pending |
| V0 demonstrates credible deterministic proxy benefit | Baseline/v0 fake-agent benchmark and decision checkpoint | pending |
| Commands use first-class context only after runtime support | Generated script parse/fake runtime smoke | pending |
| Runtime/docs/types/commands agree | Independent final contract review | pending |
| Package deterministic gate passes | `cd packages/workflows && npm test` | pending |
| Root checks pass or are attributed | `bun run typecheck`, `bun run test` | pending |
| Artifact hygiene passes | `bash scripts/check-generated-artifacts.sh` and Jujutsu review | pending |

