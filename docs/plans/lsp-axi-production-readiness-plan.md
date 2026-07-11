---
plan: LSP AXI production-ready protocol client, persistent sessions, and semantic navigation
status: proposed
owner: unassigned
last-updated: 2026-07-10
validation: deterministic fake-LSP protocol tests, BasedPyright integration tests, lifecycle/cancellation tests, package typechecks/tests, root local gate, and artifact hygiene
default-vcs: jj
workflow-ready: true
---

This plan deepens LSP AXI from a per-call BasedPyright wrapper into a production-ready, bounded, read-mostly semantic service. It assumes `packages/shared/src/lsp-axi` remains headless, `packages/lsp-axi` owns Pi lifecycle and tool schemas, Python/BasedPyright is the first production adapter, and additional languages are admitted only through explicit tested server profiles.

> **Claim to prove:** LSP AXI can maintain a correct cancellable workspace-scoped language-server session, survive protocol noise and server failure, expose truthful semantic navigation and diagnostics, and add languages through a narrow profile interface without arbitrary command execution or unbounded output.

## Before starting

Read completely:

1. `AGENTS.md`, `TESTING.md`, `packages/shared/AGENTS.md`
2. `packages/lsp-axi/AGENTS.md`, `README.md`, `index.ts`
3. `packages/shared/src/lsp-axi/index.ts`
4. `packages/lsp-axi/test/lsp-axi.test.ts`
5. Shared AXI path/bounds helpers
6. Workspace detection/toolchain APIs under `packages/shared/src/workspace-axi/`
7. Pi SDK lifecycle/tool cancellation docs
8. LSP 3.17 specification sections for lifecycle, JSON-RPC framing, cancellation, diagnostics, symbols, hover, definition, references, and workspace configuration
9. BasedPyright server configuration/startup documentation

Inspect `jj_dashboard({view:"current"})` and `jj_changes({mode:"ownership"})` before edits.

## Scope and ownership boundaries

- Shared owns protocol transport, server profiles, session service, normalized semantic results, bounds, and test adapters.
- Extension owns process-wide session acquisition/release, schemas, progress, configuration, and prompt guidance.
- Initial production profile is BasedPyright. TypeScript, Rust, Go, and Zig profiles are separately gated after the profile seam is accepted.
- Rename remains preview-only in this milestone; applying edits belongs to an explicit future guarded edit integration.
- No arbitrary server command strings, execute-command forwarding, or workspace mutation.

## Confirmed implementation decisions

1. Remove or implement every advertised mode; `view:"imports"` may not return a fabricated empty success.
2. Use persistent workspace-scoped sessions keyed by canonical root plus server profile/config fingerprint.
3. Session lifecycle is reference-counted, cancellable, restartable, and idle-bounded.
4. Implement a real JSON-RPC/LSP peer: responses, notifications, server requests, progress, cancellation, shutdown, stderr bounds, and framing limits.
5. Disk contents are opened as versioned documents; optional in-memory text adapters are additive.
6. First semantic expansion: diagnostics, definition/declaration, references, workspace/document symbols, hover, and import/document dependency summaries.
7. Results use stable normalized locations and typed statuses; unsupported capabilities fail explicitly.
8. Server profiles define fixed executable/argv discovery and capability mapping—never user shell strings.

## Open decisions to resolve first

- Process-wide registry versus extension-owned registry reused across extension instances; prefer process-wide keyed registry if workflow subagents require sharing.
- Whether BasedPyright is a package dependency, PATH prerequisite, or workspace-resolved binary.
- Exact first additional language profile; do not choose before telemetry/use-case evidence.

## Agent execution rules

