---
plan: Adaptive workflow model, reasoning, and effective tool-surface orchestration
status: in-progress
owner: unassigned
last-updated: 2026-07-10
validation: package-local deterministic workflow tests, actual Pi session tool-surface assertions, workflow build, command contract review, root typecheck/test, and generated-artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan extends `pi-dynamic-workflows` with enforceable and observable per-subagent model, thinking-level, execution-profile, and complete tool-surface selection, then teaches the implementation-plan command chain to classify work and request only execution settings the runtime can prove. The runtime implementation has advanced through most of Phases 1–2: direct and durable execution now share a resolver, enforce actual session settings, carry provenance and identity, and have passing package-local deterministic tests. Phase 3 command orchestration and Phase 4 closure remain materially incomplete, and several focused runtime evidence, compatibility, documentation, review, ownership, and repository-wide validation items still gate acceptance. Baseline prerequisites remain the package-resolved Pi `0.78.0` SDK, deterministic fake-session coverage, a conservative extension-tool classification seam, and explicit Jujutsu ownership isolation.

> **Claim to prove:** Commands can classify each objective by role and risk, while the generic workflows runtime deterministically resolves, enforces, and reports the requested model, thinking level, execution profile, and complete effective tool surface—and gives direct agents and durable-loop actions the same resolution semantics—without hidden prompt heuristics, extension-tool bypass, nested workflow recursion, stale-cache surprises, silent fallback, incompatible persisted reuse, or loss of durable-loop resumability.

## Before starting

Read these completely before editing:

1. `AGENTS.md`
2. `TESTING.md`
3. `packages/workflows/AGENTS.md`
4. `packages/workflows/README.md`
5. `docs/decisions/adaptive-workflow-execution-contract.md`
6. `packages/workflows/types/workflow.d.ts`
7. `packages/workflows/src/agent.ts`
8. `packages/workflows/src/workflow.ts`
9. `packages/workflows/src/tool-modes.ts`
10. `packages/workflows/src/workflow-tool.ts`
11. `packages/workflows/src/loop-types.ts`
12. `packages/workflows/src/loop.ts`
13. `packages/workflows/src/loop-store.ts`
14. `packages/workflows/src/artifacts.ts`
15. `packages/workflows/src/display.ts`
16. `packages/workflows/src/run-registry.ts`
17. `packages/workflows/src/dashboard-server.ts`
18. Direct-agent, artifact, dashboard, display, and loop tests under `packages/workflows/tests/`
19. `commands/implementation-plan.md`
20. `commands/workflow-implement-plan.md`
21. `commands/workflow-from-plan.md`
22. Pi SDK documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
23. Pi extensions documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
24. Pi model documentation at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/models.md`
25. The package-resolved SDK implementation/types when behavior must be proved, especially `node_modules/@earendil-works/pi-coding-agent/dist/core/sdk.js`, `sdk.d.ts`, `agent-session.js`, and `resource-loader.js`

Before touching any output, inspect `jj_dashboard({view:"current"})`, `jj_changes({mode:"ownership"})`, and the path-scoped diff. At this update, the working copy contains Phase 0 paths mixed with other workflow changes, and this plan path is attributed to another Pi session. Preserve every existing change, use exact edits, and stop if phase files cannot be isolated.

## Scope and ownership boundaries

In scope:

- Enforced direct-agent model and `thinkingLevel` selection through actual Pi SDK sessions.
- Generic, deterministic execution-profile resolution with explicit precedence and no task-semantic guessing in the runtime.
- Complete effective tool-surface resolution before subagent session creation.
- Pi `tools: [...]` allowlisting that constrains built-in, SDK/custom, startup extension, and dynamically registered extension tools.
- A conservative, generic classification seam for extension tools; unclassified extension tools are unavailable under explicit modes.
- Nested `workflow` access excluded from workflow-created subagents by default.
- Requested-versus-effective model, thinking, profile, mode, tool-name, and tool-policy provenance in events, artifacts, summaries, cache identity, and dashboard views.
- Equivalent execution settings and tool-surface semantics for durable-loop actions, including hashing, persistence, compatibility, and resume checks.
- Adaptive role/risk guidance in all three implementation-plan commands.
- Bounded, cause-aware escalation and repair guidance.
- Deterministic fake-agent, fake-extension, SDK-session, and unit tests plus public documentation.

Out of scope for this milestone:

- A broad public capability language or arbitrary workflow-script `tools` allow/deny lists.
- Automatically granting every installed extension tool to explicit modes.
- Skill filtering or skill-driven authority; skills remain instructions and cannot grant denied tools.
- A hard OS/filesystem sandbox. `verify` remains capable of mutation through Bash, and tool allowlisting does not jail arbitrary shell paths.
- Nested workflow recursion, recursion-depth policies, or workflow-spawned workflows.
- Worktree/Jujutsu workspace isolation, approval UI, or parallel durable-loop actions.
- An autonomous optimizer that learns or silently changes profiles from historical outcomes.
- Silent cost-based quality degradation or required real-provider benchmarking.
- Broad PAM policy integration or refactoring unrelated extensions.

## Confirmed implementation decisions

1. **Commands classify; runtime enforces.** Commands and generated workflow constants own role/risk classification and profile mappings. `packages/workflows` resolves declared settings but does not infer “review,” “implementation,” or risk from prompt text.
2. **Use `thinkingLevel`.** Under the package-resolved Pi `0.78.0` contract, valid levels are exactly `off`, `minimal`, `low`, `medium`, `high`, and `xhigh`. `max` is rejected until a dependency/resolver/type/fixture review explicitly changes the contract.
3. **Use `executionProfile`, not `policy`.** Profiles describe orchestration intent; durable-loop `policy` continues to mean execution-control policy.
4. **Resolve dimensions independently.** Precedence is agent/action override → objective profile → phase/role default → workflow default → parent-session configuration.
5. **No silent model fallback or thinking clamp.** Explicit invalid, unavailable, unauthenticated, ambiguous, conflicting, or unsupported requests fail closed unless a future explicit fallback contract says otherwise.
6. **Requested and effective settings are distinct.** Record both, including provider/model identity, thinking level, profile, mode, catalog-backed tool requirements, sorted requested/effective tool names, tool-policy/environment identity, selection reason, and escalation reason where applicable.
7. **Explicit mode describes the complete tool surface.** It is not merely the `customTools` array assembled by `createToolsForMode()`.
8. **Use Pi’s session allowlist.** The resolved names are passed through `createAgentSession({ tools: [...] })`, which must constrain built-in, SDK/custom, startup-extension, and later dynamically registered tools.
9. **Mode omitted is legacy compatibility, not a safety claim.** It preserves ordinary extension discovery except that nested `workflow` is excluded from workflow-created subagents. It must not be described as read-only or verify-only.
10. **Explicit modes fail closed.** `read`, `verify`, and `write` admit their built-in profile plus only extension tools classified for that mode. Explicitly required unknown, unavailable, mode-denied, or unclassified catalog entries produce actionable structured resolution failures.
11. **`structured_output` is part of the resolved surface.** Schema agents include it in the allowlist; non-schema agents do not gain it accidentally.
12. **No nested workflows.** The `workflow` tool is excluded from all workflow-created subagents in this milestone. Future recursion requires a separate bounded contract.
13. **Skills do not grant authority.** Default skill discovery may continue, but a skill cannot activate a tool excluded by the effective allowlist.
14. **Profiles remain configurable.** Sol/Terra/Luna mappings are command-layer recommendations. The generic runtime does not hard-code those role semantics.
15. **Validation is split.** Mechanical checks and semantic review are separate agents and may use different execution profiles.
16. **Read reuse remains conservative.** `reuse: "off"` is the implementation default because current cache identity lacks a trustworthy workspace-state fingerprint.
17. **Resolution precedes side effects.** Model/thinking/profile/tool resolution completes before direct cache lookup, session creation, visible agent-start events, or durable action-start persistence.
18. **Durable loops receive parity.** Direct and durable actions use the same resolver semantics; declared and effective execution settings, including tools, participate in action identity, persistence, events, and resume compatibility.
19. **Escalation is bounded and cause-aware.** Semantic ambiguity may escalate; auth, network, dependency, tool-resolution, ownership, and test-infrastructure failures do not become stronger-model retries.
20. **Actual session evidence is authoritative.** Tests must inspect `session.agent.state.tools` or equivalent actual session state; assertions against only `createToolsForMode()`, `runOptions.tools`, or `customTools` are insufficient.
21. **Actual telemetry precedes optimization.** Record available non-sensitive duration/usage/outcome data but never persist hidden reasoning or silently downgrade correctness.

## Phase 1 forward clarification — effective tool-surface contract

This is an additive Phase 1 clarification of the accepted Phase 0 model/thinking/profile decision. It must be recorded as a dated addendum rather than rewriting Phase 0’s accepted vocabulary, evidence, or commit. It moves no work to a Phase 3B: direct enforcement belongs in Phase 1, and provenance, identity, persistence, and resume parity belong in Phase 2.

### Baseline mode policy

A mode is resolved to one deterministic, de-duplicated, sorted effective tool-name surface before launch. A profile may select a mode and catalog requirements, but does not itself grant an arbitrary tool.

| Request | Complete effective session surface | Compatibility / failure rule |
|---|---|---|
| `mode` omitted | Preserve documented legacy built-in/custom/extension discovery for compatibility, then exclude `workflow` so a workflow-created subagent cannot recurse. | It is not a read-only, verify-only, or sandbox claim. Record that it used legacy discovery. |
| `mode: "read"` | Read-mode built-ins plus only extension tools deterministically classified as read-safe. | Exclude every unclassified extension tool and `workflow`. |
| `mode: "verify"` | The read surface, Bash, and only extension tools deterministically classified as verify-safe. | Bash can mutate; this is not a hard sandbox. Exclude every unclassified extension tool and `workflow`. |
| `mode: "write"` | Standard coding built-ins plus only extension tools deterministically classified as write-permitted. | Exclude every unclassified extension tool and `workflow`. |
| schema present | Add `structured_output` to the resolved allowlist in addition to the selected mode surface. | A non-schema agent must not gain it accidentally. |
| every explicit mode | The resolved names are the complete surface, including built-ins, SDK/custom tools, and extension tools. | Fail rather than silently dropping an explicitly required unavailable, unknown, unclassified, or mode-denied tool. |

Default skill discovery may remain enabled, but skills are instructions only: they cannot activate a tool which the resolved allowlist denies.

### Fifteen enforcement rules

1. An explicit mode describes the **complete effective session tool surface**, not merely the workflow-supplied `customTools` array or the result of `createToolsForMode()`.
2. Resolve the complete execution environment before session creation, cache lookup, agent-start recording, or durable action-start persistence.
3. Pass the resolved names to Pi’s `createAgentSession({ tools: [...] })` allowlist and prove that it constrains built-in, SDK/custom, startup extension, and dynamically registered extension tools.
4. Keep `structured_output` available whenever schema output is requested.
5. Exclude nested `workflow` access from workflow-created subagents by default.
6. Exclude unclassified extension tools from every explicit mode.
7. When `mode` is omitted, preserve documented legacy tool/extension discovery for compatibility rather than silently treating it as an explicit safe mode.
8. Do not describe `verify` as non-mutating or sandboxed: Bash may mutate.
9. Give direct agents and durable-loop actions the same tool-resolution semantics.
10. Keep requested tool names/requirements distinct from effective tool names and make both observable.
11. Put sorted effective tools and an honest deterministic tool-environment/policy fingerprint in direct cache identity and durable action identity.
12. Prove the actual session surface—such as `session.agent.state.tools`—rather than asserting only `createToolsForMode()`, `runOptions.tools`, or `customTools`.
13. Do not silently reuse a persisted durable action under an incompatible effective tool environment.
14. Fail closed with actionable structured errors when an explicitly required tool is unavailable, unknown, unclassified, or denied by the selected mode; never silently omit it.
15. Treat skills as instructions only; a skill cannot grant a tool denied by the effective mode.

### Small public interface, deep resolver

Keep workflow-script options narrow: `model`, `thinkingLevel`, `executionProfile`, `mode`, schema, and existing agent options. Do not expose `ResourceLoader`, raw `customTools` composition, provider credentials, extension objects, or Jujutsu types through that public interface, and do not add a broad arbitrary `tools` allow/deny language.

Instead, a single internal `resolveExecution(request, context) -> ResolvedExecution` seam owns profile/default precedence, model availability/auth resolution, thinking compatibility, explicit-fallback behavior, baseline mode policy, catalog-backed extension classification, requested/effective provenance, deterministic identity inputs, and structured resolution errors. Command/profile configuration may name only catalog-backed extension requirements; it cannot inject arbitrary tools. The resolver either admits each explicitly required catalog entry or fails closed—it never silently drops one. Its injected catalog/session adapters must be deterministic and generic, with no repository task-role or Jujutsu semantics.

## Proposed role/profile defaults

These are command-layer defaults, not immutable runtime truths. Every explicit profile must resolve to a complete effective tool surface before launch.

| Execution profile | Task role | Requested model | Thinking level | Tool mode | Reuse | Escalation guidance |
|---|---|---|---|---|---|---|
| `fast-scout` | Focused repository discovery | `gpt-5.6-sol` | `low` | `read` | `off` | Sol `medium` or Terra only for real synthesis ambiguity |
| `manifest-extraction` | Plan/phase extraction | `gpt-5.6-sol` | `medium` | `read` | `off` | Terra `medium` when plan evidence conflicts |
| `balanced-implementation` | Routine implementation | `gpt-5.6-terra` | `medium` | `write` | `off` | Terra `high` or Luna `medium` for elevated semantic risk |
| `deep-implementation` | Architecture/protocol/persistence/concurrency | `gpt-5.6-luna` | `high` | `write` | `off` | Luna `xhigh` only for exceptional unresolved ambiguity |
| `test-validation` | Deterministic checks | `gpt-5.6-terra` | `low` or `medium` | `verify` | `off` | Do not escalate ordinary command failures |
| `semantic-review` | Independent correctness/security review | `gpt-5.6-luna` | `high` | `read` | `off` | Luna `xhigh` only for critical conflicting evidence |
| `adaptive-repair` | Repair after understood validation failure | `gpt-5.6-terra` | `high` | `write` | `off` | One Luna `high` repair only for design-level ambiguity |
| `result-synthesis` | Reconcile reports | `gpt-5.6-terra` | `medium` | `read` | `off` | Luna `high` when independent reports materially conflict |

Risk classification considers ambiguity, novelty, blast radius, reversibility, security/privacy, concurrency/lifecycle behavior, persistence/protocol compatibility, validation strength, tool authority, and edit ownership. File count alone is not a risk measure.

A profile/mode selection never assumes arbitrary extension authority. If an objective needs an extension capability, command-layer profile configuration must identify a deterministic catalog-backed requirement and the resolver must prove that the selected mode admits it; otherwise generation stops or uses an approved non-tool alternative. Generated scripts must not emit raw tool-name allowlists, and `mode` omission is reserved for documented legacy-compatibility cases rather than new safety-sensitive work.

## Agent execution rules

- Implement through one phase-scoped workflow per phase when consumed by `/workflow-implement-plan`.
- The primary agent/session is exclusively the orchestrator: it launches workflows, reviews reports, asks for approval/decisions, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive research, edits, test execution, review, failure analysis, repair, and synthesis happen inside workflows.
- Phase 0 must satisfy its ownership and commit gate before Phase 1 starts; do not treat uncommitted mixed work as a clean checkpoint.
- Before any Phase 1 code edit, an independent read-only planning validator must verify this forward clarification, all fifteen enforcement rules, the baseline mode policy, Phase 1/2 placement, and required plan metadata; the amendment itself remains the only plan file edit in that validation workflow.
- Execute file-changing objectives in dependency order. Do not parallelize overlapping edits to execution resolution, `workflow.ts`, session construction, tool policy, provenance, cache hashing, loop persistence, or command files.
- Parallelize only read-only research/review or implementation with explicitly disjoint, ownership-safe edit scopes.
- Do not start a dependent objective or phase until prerequisite acceptance criteria pass or a deferral is explicitly documented. A subagent may not self-switch models, widen its mode, inject raw tools, or bypass the catalog after preflight resolution.
- After every step, run narrow deterministic validation, update relevant docs/decision records, and inspect Jujutsu status and the path-scoped diff.
- Every phase ends with an independent validator that did not implement it. Mechanical validation and semantic review are separate for runtime phases.
- A repair agent may run after failed validation. Rerun independent validation afterward and stop at the repair ceiling or on an external/ambiguous failure.
- Workflow subagents must not commit, squash, rebase, describe, or start a new Jujutsu change.
- The primary orchestrator commits only explicit phase filesets after `safeToCommit: true`, then starts/uses a clean fresh working change. The Phase 1 report must include the amended-plan summary, exact model/thinking and mode/tool semantics, actual session-level evidence, validation/semantic-review results, skipped checks, risks, and exact filesets.
- Until Phase 1 proves complete session allowlisting, prompts and reports must not call explicit `read` mode an enforced security boundary.
- Any inability to isolate pre-existing or cross-session changes is a hard stop.

## Ground rule for every step and phase

For every step:

1. Read latest files rather than relying on stale line numbers.
2. Inspect ownership and pre-existing changes before editing.
3. Add or update deterministic tests before declaring behavior complete.
4. Run the narrowest checks first, such as `cd packages/workflows && npx tsx --test tests/<target>.test.ts`, followed by `npm run build`; Phase 1 must then run targeted runtime/tool tests and `cd packages/workflows && npm test`.
5. For session/tool behavior, use fake registries, fake sessions/extensions, injected adapters, the dummy model, or SDK sessions and assert the actual `session.agent.state.tools` surface. Helper/input-only assertions against `createToolsForMode()`, `runOptions.tools`, or `customTools` do not prove enforcement.
6. For command-only work, independently review all three command files against the implemented runtime/ambient interface; prefer semantic fixtures or parse smokes over prose snapshots.
7. At final acceptance, run `cd packages/workflows && npm test`, `bun run typecheck`, `bun run test`, and `bash scripts/check-generated-artifacts.sh`. Root scripts currently do not include the workflows package, so the package-local gate is mandatory.
8. Do not require live GPT calls. Use fake registries/sessions and the dummy model; real-provider canaries are opt-in only.
9. Update `packages/workflows/README.md`, `types/workflow.d.ts`, tool guidance, and decision records whenever the public or effective execution contract changes.
10. Capture commands, pass/fail results, skipped checks, requested and effective model/thinking/profile/mode/tool names, tool-policy/environment fingerprint, selection/escalation rationale, actual session evidence, important diff summary, outstanding risks, and Jujutsu status in the phase report.
11. The independent validator checks session-option forwarding, actual tool state, startup/dynamic extension filtering, schema output, legacy-mode compatibility, provenance, cache/action identity, failure ordering, docs, and unrelated-file preservation.
12. The primary orchestrator commits only after `safeToCommit: true` and an ownership review agree.

## Forbidden shortcuts

- Do not leave `model` as prompt-only guidance while calling it enforced.
- Do not pass an unresolved model string where Pi requires a resolved model object.
- Do not silently inherit after an explicit model/thinking request fails.
- Do not silently clamp an unsupported thinking level.
- Do not claim `max` is supported by this package version.
- Do not infer role/risk from prompt text in the generic runtime.
- Do not call execution profiles `policy` or collide with `LoopPolicy`.
- Do not equate `replaceTools: true` or `createToolsForMode()` with a complete session tool boundary.
- Do not rely on prompt prohibitions to block mutating extension tools.
- Do not allow unclassified extension tools under explicit modes or silently drop an explicitly required unavailable/unknown/unclassified/mode-denied tool.
- Do not expose `ResourceLoader`, raw custom-tool composition, provider credentials, extension objects, or Jujutsu types as a workaround for the narrow workflow-script interface.
- Do not describe mode omission as a safety boundary; preserve it only as documented legacy discovery with recursive `workflow` access removed.
- Do not omit `structured_output` from schema-agent allowlists.
- Do not allow nested `workflow` access from workflow-created subagents.
- Do not test only `runOptions.tools`, `createToolsForMode()`, or `customTools`; inspect actual session tools.
- Do not update direct agents while leaving durable-loop semantics incompatible.
- Do not omit effective tools/tool-policy identity from cache or durable action identity.
- Do not perform cache lookup or record a durable write action as started before execution resolution succeeds.
- Do not treat `verify` as a hard non-mutating sandbox.
- Do not default repository scouting to stale-prone reuse.
- Do not conflate mechanical validation with semantic review.
- Do not escalate authentication, infrastructure, tool-policy, or ownership failures to a stronger model.
- Do not persist hidden thinking or sensitive prompt content as telemetry.
- Do not let workflow subagents commit or collapse all phases into one run.
- Do not overwrite or commit pre-existing changes whose ownership is unclear.

## Current codebase audit and remaining work

> **Audit date:** 2026-07-10. This section is the authoritative progress summary. Detailed phase checklists below remain the acceptance contract; unchecked evidence must not be inferred from passing neighboring tests.

### Implemented and package-tested

- One shared `resolveExecution()` seam with independent profile/default precedence, model/thinking validation, explicit-mode resolution, catalog classification, and deterministic tool-environment fingerprints.
- Direct-session model/thinking enforcement and actual-session tool verification, including explicit mode profiles, schema-only `structured_output`, classified extension admission, unclassified/startup/dynamic extension exclusion, same-name source mismatch rejection, legacy discovery, nested-`workflow` exclusion, and direct skill non-authority.
- Requested/selected/effective provenance in direct events, artifacts, summaries, display/dashboard state, and direct cache identity; resolution occurs before direct artifact reservation, cache lookup, session creation, and visible start events.
- Durable-loop shared preflight, actual-session parity, persisted execution provenance, action-hash differentiation, pre-start resolution ordering, incompatible legacy-result refusal, resume behavior, and incomplete-write safeguards.
- Package-local `bun run test` and `bun run test:unit` pass in the audited working copy; the package test includes formatting/lint checks and TypeScript build.

### Runtime and deterministic evidence — complete

- [x] Added structured `tool_discovery_failed` resolution and deterministic failure-before-session coverage.
- [x] Completed actual-session direct/durable coverage for read, verify, write, omitted mode, schema, built-in, SDK/custom, startup/dynamic extension filtering, classified/unclassified extensions, nested-workflow exclusion, and skill non-authority. Direct explicit modes exercise persistent startup/dynamic filtering; durable actions use the same runner/resolver and cover the full mode/source matrix.
- [x] Added durable-loop evidence that discovered skills cannot widen an explicit tool surface.
- [x] Added direct-cache normalization proving reordered equivalent catalog requirements reuse one cache identity.
- [x] Deferred a dedicated runtime `escalationReason`: escalation belongs to command/orchestrator reporting, while the generic resolver does not infer or choose escalation.
- [x] Retained bounded duration/status/outcome reporting and deferred normalized provider usage until reliable non-sensitive usage is available; token estimates are not represented as actual usage.

### Compatibility and public-contract decisions

- [x] Clarified that internal `requiredTools` values are catalog requirement IDs, cannot grant arbitrary tools, and are rejected from public workflow-script options.
- [x] Chose additive version-1 artifact/cache compatibility: identity fields remain strict while unknown additive fields are tolerated and tested.
- [x] Documented and tested durable persisted compatibility for explicit/omitted historical modes, absent mandatory provenance, incompatible hashes/tool environments, resume, and incomplete writes.
- [ ] Confirm the mandatory dated Phase 1 decision-record addendum without rewriting accepted Phase 0 history. This audit intentionally did not read another `docs/` file because the user restricted inspection to this plan; confirmation requires a separately authorized decision-record review.

### Command orchestration — implemented and deterministically reviewed

- [x] Completed all three bundled prompts with consistent role/risk/profile/mode/catalog-requirement terminology.
- [x] Added catalog admission preflight, requested/effective reporting, tool-policy/environment identity, and actionable resolution-failure guidance.
- [x] Generated scripts emit only public execution selectors; catalog IDs remain host/plan preflight metadata, raw `tools`/`requiredTools` options are rejected, and invalid requirements stop rather than disappear.
- [x] Added parser/contract smokes for the bundled valid script and runtime rejection of raw `tools` and `requiredTools` options.
- [x] Added deterministic cross-prompt review for six-level thinking parity, legacy mode, verify/Bash, skills, recursion, bounded escalation/repair, and mechanical-versus-semantic review.
- [x] Root Pi and the published package now both load `packages/workflows/prompts`; the package includes that directory in published files.

### Remaining documentation and acceptance

- [x] Finished README, ambient type comments, and workflow-tool guidance for direct/durable examples; explicit and omitted modes; schema output; catalog requirements; requested/effective provenance; fingerprints and same-name-tool limits; verify/Bash non-sandbox behavior; skills; recursion exclusion; cache/action identity; and persisted compatibility.
- [x] Reconciled the current audit and step statuses with implemented deterministic evidence and explicit deferrals; detailed historical phase evidence below remains unchecked where no independent report/commit ID was produced.
- [ ] Obtain and record the independent forward-clarification, Phase 1 enforcement, Phase 2 durability, Phase 3 command, and final semantic-review results. A package test pass does not substitute for these reviews.
- [ ] Complete path-scoped Jujutsu ownership review, explicit phase filesets, `safeToCommit` reports, phase commit IDs, and final unrelated-change preservation evidence.
- [ ] Run and record `cd packages/workflows && npm test` using the documented command, even though equivalent Bun package scripts currently pass.
- [ ] Run and record root `bun run typecheck`, root `bun run test`, and `bash scripts/check-generated-artifacts.sh`; attribute unrelated failures precisely.
- [ ] Record final Jujutsu status/diff, skipped real-provider canary, known risks/deferrals, and closure decision.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-execution-contract` | implemented; decision/ownership/commit evidence must be reconciled | none | Read-only review only | Decision record, public types, contract fixtures | Accepted model/thinking/profile contract and six-level vocabulary |
| 2 | `step-2-direct-agent-enforcement` | implemented and package-tested; independent review/commit evidence remains | Step 1 acceptance evidence and forward clarification validation | Research may parallelize; writes serialized | Deep execution resolver, session construction, generic tool policy/catalog, direct tests | Actual model/thinking/profile enforcement plus complete direct-session allowlisting |
| 3 | `step-3-observability-cache` | implemented and package-tested; independent review/commit evidence remains | Step 2 | Read-only inventories may parallelize; schema writes serialized | Events, artifacts, display/dashboard, cache tests | Requested/effective model/tool provenance, deterministic tool environment identity, and safe direct cache identity |
| 4 | `step-4-durable-loop-parity` | implemented and package-tested; independent review/commit evidence remains | Steps 2–3 | no | Loop types/runtime/store/tests | Same resolver/mode semantics, durable tool identity, compatibility, and resume safety |
| 5 | `step-5-command-orchestration` | implemented and deterministically contract-tested; independent review/commit evidence remains | Steps 1–4 | Read-only review may parallelize; command writes serialized | Three command/prompt files | Adaptive role/risk/profile/mode guidance using only enforceable surfaces |
| 6 | `step-6-docs-acceptance` | partially complete; docs/package/hygiene pass, root checks have unrelated failures, and independent review/ownership closure remains | Steps 2–5 | Review/test analysis may parallelize; fixes serialized | README, ambient types, tests, narrowly justified testing docs | Public contract, deterministic acceptance evidence, closure report |