- Run implementation through phase-scoped workflows under `/workflow-implement-plan`.
- The primary session orchestrates: launch workflows, review reports, request approvals, make validated phase Jujutsu commits, and decide continuation.
- Substantive research, edits, tests, reviews, repairs, and synthesis occur inside workflows.
- Implement dependencies sequentially; parallelize only read-only protocol/profile research or disjoint semantic adapters after transport contracts freeze.
- Do not start a dependent phase until acceptance passes or a deferral is recorded.
- After each step, validate, update docs/decision records, and inspect `jj status`/diff.
- Each phase invokes an independent validator, permits one ordinary and one protocol-focused repair, and returns a phase report.
- Only the primary orchestrator commits after phase validation; subagents never commit or collapse phases.
- Stop after the repair ceiling and report before continuing.

## Ground rule for every step and phase

1. Build a deterministic fake LSP server fixture; do not rely solely on an installed BasedPyright binary.
2. Validate with `bun run test:lsp-axi`, `bun run typecheck:lsp-axi`, `bun run typecheck:test:lsp-axi`, `bun run typecheck:shared`, and `bun run typecheck:test:shared`.
3. Add an opt-in/availability-aware real BasedPyright integration test without network/model dependencies.
4. Final acceptance runs `bun run test:local-gate` and artifact hygiene.
5. Test malformed/oversized frames, server requests, notifications, timeout, cancellation, crash/restart, stale documents, Windows/non-ASCII URIs, and shutdown leaks.
6. Independent validators review capability truthfulness and command/path safety as well as test results.
7. Phase reports include changed files, commands/results, skipped external-tool tests, protocol traces stripped of source content, decisions, diff, and `jj status`.

## Forbidden shortcuts

- No one-process-per-tool-call architecture after the lifecycle phase.
- No `any`-driven protocol handling without runtime validation at trust boundaries.
- No ignoring server requests or notifications.
- No success response for unsupported imports/capabilities.
- No unbounded stdout, stderr, message body, pending requests, or server count.
- No arbitrary executable/argv/tool command exposure.
- No applying rename/workspace edits in this milestone.
- No tests dependent only on a developer’s global BasedPyright.
- No workflow subagent commits, skipped independent validation, or all-phase mega-run.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---|---|---|---|---|
| 1 | `step-1-lsp-contract-harness` | pending | none | research only | decision record, fake server, types | frozen client/profile contract |
| 2 | `step-2-lsp-protocol-client` | pending | Step 1 | no | shared transport/tests | robust JSON-RPC/LSP peer |
| 3 | `step-3-lsp-session-lifecycle` | pending | Step 2 | no | shared service, extension lifecycle | persistent restartable sessions |
| 4 | `step-4-lsp-semantic-tools` | pending | Step 3 | adapters disjoint after types freeze | shared semantics, extension schemas/tests | truthful navigation/diagnostics/imports |
| 5 | `step-5-lsp-profiles-acceptance` | pending | Step 4 | profile research only | profile seam, docs/E2E | extensibility and closure |

## Phase execution groups

Each phase workflow implements the phase, invokes an independent validation agent, repairs localized failures within the allowed loop, and returns a phase report. The primary orchestrator performs the Jujutsu commit before the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Contract and harness | Step 1 | Freeze protocol/profile/result semantics and fake server | red harness and decision review pass | `lsp-axi: define production client contract` |
| Phase 1 — Protocol and lifecycle | Steps 2–3 | Build robust client and persistent workspace service | protocol, cancellation, restart, leak tests pass | `lsp-axi: add persistent protocol sessions` |
| Phase 2 — Semantic surface | Step 4 | Implement truthful imports/navigation/diagnostics | capability and semantic fixtures pass | `lsp-axi: expand semantic navigation tools` |
| Phase 3 — Profiles and acceptance | Step 5 | Prove profile seam, docs, integration, and root gates | BasedPyright integration and final review pass | `lsp-axi: validate production server profiles` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `lsp_axi_production_readiness`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: one workflow per phase with implementation agent(s), independent validation agent, repair loop, phase report, and primary-orchestrator Jujutsu commit
- `phase-groups`:
  - Phase 0: `step-1-lsp-contract-harness`
  - Phase 1: `step-2-lsp-protocol-client`, `step-3-lsp-session-lifecycle`
  - Phase 2: `step-4-lsp-semantic-tools`
  - Phase 3: `step-5-lsp-profiles-acceptance`