## Phase execution groups

Each phase workflow implements its steps, invokes an independent validation agent, runs a bounded repair loop if validation fails, and returns a structured phase report. The primary orchestrator reviews ownership and performs the Jujutsu commit before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and baseline | Step 1 | Preserve and close the accepted model/thinking/profile contract checkpoint | Reported contract checks pass, actual ownership is resolved, and only the approved Phase 0 fileset is committed | `workflows: define adaptive execution contract` |
| Phase 1 — Direct execution and tool surface | Step 2 | After independent amendment validation, enforce model/thinking/profile settings and the complete effective tool surface for direct agents | Actual session receives resolved model/thinking and exact allowlisted tools across built-in, SDK/custom, startup/dynamic extension, schema, legacy, and recursion cases; targeted tests, build, package test, and independent semantic review pass | `workflows: enforce per-agent execution settings` |
| Phase 2 — Provenance and durability | Steps 3–4 | Propagate requested/effective tool provenance and add direct/durable resolver, identity, persistence, and resume parity | Artifact/cache/dashboard and loop hash/resume tests prove tool-environment differentiation, legacy compatibility, and failure-before-start ordering | `workflows: persist execution provenance and tool identity` |
| Phase 3 — Adaptive command guidance | Step 5 | Teach plan generation/conversion/execution to classify and request only catalog-enforceable profiles, modes, and extension requirements | Cross-command contract review and representative generated-script parse smoke reject raw/unclassified/unsupported tool assumptions | `commands: add adaptive workflow orchestration guidance` |
| Phase 4 — Documentation and acceptance | Step 6 | Close public docs/types/tests and global proof of actual direct/durable surfaces | Package gate, root checks, actual-session direct/durable tool matrix, semantic review, and hygiene pass or skips are justified | `workflows: document and validate adaptive orchestration` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `adaptive_workflow_orchestration`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase, with a read-only independent amendment validator before Phase 1, role/risk-aware implementation agents, separate mechanical validation and semantic review, a bounded repair loop, a structured phase report, and a primary-orchestrator Jujutsu commit before the next phase
- `phase-groups`:
  - Phase 0: `step-1-execution-contract`
  - Phase 1: independently validate the forward clarification, then `step-2-direct-agent-enforcement`
  - Phase 2: `step-3-observability-cache`, then `step-4-durable-loop-parity`
  - Phase 3: `step-5-command-orchestration`
  - Phase 4: `step-6-docs-acceptance`
- `parallel-safe-work`:
  - Read-only Pi model resolver, resource-loader, session allowlist, and extension-registration research.
  - Independent inventories of direct-agent, artifact/dashboard, loop, and command touchpoints.
  - Independent semantic review and validation analysis after edits stop.
  - Documentation consistency review against ambient types and examples.
- `parallel-unsafe-work`:
  - Changes to execution request/resolution, session factory, tool policy, or `workflow.ts`.
  - Changes to shared event/provenance, cache hashing, artifact schemas, or loop persistence.
  - Concurrent edits to the three command files while ownership is unclear.
  - Repair edits while validation/review is still running.
- `global-validation`:
  - `cd packages/workflows && npm test`
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
  - path-scoped Jujutsu diff/status/ownership review
- `global-stop-conditions`:
  - Phase 0 cannot be isolated and committed safely.
  - Pi cannot enforce a persistent session tool-name allowlist across built-ins, SDK/custom tools, startup extension registration, and dynamic extension registration.
  - A catalog-backed explicitly required tool cannot fail closed without exposing a broad raw-tool interface.
  - Requested/effective model, thinking, or tool settings cannot be distinguished reliably.
  - Cache/action identity cannot include the effective execution environment deterministically.
  - Durable compatibility or incomplete-write ordering remains ambiguous.
  - Command-file ownership cannot be isolated.
  - Validation fails after one ordinary and one explicitly justified semantic repair.
  - Scope expands into PAM, workspace isolation, approval UI, broad public capabilities, or provider benchmarking without approval.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-execution-contract` | 1 | Phase 0 | none | Decision record, public types, Phase 0 fixtures/tests, current Jujutsu state | Only the approved Phase 0 fileset if closure fixes are required | Contract/type fixtures, package build/test, ownership review | review only | Approved files cannot be isolated or accepted contract is disputed |
| `step-2-direct-agent-enforcement` | 2 | Phase 1 | `step-1-execution-contract` plus independent forward-clarification validation | `src/agent.ts`, `src/workflow.ts`, `src/tool-modes.ts`, `src/workflow-tool.ts`, Pi SDK/resource-loader sources, direct tests | Execution/tool-policy modules, direct session wiring, focused tests, dated decision-record addendum | Actual session model/thinking/tools matrix; targeted runtime/tool tests; build; package test; independent semantic review | research only | Per-session model, complete allowlisting, catalog failure semantics, or actual state proof cannot be established |
| `step-3-observability-cache` | 3 | Phase 2 | `step-2-direct-agent-enforcement` | Workflow events, artifacts, display, dashboard, run registry, cache tests | Event/artifact/display/dashboard/cache files and tests | Artifact/cache/dashboard/runtime tests for requested/effective names and deterministic identity | inventories only | Effective data is misleading, tool identity is nondeterministic, or cache identity remains stale-prone |
| `step-4-durable-loop-parity` | 4 | Phase 2 | Steps 2–3 | Loop types/runtime/store and all loop tests | Loop types/runtime/store/ambient types/tests | Direct/durable parity, loop runtime/store/schema/tool-mode, hash/resume, and pre-start ordering tests | no | Resolver/mode parity, hash/resume compatibility, or incomplete-write safety is ambiguous |
| `step-5-command-orchestration` | 5 | Phase 3 | Steps 1–4 | Three command files, runtime README/types, this plan | `commands/implementation-plan.md`, `commands/workflow-implement-plan.md`, `commands/workflow-from-plan.md` | Independent contract review; generated-script parse smoke | review only | Ownership unclear or commands require unsupported tools/settings |
| `step-6-docs-acceptance` | 6 | Phase 4 | Steps 2–5 | All changed code/tests/docs and testing guidance | README, ambient types, tool guidance, missing focused tests, justified test docs | Package test; root checks; actual-session tool assertions; hygiene | analysis only | Docs/runtime disagree or caused failures remain unresolved |

### Workflow conversion notes

- The initial manifest-extraction subagent reads only this plan and returns the current phase’s objective IDs, dependencies, owned edit scopes, validation commands, execution/tool risks, and stop conditions.
- `/workflow-implement-plan` launches one workflow per phase. Do not combine direct enforcement, provenance/durability, commands, and final acceptance into one run.
- Before Phase 1, the primary orchestrator closes the Phase 0 ownership/commit gate; then an independent read-only planning validator verifies this forward clarification, the baseline mode table, all fifteen rules, and plan metadata before a workflow edits code.
- Use `parallel(...)` only for read-only SDK/tool discovery research, independent touchpoint inventories, post-edit reviews, and documentation audits.
- Use a sequential `for ... of` loop for file-changing objectives. Within Phase 2, Step 3 must finish before Step 4.
- The Phase 1 validator inspects actual session model/thinking and `session.agent.state.tools` for read/verify/write/omitted/schema cases, built-ins, SDK/custom, startup and dynamically registered extensions, classified/unclassified cases, and nested-workflow exclusion; it separately attempts to disprove both enforcement claims.
- The Phase 2 validator checks requested/effective provenance, sorted requested/effective names, tool-policy/environment identity, direct cache and durable action hashes, legacy persisted-action compatibility, direct/durable semantic parity, and failure-before-start ordering.
- The Phase 3 validator compares all commands with the implemented runtime and rejects scripts that request unsupported thinking levels, raw/unclassified extension tools, unsupported catalog requirements, or false mode semantics.
- Run one ordinary repair for localized defects and at most one stronger-profile repair for genuine semantic ambiguity. Stop on ownership, auth, SDK, tool-policy, migration, or repeated validation failures.
- Final synthesis reconciles mechanical checks, semantic review, changed files, compatibility decisions, skipped validation, and Jujutsu status.
- Workflow subagents never commit. Only the primary orchestrator commits an explicit fileset after successful validation.
- Resulting implementation workflows write only approved phase files. `--dry-run`/`--review-only` workflows remain non-mutating.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- `approval-policy`: require approval before Phase 1 production changes and any scope expansion; first close the Phase 0 ownership/commit gate and independently validate the forward clarification/baseline policy/all fifteen rules
- `fresh-session-execution`: fresh session per phase plus an independent fresh validation session
- `phase-checkpoints`: checkpoint after every phase report and Jujutsu commit
- `phase-commit-policy`: primary orchestrator only, explicit filesets, never include unrelated changes
- `max-iterations`: one implementation attempt, one ordinary repair, and at most one explicitly escalated semantic repair per phase
- `checkpoint-guidance`: persist objective status, requested/effective model/thinking/profile/mode, catalog requirements, requested/effective tools, tool-policy/environment identity, actual-session evidence, validation evidence, changed files, ownership findings, and stop reason

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-execution-contract` | `docs/decisions/adaptive-workflow-execution-contract.md`, `packages/workflows/types/workflow.d.ts`, Phase 0 fixtures/tests | `packages/workflows/README.md`, Pi model docs | Contract/type tests, build, ownership gate | Phase 0 files cannot be isolated or contract is disputed |
| `step-2-direct-agent-enforcement` | This plan’s forward clarification, `packages/workflows/src/agent.ts`, `src/workflow.ts`, `src/tool-modes.ts`, package SDK `core/sdk.js`, `core/agent-session.js`, and `resource-loader.js` | `src/workflow-tool.ts`, direct tests, Pi SDK/extensions docs | Actual session model/thinking/tool matrix, build, package test, semantic review | No safe deep resolver/session/tool-allowlist/catalog seam or no actual-state proof |
| `step-3-observability-cache` | `packages/workflows/src/artifacts.ts`, `src/display.ts`, `src/workflow-tool.ts`, `src/run-registry.ts`, execution resolver | `src/dashboard-server.ts`, artifact/dashboard tests | Requested/effective name/provenance, cache, dashboard tests | Actual settings cannot be reported or fingerprinted honestly |
| `step-4-durable-loop-parity` | `packages/workflows/src/loop-types.ts`, `src/loop.ts`, `src/loop-store.ts`, shared execution resolver | Loop tests, ambient types | Direct/durable parity, loop runtime/store/schema/tool-mode/hash/resume tests | Mode/resolver parity or resume/hash/incomplete-write ambiguity |
| `step-5-command-orchestration` | Three command files | Workflow README/types and this plan | Command contract review and script parse smoke | Command ownership unclear or unsupported runtime promise |
| `step-6-docs-acceptance` | Workflow README/types/tool guidance and all changed tests | `TESTING.md`, root/package manifests | Package test, root checks, actual-session proof, hygiene | Docs/runtime disagreement or caused failure |

## Phase 0 — Contract and baseline

# Step 1 — Freeze the execution-profile and model/thinking contract

## Objective ID

`step-1-execution-contract`

## Description

Freeze the generic requested/effective model, thinking-level, and profile vocabulary before session enforcement. Phase 0 is implemented in the current working copy and its decision record is accepted, but its explicit-fileset ownership/commit gate remains unresolved. Phase 1 adds a forward contract addendum for complete tool-surface semantics rather than rewriting Phase 0 history.

## Dependencies

- Current package-resolved Pi `0.78.0` model/thinking behavior.
- Existing workflow parser, direct-agent option, cache/event, and loop-action shapes.
- Explicit ownership isolation for the approved Phase 0 files.

## Parallelization and edit-safety

Only read-only review may parallelize. Any closure edit is serialized and limited to the approved Phase 0 fileset. Do not absorb unrelated `agent.ts`, dashboard, run-registry, or other-session changes into Phase 0.

## Inputs / files to read

- `docs/decisions/adaptive-workflow-execution-contract.md`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/index.ts`
- `packages/workflows/types/workflow.d.ts`
- Phase 0 runtime/type fixtures and tests
- Pi package model/thinking types and docs
- Current Jujutsu ownership/diff

## Outputs / files to change

Only if closure repairs are necessary:

- `docs/decisions/adaptive-workflow-execution-contract.md`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/index.ts`
- `packages/workflows/types/workflow.d.ts`
- `packages/workflows/tests/workflow-runtime.test.ts`
- `packages/workflows/tests/workflow-types.test.ts`
- `packages/workflows/tests/fixtures/workflow-execution-options.legacy.ts`
- `packages/workflows/tests/fixtures/workflow-execution-options.valid.ts`
- `packages/workflows/tests/fixtures/workflow-thinking-level.invalid.ts`

## Decision context

The accepted decision record distinguishes execution request from actual session resolution, keeps `executionProfile` descriptive, and adopts the package-authoritative six thinking levels. It intentionally defers session enforcement, provenance/cache changes, and durable-loop changes.

## Recommendation

Preserve the accepted Phase 0 contract and close only its ownership/commit gate. Record the complete tool-surface contract as an additive Phase 1 decision because the newly discovered `DefaultResourceLoader`/extension-tool behavior changes enforcement scope, not Phase 0’s model/thinking vocabulary.

## Execution steps

1. Reconcile current Phase 0 paths with ownership and existing session attribution.
2. Rerun the focused runtime/type fixtures if the commit gate has not already captured trustworthy evidence.
3. Confirm the accepted levels are `off | minimal | low | medium | high | xhigh`, with `max` rejected.
4. Confirm legacy direct `agent()` calls without new fields remain valid.
5. Review only the approved path-scoped diff.
6. Produce a closure report with `safeToCommit` and an explicit fileset.
7. Have the primary orchestrator commit the approved files only.

## Acceptance criteria

- The decision record is accepted and internally consistent.
- Public direct-agent staged options include `model`, `thinkingLevel`, and `executionProfile`.
- All six supported levels pass and `max` fails in deterministic fixtures.
- Legacy calls remain valid.
- No session enforcement, provenance/cache, loop, command, or unrelated files enter the Phase 0 commit.
- Focused tests/build and independent ownership review pass.
- The Phase 0 explicit-fileset commit exists before Phase 1 starts.

## Stop conditions

- Any approved path has unresolved ownership or cannot be isolated.
- The package-resolved thinking vocabulary is disputed.
- Closure requires session enforcement, provenance, loop, command, or unrelated repairs.
- Validation fails after the bounded repair allowance.

## Validation evidence

- [x] Decision record created: `docs/decisions/adaptive-workflow-execution-contract.md`
- [x] Six-level contract and invalid-`max` fixtures implemented in the current working copy
- [x] Post-repair checks were reported as passing by the Phase 0 work
- [ ] Checks independently rerun at the final ownership/commit boundary
- [ ] Explicit-fileset ownership review completed
- [ ] Phase 0 committed as `workflows: define adaptive execution contract`
- [ ] Final Phase 0 `jj status` recorded

## Phase 1 — Direct execution and effective tool surface

# Step 2 — Enforce direct-agent model, thinking, and complete tool settings

## Objective ID

`step-2-direct-agent-enforcement`

## Description

Replace prompt-only model guidance and partial custom-tool replacement with one shared execution/environment resolver that configures the actual Pi subagent session. Direct agents must resolve and enforce model, thinking level, execution-profile/default selection, and the complete effective session tool surface: the resolved model object and thinking level reach Pi, while profile/mode/required-versus-effective tool provenance is resolved before launch and carried forward to Phase 2.

## Dependencies