- `parallel-safe-work`: LSP spec/profile research; disjoint semantic adapters after normalized types freeze; final docs/test-gap review.
- `parallel-unsafe-work`: transport framing, pending-request lifecycle, registry/session keys, shared result types, extension schemas.
- `global-validation`: `bun run test:lsp-axi`; LSP/shared typechecks; `bun run test:shared`; `bun run test:local-gate`; hygiene script.
- `global-stop-conditions`: protocol peer cannot bound work; sessions leak; capability results are misleading; arbitrary commands are needed; ownership overlaps unrelated work.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-lsp-contract-harness` | 1 | Phase 0 | none | current shared/extension LSP | decision, fake server, staged types/tests | red protocol/capability tests | research only | lifecycle/profile contract unclear |
| `step-2-lsp-protocol-client` | 2 | Phase 1 | Step 1 | fake server, LSP spec | shared transport modules/tests | framing/request/notification/cancel tests | no | unbounded/deadlocking peer |
| `step-3-lsp-session-lifecycle` | 3 | Phase 1 | Step 2 | transport, Pi lifecycle docs | session registry/service, extension adapter/tests | reuse/restart/shutdown tests | no | process leaks or stale docs |
| `step-4-lsp-semantic-tools` | 4 | Phase 2 | Step 3 | normalized profile/service APIs | semantic modules, schemas, formatters/tests | fixture and capability tests | adapters only | server semantics cannot normalize |
| `step-5-lsp-profiles-acceptance` | 5 | Phase 3 | Step 4 | all changes/profile docs | profile docs/tests/README | real BasedPyright + root gates | research only | profile seam requires arbitrary argv |

### Workflow conversion notes

- Initial manifest agent extracts only the current phase contract, files, validation, ownership, and stop conditions.
- Run phases sequentially with `/workflow-implement-plan`; Step 2 precedes Step 3.
- Use `parallel(...)` for read-only spec/profile research and independent semantic fixture analysis.
- Use sequential `for ... of` for transport, lifecycle registry, normalized contracts, and extension schemas.
- Validators check Phase 0 red harness; Phase 1 protocol completeness/leaks; Phase 2 capability truthfulness; Phase 3 real profile compatibility/docs.
- Repair localized defects only; stop on architecture, security, or lifecycle uncertainty.
- Final synthesis checks package/root tests, skipped real-server checks, bounded resources, docs, hygiene, and ownership.
- Workflow subagents never commit; only the primary orchestrator commits validated phases.
- Resulting workflows write approved files unless explicitly converted review-only.

## Ralph workflow metadata

### Suggested workflow config

- `mode`: `research-plan-execute`
- approval policy: approve profile/dependency decisions and any new language before implementation
- fresh-session execution: fresh implementation and independent validation session per phase
- phase checkpoints: contract/profile versions, resource counters, changed files, tests, stop reason
- phase commit policy: primary orchestrator only, explicit filesets, fresh change after commit
- max iterations: implementation plus one ordinary and one protocol repair per phase

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-lsp-contract-harness` | `packages/shared/src/lsp-axi/index.ts`, `packages/lsp-axi/index.ts` | current tests, LSP spec | red fake-server tests | contract unclear |
| `step-2-lsp-protocol-client` | `packages/shared/src/lsp-axi/index.ts:56-86` | shared AXI bounds | protocol matrix | deadlock/unbounded buffers |
| `step-3-lsp-session-lifecycle` | transport modules, `packages/lsp-axi/index.ts` | Pi lifecycle docs | reuse/restart/leak tests | sessions leak |
| `step-4-lsp-semantic-tools` | semantic result/profile types | fixture Python projects | capability tests | misleading semantics |
| `step-5-lsp-profiles-acceptance` | `packages/lsp-axi/README.md`, profile registry | workspace toolchain APIs | BasedPyright integration/local gate | arbitrary commands required |

## Phase 0 — Baseline and protocol decisions

# Step 1 — Freeze the LSP client/profile contract and fake-server harness

## Objective ID

`step-1-lsp-contract-harness`

## Description

Specify transport, lifecycle, capability, document, location, diagnostics, error, bounds, and server-profile contracts; create a deterministic programmable fake LSP server.

## Dependencies

Current BasedPyright wrapper and Pi lifecycle APIs.

## Parallelization and edit-safety

Read-only spec/profile research may parallelize; contract and harness writes are serialized.

## Inputs / files to read

Before starting list and package manifests/toolchain resolution helpers.

## Outputs / files to change

Decision record under `docs/decisions/`, fake server fixtures, red tests, staged interfaces.

## Decision context

Current code starts a server per call, ignores server requests/notifications, and advertises an empty imports view.

## Recommendation

Define a generic bounded peer and fixed server-profile registry before adding tools.

## Execution steps

1. Define message/body/pending-request/server/session limits.
2. Define capability negotiation and unsupported result semantics.
3. Define document version/snapshot rules and normalized locations.
4. Define profile discovery/configuration without shell strings.
5. Build a fake server capable of responses, requests, notifications, malformed frames, delays, and crashes.
6. Add red tests for imports, cancellation, server requests, crash, and reuse.
7. Record dependency/profile decisions.

## Acceptance criteria

- Contract is reviewed and fake server can deterministically reproduce current failures.
- Resource limits and error taxonomy are explicit.
- No arbitrary command or mutation capability enters scope.
- Narrow tests/typechecks pass.

## Stop conditions

- Pi lifecycle cannot safely host persistent sessions.
- Profile discovery requires unsafe command configuration.

## Validation evidence

- [ ] Decision record:
- [ ] Fake-server/red tests:
- [ ] Bounds/capability review:
- [ ] Typechecks and `jj status`:

## Phase 1 — Protocol client and persistent sessions

# Step 2 — Implement a complete bounded JSON-RPC/LSP peer

## Objective ID

`step-2-lsp-protocol-client`

## Description

Implement validated framing, request/response correlation, notifications, server requests, progress, cancellation, errors, stderr capture, and orderly shutdown.

## Dependencies

Step 1 contract/harness.

## Parallelization and edit-safety

Serialized in shared transport modules.

## Inputs / files to read

Fake server, current `withLspSession`, relevant LSP spec sections.

## Outputs / files to change

Shared transport/types/errors/tests.

## Decision context

The current parser handles only numeric response IDs and can deadlock on protocol behavior outside that narrow path.

## Recommendation

Build a small stateful peer with strict limits and injectable subprocess transport.

## Execution steps

1. Parse frames incrementally with header/body caps.
2. Correlate string/number IDs and reject malformed messages safely.
3. Handle required server requests with profile/config adapters.
4. Dispatch notifications/progress/diagnostics.
5. Implement `$/cancelRequest`, AbortSignal, timeout, and child-tree termination.
6. Bound pending maps, stderr, queued notifications, and output.
7. Implement initialize/shutdown/exit ordering.
8. Pass fake-server protocol matrix.

## Acceptance criteria

- No tested protocol path deadlocks or leaks.
- Cancellation reaches requests and subprocesses.
- Malformed/oversized input fails categorically.
- Shutdown is orderly and bounded.

## Stop conditions

- Server requests require uncontrolled workspace access.
- Child termination cannot be made reliable on supported platforms.

## Validation evidence

- [ ] Framing/request tests:
- [ ] Notification/progress tests:
- [ ] Abort/timeout tests:
- [ ] Leak/resource bounds:
- [ ] Shared validation and `jj status`:

# Step 3 — Add workspace-scoped persistent session lifecycle

## Objective ID

`step-3-lsp-session-lifecycle`

## Description

Reuse healthy sessions across calls, synchronize documents, restart failed servers, and clean up on root/config changes and shutdown.