- Step 1 accepted and committed, plus an independent read-only validation of the Phase 1 forward clarification.
- Pi `ModelRegistry`, resolver helpers, `DefaultResourceLoader`, and `createAgentSession({tools})` behavior confirmed against package `0.78.0`.
- A deterministic model-registry/session-factory/resource-environment seam that can prove actual session state without a live provider.
- A generic, conservative, injected extension-tool catalog/classification contract with catalog-backed required-tool entries.

## Parallelization and edit-safety

Read-only research may independently inspect model resolution, resource loading, active-tool filtering, and test seams. Contract/addendum and production writes are serialized because session construction, tool policy, and execution resolution form one seam.

## Inputs / files to read

- `docs/decisions/adaptive-workflow-execution-contract.md`
- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/tool-modes.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/src/index.ts`
- direct runtime/tool/type tests
- Pi SDK/extensions docs and package-resolved `sdk.js`, `sdk.d.ts`, `agent-session.js`, and `resource-loader.js`

## Outputs / files to change

- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/tool-modes.ts`
- `packages/workflows/src/workflow-tool.ts` and `src/index.ts` only as required for injected context/config
- A focused deep module such as `src/execution-resolution.ts` and/or `src/tool-policy.ts`
- Direct runtime/session/tool tests and fake extension fixtures
- A mandatory clearly dated Phase 1 tool-surface addendum in `docs/decisions/adaptive-workflow-execution-contract.md`; do not rewrite accepted Phase 0 text/evidence
- Public types only if the accepted narrow interface requires adjustment; never expose `ResourceLoader`, raw custom-tool composition, provider credentials, extension objects, or Jujutsu types

## Decision context

`WorkflowAgent` currently calls `createAgentSession()` without a complete name allowlist. Pi’s default resource loader can discover extensions and skills, combines extension tools with SDK/custom tools, and activates them. Bootstrap evidence establishes that `replaceTools: true` changes only the workflow-supplied `customTools` composition, while Pi `0.78.0` `tools?: string[]` is the persistent allowlist across built-ins, SDK/custom tools, startup extension registration, and dynamic registration. Therefore an explicit `read` mode can still expose a mutating extension tool today. Existing `isolation` and prompt guidance do not enforce a tool boundary.

## Recommendation

Create a side-effect-free deep internal seam conceptually equivalent to `resolveExecution(request, context) -> ResolvedExecution`, shared without semantic drift by durable loops in Phase 2. It resolves dimension-by-dimension precedence, model reference/availability/auth, thinking compatibility, explicit fallback behavior, baseline mode policy, catalog-backed extension requirements, requested/effective names, deterministic policy/environment identity, and structured errors before any cache/session/start side effect. Keep the public workflow-script interface limited to `model`, `thinkingLevel`, `executionProfile`, `mode`, schema, and existing options. An injected/versioned internal catalog—not a raw public `tools` allow/deny language—maps deterministic requirement identifiers and generic extension classifications to resolved names. Explicit modes include only their built-ins and classified extensions. Pass the complete sorted names to Pi’s session `tools` allowlist, exclude `workflow` from every workflow-created subagent, and allow skill discovery only as non-authoritative instructions.

## Execution steps

1. Confirm and fixture the bootstrap fact: Pi’s `tools` allowlist controls built-ins, SDK/custom tools, startup extension tools, and tools registered after session startup; `replaceTools` alone does not.
2. Define normalized requested/effective execution structures with independent profile/default precedence, model, thinking, requested mode, catalog-backed required-tool entries, sorted requested/effective tool names, policy/environment version/fingerprint, selection reason, and escalation reason.
3. Implement `resolveExecution(request, context) -> ResolvedExecution` as a deterministic, side-effect-free resolver with injected model registry, catalog, discovery/session adapters, and parent defaults. Do not expose those adapters or their credentials through workflow-script options.
4. Resolve model references and availability/authentication, thinking-map compatibility, invalid/conflicting requests, and explicit fallback before session creation. Explicit requests fail closed unless a later explicit fallback contract is added; omission alone may inherit the corresponding parent/default dimension.
5. Define stable structured errors for invalid profile/mode/model/thinking requests plus `unknown_tool`, `tool_unavailable`, `tool_unclassified`, `tool_denied_by_mode`, `tool_discovery_failed`, and `tool_surface_mismatch`; catalog-backed explicitly required tools must never be silently dropped.
6. Add a generic injectable tool-policy catalog/classifier. Its production default is conservative: no extension tool is admitted under an explicit mode unless deterministically classified for that mode; it must not encode repository task roles or Jujutsu semantics.
7. Implement the baseline mode policy exactly: omitted mode preserves documented legacy discovery but excludes `workflow`; `read` admits read built-ins plus classified read-safe extensions; `verify` admits that read surface plus Bash and classified verify-safe extensions; `write` admits coding built-ins plus classified write-permitted extensions; every explicit mode excludes unclassified extensions and `workflow`.
8. Add `structured_output` exactly when a schema is present, include it in the allowlist, and ensure skills cannot activate a denied tool.
9. Resolve model, thinking, profile, mode, requirements, and complete allowlisted names before direct cache lookup, session creation, and agent-start recording. Keep the resolver reusable so Phase 2 can apply the identical ordering before durable action-start persistence.
10. Pass the resolved model object, thinking level, complete effective tool-name allowlist, and only internal model/resource context into `createAgentSession()` without mutating the parent session; make the session-factory seam injectable for deterministic input and actual-state tests.
11. Prove dynamically registered unlisted extension tools remain inactive through Pi’s persistent allowed-name filtering, including after startup discovery.
12. Preserve cancellation, structured output, concurrency, artifacts, legacy direct calls, and documented omitted-mode discovery; remove/reword prompt-only “Requested model” or “Requested isolation” text that could masquerade as enforcement.
13. Add deterministic fake-registry/fake-session/fake-extension or dummy-model tests for explicit model/thinking forwarding, omitted inheritance, unknown/unavailable/unauthenticated model, unsupported thinking, no silent fallback, structured-output regression, and cancellation regression.
14. Add actual-session mode-matrix tests for `read`, `verify`, `write`, omitted mode, schema output, mutating/unclassified extension exclusion, classified read-safe admission, `workflow` exclusion, and startup/dynamic registration filtering.
15. Include integration-style assertions against `session.agent.state.tools` or an equivalent actual session-level surface; helper/input-only assertions are insufficient.
16. Append the dated Phase 1 tool-surface decision addendum and have an independent semantic reviewer attempt to disprove both actual-session model/thinking enforcement and complete effective tool-surface enforcement.

## Acceptance criteria

- Direct `agent()` calls resolve supported model/thinking/profile settings and modes through the one shared resolver; the public script interface remains narrow.
- The actual session receives the resolved model object and effective thinking level, and its tool names exactly match the complete resolved allowlist.
- Actual-session tests prove the `read`, `verify`, `write`, omitted-mode, and schema surfaces across built-ins, SDK/custom tools, startup extensions, and dynamically registered extensions.
- A mutating or unclassified extension tool is absent from `read`; a classified read-safe extension tool may be admitted without hard-coded repository semantics.
- `structured_output` exists for schema agents and is absent when not needed; skills cannot widen the effective surface.
- Nested `workflow` is unavailable to every workflow-created subagent, while mode omission remains documented legacy compatibility rather than a safety claim.
- Explicit invalid profile/mode/model/thinking and unavailable/unknown/unclassified/mode-denied required-tool requests fail actionably without silent fallback or omission.
- Resolution finishes before direct cache lookup, session creation, and visible start events, and leaves a reusable ordering contract for durable pre-start resolution.
- Fake/injected tests require no live provider and preserve cancellation, concurrency, structured-output, artifacts, and legacy direct calls.
- Targeted runtime/tool tests, `cd packages/workflows && npm run build`, `cd packages/workflows && npm test`, and independent semantic review pass.

## Stop conditions

- Pi’s session allowlist cannot constrain built-ins, SDK/custom tools, startup extensions, or dynamically registered extensions.
- Model resolution requires unsafe parent/global mutation, or resolution cannot complete before direct cache/session/start side effects.
- The classifier or catalog-backed required-tool path would require hard-coded repository task semantics, Jujutsu semantics, or a broad public raw-tool/capability language.
- The implementation cannot inspect and prove actual session tools deterministically, or an explicitly required unavailable/unknown/unclassified/mode-denied tool cannot fail closed.
- Excluding nested workflow, preserving mode-omitted compatibility, or keeping skills non-authoritative requires an unresolved product decision.
- Scope expands into skill filtering, worktree isolation, a public capability language, or custom-provider changes.
- Ownership of required Phase 1 files cannot be isolated.

## Current implementation snapshot — Phase 1 runtime mostly implemented

> Status reconciled 2026-07-10. This is not Phase 1 acceptance: focused gaps and unchecked validation evidence below still gate completion and a Phase 1 closure report.

Implemented in the current working copy:

- [x] Direct-agent `model`, `thinkingLevel`, `executionProfile`, `mode`, and catalog-backed requirements reach shared preflight and session construction.
- [x] `resolveExecution(request, context) -> ResolvedExecution` applies profile/default/parent precedence, resolves Pi model references, validates authentication/thinking support, classifies explicit-mode extension tools, and produces requested/selected/effective provenance plus a deterministic tool-environment fingerprint.
- [x] `WorkflowAgent.createSession()` passes the resolved model, thinking level, and exact explicit `tools` allowlist to `createAgentSession()` and rejects actual model/thinking/tool-source mismatches.
- [x] Explicit `read`, `verify`, and `write` built-in profiles are defined; omitted mode preserves Pi legacy discovery while excluding recursive `workflow` access.
- [x] Schema agents add `structured_output` to the explicit allowlist only when required.
- [x] Session-level tests inspect actual tools for explicit modes, classified/unclassified extensions, SDK custom tools, startup/dynamic exclusion, schema output, legacy discovery, nested-workflow exclusion, and direct skill non-authority.
- [x] Direct resolution occurs before artifact reservation, cache lookup, session creation, and visible start events.
- [x] Package-local formatting/build/unit gates pass in the audited working copy.

Still required before Phase 1 is complete:

- [ ] Add `tool_discovery_failed` to the structured resolution error contract and test deterministic discovery failure.
- [ ] Complete and clearly enumerate the consolidated actual-session source/mode matrix, including dynamic registration across the required explicit modes rather than relying on separate partial cases.
- [ ] Resolve and document the public catalog-requirement naming/type ambiguity around `requiredTools`.
- [ ] Confirm the dated Phase 1 decision-record addendum and independent forward-clarification validator evidence.
- [ ] Complete the independent semantic review and record the documented package validation command/results, ownership summary, exact phase fileset, skipped checks, and risks.

## Validation evidence

- [ ] Independent forward-clarification/planning-validator result:
- [ ] Pi `tools` allowlist evidence for built-ins, SDK/custom, startup, and dynamic extensions:
- [ ] Actual `session.agent.state.tools` read/verify/write/omitted/schema assertions:
- [ ] Mutating/unclassified exclusion and classified-safe admission cases:
- [ ] Nested workflow and skill-non-authority cases:
- [ ] Model/thinking/profile/mode error, auth/availability, inheritance, and no-fallback cases:
- [ ] Structured-output and cancellation regression cases:
- [ ] Targeted runtime/tool test command/result:
- [ ] `cd packages/workflows && npm run build` result:
- [ ] `cd packages/workflows && npm test` result:
- [ ] Independent semantic review result for both enforcement claims:
- [ ] Amended-plan summary, exact mode/tool semantics, actual-session evidence, and explicit phase fileset:
- [ ] Important diff and ownership summary:
- [ ] Skipped validation/reason:

## Phase 2 — Provenance and durability

# Step 3 — Propagate requested/effective provenance and safe cache identity

## Objective ID

`step-3-observability-cache`

## Description

Make actual execution choices—including the complete tool surface—visible and auditable in workflow events, artifacts, dashboard snapshots, summaries, and direct read-cache identity. Parent metadata or requested labels must never masquerade as effective session state.

## Dependencies

- Step 2 produces stable requested/effective resolution before session launch.
- The tool-policy catalog/fingerprint and actual session-surface verification are defined.
- Step 1 defines compatibility and error semantics.

## Parallelization and edit-safety

Read-only inventories of artifact, dashboard, display, event, and cache paths may parallelize. Production changes are serialized around the shared provenance schema. UI/tests may split only after that schema is frozen and edit scopes are disjoint.

## Inputs / files to read

- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/src/artifacts.ts`
- `packages/workflows/src/display.ts`
- `packages/workflows/src/run-registry.ts`
- `packages/workflows/src/dashboard-server.ts`
- execution resolution/tool-policy modules
- artifact, dashboard, display, registry, and runtime tests

## Outputs / files to change

- The files above as required
- `packages/workflows/types/workflow.d.ts`
- Artifact/cache/dashboard/display/runtime tests
- Decision record/README only where schema compatibility must be documented now

## Decision context

The old dashboard can seed subagent rows from parent metadata and the direct cache identity previously used a requested model string. Once tool surfaces vary, names and policy identity are also correctness inputs: two read agents with different effective tools must not share a cache record merely because their prompts and models match.

## Recommendation

Use additive, explicitly named requested/effective provenance. Record catalog-backed requested tool requirements/names separately from sorted effective tool names, plus a deterministic tool-policy/environment fingerprint sufficient to distinguish meaningfully different execution environments. Include effective provider/model/thinking/tools and relevant declared profile/mode/requirement identity in cache hashing only after resolution. Keep reuse off by default and do not claim that a tool-name or policy fingerprint detects workspace content changes or invisible same-name tool implementation changes.

## Execution steps

1. Extend resolution/start/end event contracts with requested/effective model, thinking, profile, mode, catalog-backed required-tool entries, requested/effective tool names, policy/environment fingerprint, and selection/escalation/error reasons.
2. Emit start state only after resolution and cache-key creation; represent structured resolution failure without displaying parent state as effective child state or recording a false started session.
3. Extend artifact manifests, agent summaries, and final workflow summaries additively or version them with an explicit migration rule.
4. Include effective provider/model/thinking, sorted effective tools, tool-policy/environment identity, declared profile/mode/catalog requirement identity, generated instructions, args hash, and cwd hash in direct read-cache identity.
5. Preserve `reuse: "off"` as the changing-worktree default.
6. Update dashboard/text display to prioritize effective values and clearly show requested differences.
7. Capture duration and available non-sensitive usage/outcome data only when reliable.
8. Add tests proving parent metadata cannot masquerade as an override and different tool surfaces cannot collide.
9. Add tests for stable identity when equivalent effective settings are sorted/normalized differently.
10. Review whether same-name tool implementation changes can be fingerprinted honestly; if not, document the limitation rather than inventing false precision.

## Acceptance criteria

- Requested tool requirements/names and effective model/thinking/profile/mode/tool settings are distinguishable in events, artifacts, summaries, dashboard/display state, and resolution failures.
- Dashboard rows reflect actual subagent settings, not parent defaults or requested fiction.
- Sorted effective tool names and policy/environment identity participate in cache identity.
- Different effective models, thinking levels, or tool surfaces do not collide.
- Equivalent normalized settings produce stable identity.
- Resolution failures are observable without cache lookup or recording a false started session.
- Legacy artifact readers tolerate additive fields or a documented version/migration exists.
- No hidden reasoning is persisted.
- Artifact, cache, display, registry, dashboard, and runtime tests pass.

## Stop conditions

- Effective settings cannot be known before cache/start behavior without creating misleading state, or requested/effective tool names cannot be represented distinctly.
- Artifact changes break readers without a compatibility decision.
- Tool-environment fingerprinting would claim guarantees the available metadata cannot provide.
- Usage telemetry requires retaining sensitive reasoning.
- Cache reuse still appears workspace-fresh without an explicit warning.

## Validation evidence

- [ ] Artifact/provenance tests:
- [ ] Cache model/thinking/requested-and-effective-tool differentiation tests:
- [ ] Stable normalization test:
- [ ] Dashboard/display effective-state tests:
- [ ] Resolution-before-cache/start case:
- [ ] Schema compatibility decision:
- [ ] Sensitive-data review:
- [ ] Important diff and Jujutsu summary:

# Step 4 — Add durable-loop execution and tool-surface parity

## Objective ID

`step-4-durable-loop-parity`

## Description

Extend durable-loop agent actions with the same model, thinking level, execution profile, optional/explicit mode semantics, complete tool resolution, provenance, and structured-error contract as direct agents while preserving deterministic action hashing, persisted compatibility, resume checks, and incomplete-write safety.

## Dependencies

- Step 2 shared execution/environment resolver.
- Step 3 provenance representation and identity rules.
- Existing durable store/action compatibility behavior.

## Parallelization and edit-safety

Serialized. Action types, normalization, resolution ordering, hashing, persistence, emitted events, ambient types, and compatibility form one seam.

## Inputs / files to read

- `packages/workflows/src/loop-types.ts`
- `packages/workflows/src/loop.ts`
- `packages/workflows/src/loop-store.ts`
- `packages/workflows/src/workflow.ts`
- execution resolution/tool-policy modules
- `packages/workflows/types/workflow.d.ts`
- all loop tests

## Outputs / files to change

- The files above
- Loop runtime/store/schema/tool-mode tests
- Dashboard/display tests if loop action metadata becomes visible there
- Decision/documentation records for persisted compatibility

## Decision context

Completed durable actions are reused by action hash, while incomplete write actions block automatic retry. Changing a model, thinking level, profile, mode, catalog requirement, effective tools, or tool-policy/environment version must not reuse an incompatible result. Existing persisted records must not silently be reinterpreted or reused under an incompatible tool environment. Conversely, a resolution failure before any session starts must not create an ambiguous incomplete write action.

## Recommendation

Reuse the exact direct-agent resolver and baseline mode policy—do not reimplement tool selection for loops. Include declared execution request, requested/effective tool data, and normalized effective execution identity in action records/hashes. Resolve before `writeActionStarted()` and before any session creation. Treat changed settings as a changed action contract requiring a new action key/version when current store semantics demand it. Preserve the existing block-on-unknown-write-side-effects rule for a session that actually started.

## Execution steps

1. Extend `AgentLoopAction`, normalized loop actions, records, and ambient declarations with `model`, `thinkingLevel`, and `executionProfile`; make a newly declared action’s `mode` optional so omission invokes the same documented legacy-discovery semantics as a direct agent, while historical records with an explicit mode retain their exact meaning.
2. Route action normalization and resolution through the exact shared direct-agent resolver, including catalog-backed required-tool entries, generic extension classification, schema `structured_output`, `workflow` exclusion, skill non-authority, and structured failure classes.
3. Resolve model/thinking/profile/mode/tools before cache/action identity creation, session creation, and `writeActionStarted()`; a failed pre-start resolution must not create an incomplete write record.
4. Pass the same effective model, thinking, and complete tool-name allowlist through the shared runner/session seam and prove the durable session’s actual tools match it.
5. Include declared request, requested/effective tool names, effective provider/model/thinking/mode, sorted tool names, and tool-policy/environment identity in action hashes and persisted records.
6. Define legacy persisted-action behavior and any action/store version bump: legacy explicit modes retain their historical meaning; an absent or changed tool environment is never silently treated as compatible.
7. Ensure changed model/thinking/profile/mode/catalog requirement/tools/policy cannot reuse old completed results.
8. Emit requested/effective metadata, fingerprint, and resolution failure state in loop events and dashboard state without leaking hidden reasoning.
9. Preserve incomplete write-action blocking for sessions that actually started and may have side effects.
10. Add tests for identical normalized reuse, changed-setting/tool-environment mismatch, explicit and omitted modes, legacy records, unavailable/unknown/unclassified/mode-denied requirements, failed resolution before start, interrupted write after start, and resumed loops.
11. Add direct/durable metamorphic tests proving semantically equivalent requests resolve to the same identity/surface and differing requests do not.

## Acceptance criteria

- Durable actions request and receive the same execution dimensions and baseline mode semantics as direct agents, through the exact shared resolver.
- Actual durable subagent tools match the resolved allowlist across explicit/omitted/schema and classified/unclassified extension cases.
- Changed model/thinking/profile/mode/catalog requirement/effective tools/policy cannot reuse an incompatible action, and an existing persisted action is never silently reused under an incompatible tool environment.
- Resolution failure before action/session start does not create an incomplete write record; interrupted write after session start remains blocked from automatic retry.
- Legacy/resume behavior, including explicit historical modes and any absent fields, is deterministic, versioned/migrated where required, and documented.
- Loop events/dashboard expose requested/effective settings, names, fingerprints, and failures without false started state or hidden reasoning.
- Direct/durable parity, runtime, store, schema, tool-mode, hash/resume, and actual-session tests pass.

## Stop conditions

- Existing persisted loops cannot be interpreted safely without an approved version/migration decision, or missing/changed tool environment would be silently treated as compatible.
- Action identity cannot distinguish requested/effective execution and tool environment deterministically.
- Resolution ordering cannot avoid false cache/session/action-start records or direct/durable mode semantics diverge.
- Incomplete-write safeguards regress.
- Work requires parallel loop actions, approval gates, or exactly-once effects.

## Validation evidence

- [ ] Loop runtime/store/schema/tool-mode and actual durable-session tests:
- [ ] Direct/durable resolver, omitted-mode, schema, and classification parity evidence:
- [ ] Action hash differentiation for effective tool environment evidence:
- [ ] Legacy/resume/version compatibility evidence:
- [ ] Pre-cache/session/action-start resolution failure evidence:
- [ ] Incomplete-write safety evidence:
- [ ] Independent semantic review:
- [ ] Important diff and Jujutsu summary:

## Phase 3 — Adaptive command guidance

# Step 5 — Update the implementation-plan command chain

## Objective ID

`step-5-command-orchestration`

## Description

Update plan generation, plan conversion, and phased implementation commands to classify objectives by role/risk, select configurable execution profiles, and request only mode/tool surfaces and catalog-backed extension requirements that the runtime can actually enforce. Keep mechanical validation separate from semantic review and apply bounded cause-aware escalation.

## Dependencies

- Step 1 terminology and profile contract.
- Steps 2–4 direct/durable enforcement and public documentation sufficient for command authors.
- Explicit ownership review of all command files.

## Parallelization and edit-safety

Independent read-only reviews of the three commands may parallelize. Actual command edits are serialized and reconciled as one contract, especially where pre-existing changes exist.

## Inputs / files to read

- `commands/implementation-plan.md`
- `commands/workflow-implement-plan.md`
- `commands/workflow-from-plan.md`
- `packages/workflows/README.md`
- `packages/workflows/types/workflow.d.ts`
- Runtime execution/tool-policy docs and this plan’s profile table

## Outputs / files to change

- The three command files
- Optional focused generated-script fixture/example only if it improves deterministic semantic validation

## Decision context

The command chain currently specifies phase-scoped workflows but lacks enforceable adaptive execution. Generated agents must not assume that a mode grants arbitrary extension tools. If a role requires an extension tool, the selected runtime configuration must classify it for that mode; otherwise generation stops or uses an approved alternative. Commands must not describe legacy mode omission as a safety boundary.

## Recommendation

Add a compact role/risk/profile/mode manifest. Require every generated agent to declare a unique label, `mode`, `executionProfile`, supported model/thinking request or deterministic profile mapping, and—only where needed—a catalog-backed extension requirement. Keep selection rationale and requested/effective results visible. Do not emit raw arbitrary tool allowlists, custom-tool definitions, or `workflow` authority. If an extension requirement cannot be classified/admitted by the implemented catalog/mode, generation stops or passes the needed context through approved args/artifacts rather than claiming tool access.

## Execution steps

1. Add an adaptive orchestration contract to `implementation-plan.md` covering role, risk, profile, mode, catalog-backed extension requirements, requested/effective provenance, escalation, and validation/review split.
2. Require plans to identify extension-tool requirements separately from mode, distinguish them from raw tool names, and stop if the implemented runtime catalog cannot classify/admit them for the selected mode.
3. Add bootstrap, plan-synthesis, phase, validation, review, repair, and synthesis defaults to `workflow-implement-plan.md`, including preflight extraction of supported profiles/modes/catalog requirements and an explicit failure/repair ceiling.
4. Require preflight classification before launching file-changing agents; subagents do not self-switch models, widen tools, turn legacy omission into a safety claim, or request nested workflow authority.
5. Define one routine repair and at most one stronger semantic repair; external/tool/auth/ownership/model-resolution failures stop rather than escalate.
6. Require phase reports to include requested/effective model, thinking, profile, mode, catalog requirements, requested/effective tool names, tool-policy/environment identity, rationale, actual-session evidence where applicable, and skipped checks.
7. Update `workflow-from-plan.md` globals, schemas, examples, null handling, and supported execution fields to match runtime exactly, without inventing a raw public `tools` interface.
8. Keep scouting reuse off and document stale-workspace risk, legacy-mode compatibility, and verify/Bash non-sandbox limitations.
9. Separate mechanical test validation from semantic review and ensure reviewers use only enforceable read/verify surfaces.
10. Include ambiguity, blast radius, reversibility, security, concurrency, persistence/protocol, validation weakness, tool authority, and ownership in risk signals.
11. Ensure generated agents never receive nested workflow authority; skills may inform instructions but cannot promise denied tools.
12. Run representative generated-script parser/contract smokes for valid profiles/modes, rejected unsupported requirements, and actual runtime field parity.
13. Independently review all three commands for contradictions, raw-tool leakage, unsupported runtime promises, and disagreement with the fifteen enforcement rules.

## Acceptance criteria

- All commands share model/thinking/profile/mode/catalog-requirement/requested-effective-tool terminology.
- Generated scripts use only supported six-level thinking values and implemented fields; they never invent a raw `tools` public API.
- Selection occurs per objective/agent role, not only per phase, and a profile/mode never assumes arbitrary extension authority.
- Explicit modes never assume unclassified extension-tool access; unavailable/unknown/unclassified/mode-denied catalog requirements stop/fail closed rather than disappear.
- Mechanical validation and semantic review are separate, and their modes/profile choices respect the runtime surface (including verify/Bash caveats).
- Escalation is bounded, cause-aware, and reported.
- Runtime remains generic; command policy does not leak task or Jujutsu semantics into prompt inference.
- Read reuse remains conservative; omitted mode is described only as legacy compatibility; nested workflow is not requested; skills do not grant denied tools.
- Representative scripts parse and satisfy runtime invariants for valid and rejected tool requirements.
- Pre-existing command changes are preserved and attributed.

## Stop conditions

- Command ownership cannot be established.
- Runtime differs materially from the accepted execution/tool contract.
- An example requires unsupported thinking, raw-tool/capability metadata, catalog requirement, tool access, false legacy-mode safety, or recursion.
- Adaptive rules require unresolved fallback/cost/product decisions.

## Validation evidence

- [ ] Ownership baseline for each command:
- [ ] Cross-command semantic review:
- [ ] Generated-script parse/contract smoke:
- [ ] Valid and rejected model/thinking/profile/mode/catalog-requirement examples:
- [ ] Legacy-mode, verify/Bash, skill-non-authority, and nested-workflow exclusion review:
- [ ] Important diff summary:
- [ ] Skipped validation/reason:
- [ ] Final command-phase Jujutsu status:

## Phase 4 — Documentation and acceptance

# Step 6 — Complete public documentation and deterministic acceptance

## Objective ID

`step-6-docs-acceptance`

## Description

Align README, ambient workflow types, tool prompt guidance, decision records, artifacts/dashboard behavior, tests, and command examples; then run package-local and repository-wide deterministic acceptance checks that prove the complete actual Pi session tool surface and direct/durable semantic parity.

## Dependencies

- Steps 2–5 complete and committed.
- All bounded repairs resolved.
- No unresolved artifact, cache, tool-policy, or persisted-loop compatibility issue.

## Parallelization and edit-safety

Documentation review, test-gap analysis, and semantic audit may parallelize after production edits stop. Final fixes and validation are serialized. Tests sharing artifact/loop roots must use isolated temporary locations.

## Inputs / files to read

- Every changed file from Steps 1–5
- `packages/workflows/README.md`
- `packages/workflows/types/workflow.d.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/package.json`
- `TESTING.md`
- Root `package.json`
- Decision record and all command files

## Outputs / files to change

- README, ambient types, workflow tool guidance, and decision-record status
- Missing deterministic tests under `packages/workflows/tests/`
- Root/package scripts or testing docs only when narrowly required and ownership-safe
- This plan’s evidence/status fields if project convention permits closure updates

## Decision context

The public contract must distinguish exact tool allowlisting from an OS sandbox, explicit modes from legacy discovery, and `verify` from hard non-mutation. Root scripts currently omit workflows package validation, so `cd packages/workflows && npm test` remains mandatory. Required behavior must be proved with fake/SDK sessions, not real models.

## Recommendation

Document the forward clarification exactly: requested/effective model/thinking/profile/mode/catalog requirements/tool names, complete session allowlisting, extension classification, legacy omission, verify/Bash limitation, structured output, nested-workflow exclusion, skill non-authority, cache/action identity limits, loop parity, and persisted compatibility. Add an end-to-end deterministic fake/SDK-session matrix for actual direct and durable tool state. Treat real-provider calls as optional canaries only.

## Execution steps

1. Update direct and durable examples in README, including omitted/read/verify/write/schema surfaces and the fact that verify/Bash is not sandboxed.
2. Align ambient types/comments with the exact narrow public runtime; document catalog-backed requirements without exposing raw `ResourceLoader`/custom-tool/provider/Jujutsu internals.
3. Update workflow tool prompt guidance for profiles, modes, catalog requirements, legacy behavior, skills, and nested-workflow exclusion.
4. Document requested/effective artifact/dashboard fields, sorted names, policy/environment fingerprint, cache/action identity, same-name-tool limits, and persisted compatibility caveats.
5. Add missing fake-registry/fake-extension/SDK-session tests for read/verify/write/omitted/schema, built-in/SDK/custom/startup/dynamic extensions, classification/failure cases, `workflow`/skills, direct/durable parity, and legacy persistence.
6. Run targeted tests and bounded repairs.
7. Run `cd packages/workflows && npm test`.
8. Run `bun run typecheck` and `bun run test`; precisely attribute unrelated failures.
9. Run `bash scripts/check-generated-artifacts.sh` and inspect Jujutsu status/diff.
10. Have an independent high-reasoning semantic reviewer attempt to disprove model/thinking enforcement, complete tool allowlisting, dynamic-registration filtering, structured-output retention, legacy-mode/verify/skill claims, cache/action identity, persisted compatibility, direct/durable parity, and command/runtime agreement.
11. Produce final evidence and closure report.

## Acceptance criteria

- Runtime, types, README, tool guidance, decision records, and all commands agree with the fifteen enforcement rules and baseline mode policy.
- Direct and durable model/thinking/profile/mode/catalog-requirement/tool settings are enforced, observable, and semantically identical where the same request is made.
- Actual session tests cover built-in, SDK/custom, startup extension, dynamic extension, read/verify/write/omitted/schema, classified/unclassified, failure, skills, and nested-workflow cases.
- Deterministic tests cover invalid/unavailable/unknown/mode-denied requests, inheritance, no fallback, resolution-before-side-effects, direct cache identity, durable action hashing/persistence/resume, and dashboard provenance.
- No required test uses a live model.
- Package build/test passes.
- Root checks pass or unrelated failures are precisely documented and accepted.
- Generated `.pi`, `.pdw`, artifact, or fixture noise is absent.
- Independent semantic review reports no unresolved critical/high issue.

## Stop conditions

- Package-local tests fail after the bounded repair loop.
- Documentation or commands promise behavior the runtime cannot prove.
- A mutating/unclassified/dynamic extension tool bypasses an explicit mode, `structured_output` disappears for a schema agent, a skill widens authority, or nested workflow remains available to a workflow-created subagent.
- A caused root failure cannot be repaired within scope.
- Real-provider behavior becomes required for correctness.
- Unrelated changes cannot be separated for final commits.

## Validation evidence

- [ ] Targeted direct/durable session/tool matrix tests:
- [ ] `cd packages/workflows && npm test`:
- [ ] `bun run typecheck`:
- [ ] `bun run test`:
- [ ] `bash scripts/check-generated-artifacts.sh`:
- [ ] Independent semantic review against all fifteen rules and baseline policy:
- [ ] Skipped real-provider canary/reason:
- [ ] Final Jujutsu ownership/status:
- [ ] Known risks/deferrals:

## Suggested implementation order summary

1. Reconcile and commit the accepted Phase 0 contract with its explicit fileset; preserve its accepted decisions/evidence.
2. Independently validate this Phase 1 forward clarification, baseline mode policy, all fifteen rules, and workflow-ready plan metadata before code changes.
3. Append the Phase 1 decision addendum and implement one deep direct `resolveExecution` seam for model/thinking/profile/mode/tool resolution.
4. Enforce actual model/thinking settings and the complete session tool allowlist, including built-in/SDK-custom/startup-dynamic extension filtering, schema output, skills, and nested-workflow exclusion.
5. Propagate requested/effective execution and tool provenance into artifacts, dashboard state, and direct cache identity.
6. Extend the exact resolver semantics to durable-loop actions, hashes, persistence, compatibility, and resume behavior.
7. Update all three commands only after runtime support is real; make them request only enforceable catalog-backed surfaces.
8. Align docs/types/tests and run package/root acceptance.

Do not move command guidance ahead of runtime support, call a mode enforceable before actual session-state tests prove it, or move tool-surface work into a Phase 3B.

## Agent prompt for phased execution

Implement `docs/plans/adaptive-workflow-model-orchestration-plan.md` one phase at a time with `/workflow-implement-plan`. First close the Phase 0 ownership/commit gate, then have an independent read-only validator verify the forward clarification, baseline mode policy, all fifteen rules, and plan metadata. For each later phase, extract only that phase’s objectives, inspect Jujutsu ownership, and use role/risk-aware profiles. Keep file-changing work sequential, separate mechanical validation from semantic review, and run one bounded repair loop. Phase 1 must prove actual `createAgentSession` model/thinking settings and complete `session.agent.state.tools` surfaces for built-in/SDK-custom/startup-dynamic extensions, read/verify/write/omitted/schema cases, classification failures, skills, and nested-workflow exclusion. Phase 2 must prove identical direct/durable semantics and identity/persistence ordering. Workflow subagents must not commit. Stop on ownership, SDK/tool-allowlist, catalog, compatibility, external, or repeated-validation failures. The primary orchestrator commits only explicit validated filesets.

## Agent prompt for dynamic workflow execution

Convert this plan with `/workflow-from-plan` into one workflow per phase. Start with structured current-phase extraction and, before Phase 1, an independent forward-clarification validator. Parallelize only read-only SDK/tool research and independent review; execute writes in dependency order. Every direct agent declares a unique label, `mode`, `executionProfile`, and supported model/thinking request, with `reuse: "off"` unless inputs are immutable. It may use only catalog-backed extension requirements that the implemented runtime can enforce—never raw tools, unclassified extensions, skill-granted authority, or nested workflow access. Use separate mechanical-validation and semantic-review agents. Record requested/effective model, thinking, profile, mode, catalog requirements, requested/effective tool names/policy/environment identity, selection/escalation rationale, actual-session evidence, and compatibility evidence. Permit one ordinary and one explicitly justified semantic repair, then stop. Never commit inside a workflow.

## Non-goals

- A public arbitrary tool/capability configuration language, raw script-supplied tool allow/deny lists, or public `ResourceLoader`/custom-tool/provider/Jujutsu plumbing.
- Automatically exposing every installed extension tool under explicit modes.
- Skill filtering or skill-based authority.
- Hard filesystem/process sandboxing or a guarantee that Bash cannot mutate.
- Nested workflow recursion or recursion budgets.
- Jujutsu workspace isolation, approval dashboards, or parallel durable actions.
- Automatic learned profile optimization or universal Sol/Terra/Luna quality claims.
- Silent cost optimization, hidden reasoning persistence, or replacement of Pi model/auth/provider configuration.
- Broad PAM integration or unrelated workflow/UI refactors.
- Resolving or committing unrelated current-working-copy changes.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Phase 0 files remain mixed with unrelated changes | Invalid checkpoint or lost work | Ownership review and explicit-fileset commit before Phase 1 |
| Forward clarification omits a rule or moves work late | Phase 1 implements an incomplete/incorrect contract | Independent plan validator checks all fifteen rules, baseline policy, Phase 1/2 placement, metadata, and no Phase 3B before code edits |
| Model string resolves ambiguously or lacks auth | Wrong model or late failure | Pi resolver/registry checks; explicit actionable failure |
| Unsupported thinking is clamped | Misleading quality assumptions | Validate six-level package contract; no silent clamp |
| `replaceTools` is mistaken for session confinement | Mutating extension tool reaches read agent | Resolve complete names and pass Pi `tools` allowlist; assert actual session state |
| Resolution occurs after cache/session/start side effects | False cache hit or false started action/session | Make `resolveExecution` side-effect-free and resolve before direct cache/session/start and durable action-start persistence; test ordering |
| Dynamic extension registration bypasses startup filtering | Capability escalation during a run | Verify persistent `allowedToolNames` behavior with an SDK-session fixture |
| Extension tool is unclassified or a required tool is silently dropped | Unknown side effects or misleading success | Exclude unclassified tools under explicit modes; use catalog-backed structured fail-closed errors |
| `structured_output` is omitted by allowlisting | Schema agent cannot terminate correctly | Include only for schema agents and test actual state |
| Nested workflow remains available | Unbounded recursive orchestration | Exclude `workflow` from every workflow-created subagent |
| Skill discovery widens authority | A prompt instruction bypasses the mode | Preserve skills as instructions only; enforce names at the actual session and test denial |
| Legacy mode is described as safe | False security claim | Preserve compatibility but label it unconfined/legacy |
| Same-name tool changes evade identity | Stale cache/action reuse | Include deterministic policy/environment fingerprint where honest; document limits |
| Parent metadata appears as child reality | False observability | Resolve before start and display effective session values |
| Direct/durable resolvers drift | The same request executes with different authority | Reuse the exact resolver and add direct/durable metamorphic/actual-session tests |
| Durable resolver failure records a started write | False unknown-side-effect state | Resolve before `writeActionStarted()`; test ordering |
| Persisted loop compatibility breaks | Unsafe or impossible resume | Version/hash compatibility decision, tool-environment identity, and legacy fixtures; never silently reuse incompatible records |
| Verify Bash mutates files | Validation contaminates implementation | Document limitation, prompt explicitly, inspect before/after diff |
| Cache reuses stale repository research | Wrong implementation context | Keep reuse off; workspace fingerprint deferred |
| External failure triggers stronger-model retry | Wasted cost/no progress | Cause-aware escalation; external/tool/auth failures stop |
| Real-model tests are flaky/costly | Unreliable gate | Fake registry/session/extensions and dummy model; canaries optional |
| Command edits overwrite existing work | User work lost | Serialized exact edits and hard ownership stop |
| Root checks omit workflows package | False green | Mandatory `cd packages/workflows && npm test` |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Phase 0 contract/evidence is preserved and isolated | Accepted decision record, explicit fileset, validation report, commit ID | pending commit gate |
| Forward clarification is complete before Phase 1 | Independent planning-validator report covers baseline policy, all fifteen rules, Phases 1–2 placement, metadata, and no Phase 3B | pending |
| Direct agents enforce requested model | Actual session/fake-session assertion of resolved model object | pending |
| Direct agents enforce requested thinking | Actual session input plus invalid/unsupported tests | pending |
| Six-level thinking contract is authoritative | Type/runtime fixtures reject `max` | implemented; commit pending |
| Legacy calls remain compatible | Regression fixture and runtime test | implemented; commit pending |
| Tool rule 1: explicit modes are complete surfaces | Actual `session.agent.state.tools` read/verify/write matrix, not `customTools`/helper-only tests | pending |
| Tool rule 2: resolution precedes side effects | Direct cache/session/start and durable cache/session/action-start ordering tests | pending |
| Tool rule 3: Pi allowlist covers every source | Fake/SDK-session tests for built-in, SDK/custom, startup-extension, and dynamic-extension tools | pending |
| Tool rule 4: schema preserves `structured_output` | Actual schema-session assertion and structured-result regression test | pending |
| Tool rule 5: nested `workflow` is excluded | Actual direct and durable negative assertions | pending |
| Tool rule 6: unclassified tools are excluded | Negative read/verify/write actual-session cases | pending |
| Tool rule 7: omitted mode preserves legacy discovery | Legacy direct/durable compatibility cases, documented recursion exclusion, and no false safety claim | pending |
| Tool rule 8: verify is non-sandboxed | README/command wording and verify-with-Bash behavior review | pending |
| Tool rule 9: direct/durable semantics match | Shared resolver evidence plus direct/durable metamorphic and actual-session tests | pending |
| Tool rule 10: requested/effective tools are distinct | Resolution/event/artifact/dashboard/display tests for requirements/names | pending |
| Tool rule 11: tool environment affects identity | Direct-cache collision/differentiation and durable hash tests for sorted names/fingerprint | pending |
| Tool rule 12: tests inspect actual session tools | Integration-style assertions against `session.agent.state.tools` or equivalent | pending |
| Tool rule 13: durable persistence is compatible | Legacy/resume/version tests prove incompatible environments are not silently reused | pending |
| Tool rule 14: explicit required-tool failures are actionable | Unknown/unavailable/unclassified/mode-denied catalog requirement tests and structured errors | pending |
| Tool rule 15: skills cannot grant denied tools | Discovery/skill fixture plus actual denied-tool assertion | pending |
| Classified safe extension tool may be admitted | Injected generic catalog positive test without repository/Jujutsu semantics | pending |
| Model/profile/mode error behavior has no silent fallback | Invalid/conflicting/unknown/unavailable/unauthenticated/unsupported test matrix | pending |
| Requested/effective execution provenance is observable | Event/artifact/summary/dashboard tests; no hidden reasoning retained | pending |
| Cache/action identity normalization is stable | Equivalent sorted/normalized setting tests | pending |
| Resolver failure precedes durable write start | Store/event ordering test | pending |
| Incomplete write safety remains intact | Existing and new interruption tests | pending |
| Mechanical validation and semantic review are separate | Command schemas/examples, Phase 1 review, and phase reports | pending |
| Objective-level adaptive profiles use only enforceable surfaces | All three commands agree; parser/contract smoke rejects raw/unsupported requirements | pending |
| Escalation is bounded and cause-aware | Command guidance and generated workflow smoke | pending |
| Runtime/types/docs/commands agree | Independent final contract review | pending |
| Package deterministic gate passes | `cd packages/workflows && npm run build`, targeted tests, and `cd packages/workflows && npm test` | pending |
| Repository-wide checks pass or are attributed | `bun run typecheck`, `bun run test` | pending |
| Generated artifact hygiene passes | Hygiene script and Jujutsu status | pending |
| Unrelated working-copy changes remain untouched | Path-scoped diff and ownership reports | pending |