## Dependencies

Step 2 transport.

## Parallelization and edit-safety

Serialized across registry/service and extension lifecycle.

## Inputs / files to read

Pi lifecycle docs, workspace root/toolchain detection, transport API.

## Outputs / files to change

Shared session service/registry/profile modules, extension lifecycle adapter, tests.

## Decision context

Per-call startup is slow and loses workspace analysis state.

## Recommendation

Use reference-counted process-wide sessions keyed by canonical root/profile/config, with single-flight startup and idle eviction.

## Execution steps

1. Implement canonical session keys and profile discovery.
2. Coalesce concurrent startup.
3. Track opened document hashes/versions and send changes/close events.
4. Add health state, bounded restart policy, and crash-loop diagnostics.
5. Wire Pi session start/shutdown/root changes.
6. Add idle eviction that does not keep Pi alive.
7. Test concurrent calls, stale files, crash/restart, reload, and shutdown.

## Acceptance criteria

- Warm calls reuse one server.
- Document changes are visible without stale results.
- Crashes recover within a bounded policy.
- Shutdown leaves no child/timer handles.

## Stop conditions

- Extension instances cannot share safely.
- Reload/root changes leak or cross-contaminate workspaces.

## Validation evidence

- [ ] Single-flight/reuse tests:
- [ ] Document sync tests:
- [ ] Restart/crash-loop tests:
- [ ] Shutdown handle evidence:
- [ ] Package validation and `jj status`:

## Phase 2 — Semantic tool surface

# Step 4 — Implement truthful imports, navigation, diagnostics, and symbols

## Objective ID

`step-4-lsp-semantic-tools`

## Description

Complete the advertised imports behavior and add bounded semantic operations using capability-aware normalized results.

## Dependencies

Step 3 service/profile API.

## Parallelization and edit-safety

Individual operation adapters/tests may parallelize in disjoint files after result types freeze; schema integration is serialized.

## Inputs / files to read

Current symbols/hover implementation, BasedPyright capability behavior, fake project fixtures.

## Outputs / files to change

Shared semantic operation modules/types/formatters, extension schemas/tools, tests, README examples.

## Decision context

`imports` currently returns empty success; users lack definitions, references, and diagnostics.

## Recommendation

Implement operations behind one capability-aware service and keep output locations/path-safe and bounded.

## Execution steps

1. Implement actual import summary via parser-assisted Python fallback or LSP/profile support; document source.
2. Add diagnostics snapshots with severity/code/location.
3. Add definition/declaration and references.
4. Add workspace/document symbols and retain hover.
5. Add optional call hierarchy/signature help only if profile fixtures prove value.
6. Add rename preview returning workspace edits without applying them.
7. Add unsupported/empty/multi-location/truncation tests and tool schemas.

## Acceptance criteria

- Imports returns real data or explicit unsupported status.
- Navigation locations are normalized, contained, and bounded.
- Diagnostics are version/freshness-aware.
- Rename never applies edits.
- Fake and real BasedPyright fixtures pass.

## Stop conditions

- Operation semantics cannot be normalized truthfully.
- A tool requires executing arbitrary server commands.

## Validation evidence

- [ ] Imports fixtures:
- [ ] Diagnostics/navigation tests:
- [ ] Rename-preview safety:
- [ ] Formatter/schema parity:
- [ ] Package validation/review/`jj status`:

## Phase 3 — Profiles, documentation, and acceptance

# Step 5 — Prove server profiles and close production acceptance

## Objective ID

`step-5-lsp-profiles-acceptance`

## Description

Harden BasedPyright discovery/configuration, prove the profile seam, document operational behavior, and complete integration/root validation.

## Dependencies

Step 4 complete.

## Parallelization and edit-safety

Read-only candidate-language research and docs review may parallelize; profile registry/docs fixes are serialized.

## Inputs / files to read

All changed files, workspace toolchain APIs, package manifests, README/AGENTS/TESTING.

## Outputs / files to change

Profile registry/config, README, integration tests, decision status, testing docs if needed.

## Decision context

Production readiness requires predictable installation/degraded behavior and a safe route to more languages.

## Recommendation

Ship BasedPyright as the required production profile, expose a doctor/status result, and admit another language only after a separate approved fixture/profile decision.

## Execution steps

1. Add deterministic executable/version/capability diagnostics.
2. Test PATH missing, incompatible version, config changes, and workspace roots.
3. Add fake ExtensionAPI lifecycle/tool integration.
4. Update docs/prompts with session reuse, capabilities, positions, limits, and troubleshooting.
5. Run package/root gates and independent protocol/security review.
6. Record deferred language profiles.

## Acceptance criteria

- BasedPyright availability and degraded states are actionable.
- Profile seam does not expose arbitrary argv.
- Runtime, docs, schemas, and results agree.
- Local gate/hygiene and final review pass.

## Stop conditions

- Installation/discovery behavior is nondeterministic without undocumented assumptions.
- Caused root failures remain unresolved.

## Validation evidence

- [ ] Real BasedPyright integration or skip reason:
- [ ] Doctor/profile tests:
- [ ] Package/root validation:
- [ ] Hygiene:
- [ ] Final diff/ownership/`jj status`:

## Suggested implementation order summary

1. Freeze protocol/profile contracts and build a fake server.
2. Implement a complete bounded JSON-RPC/LSP peer.
3. Add persistent workspace-scoped session lifecycle.
4. Complete imports and semantic navigation/diagnostics.
5. Harden BasedPyright profile, docs, integration, and acceptance.

## Agent prompt for phased execution

Implement `docs/plans/lsp-axi-production-readiness-plan.md` one phase at a time via `/workflow-implement-plan`. Keep the primary session orchestration-only, use the deterministic fake server before real BasedPyright, independently validate each phase, and let only the primary orchestrator commit validated explicit filesets.

## Agent prompt for dynamic workflow execution

Convert this plan into one workflow per phase. Use `parallel(...)` only for read-only LSP/profile research or disjoint semantic adapters after contracts freeze. Serialize transport and lifecycle work. Validators must check protocol completeness, cancellation, resource bounds, capability truthfulness, command safety, and handle cleanup. Subagents never commit.

## Non-goals

- Arbitrary language-server commands or user shell strings.
- Applying rename/code-action/workspace edits.
- Full IDE completion UI.
- Remote language servers.
- Shipping every language profile in one milestone.
- Replacing language-specific parsers where LSP lacks a capability.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Protocol deadlock | Hung Pi tool | fake-server request/notification/timeout matrix |
| Server leaks | resource exhaustion | ref counting, idle eviction, shutdown handle tests |
| Stale documents | wrong semantic result | hashes/versions and didChange synchronization |
| Capability mismatch | misleading output | explicit negotiation/unsupported status |
| Malicious/buggy server output | memory/path exposure | framing/output/location bounds and containment |
| Crash loop | repeated process churn | bounded restart policy/status |
| Profile command injection | arbitrary execution | fixed profile argv only |
| Cross-workspace contamination | wrong analysis | canonical root/profile session keys |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Client/profile contract accepted | Decision record | pending |
| Fake server covers protocol matrix | Harness tests | pending |
| Frames and pending work bounded | Resource tests | pending |
| Server requests/notifications handled | Protocol fixtures | pending |
| Cancellation and shutdown work | Abort/leak tests | pending |
| Sessions are reused safely | Lifecycle counters | pending |
| Crashes restart boundedly | Recovery tests | pending |
| Imports is truthful | Import fixtures | pending |
| Navigation/diagnostics bounded | Semantic tests | pending |
| Rename is preview-only | Safety test | pending |
| BasedPyright profile is actionable | Integration/doctor test | pending |
| Docs/schemas/runtime agree | Independent review | pending |
| Package/root gates and hygiene pass | Command evidence | pending |
