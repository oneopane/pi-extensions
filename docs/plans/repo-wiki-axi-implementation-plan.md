---
plan: repo-wiki-axi-pi-extension-implementation
status: draft
owner: oneopane
last-updated: 2026-07-09
validation:
  - plan-only; no implementation work performed
  - repository and Pi extension/SDK context inspected
  - OpenWiki announcement, repository README, package metadata, workflow, architecture, and docs-only backend inspected
  - jj status inspected; target repository had 60 pre-existing changed files before this plan was written
  - no tests run because this change creates a plan document only
default-vcs: jj
workflow-ready: true
---

This plan assumes the target repository is `/Users/oneopane/Documents/code/pi-extensions`, that implementation will occur in a clean or explicitly isolated Jujutsu working change, and that the first milestone is repository-code documentation only. The baseline prerequisite is a trusted Pi installation with the SDK and extension APIs already used by this monorepo; OpenWiki is design input, not a runtime dependency. The implementation must preserve existing package boundaries, use deterministic and bounded AXI contracts, stage model-generated documentation outside the repository, and require an exact reviewed proposal before repository mutation.

## Before starting

Read these first, in order:

1. `AGENTS.md`
2. `TESTING.md`
3. `README.md`
4. `package.json`
5. `docs/axi-tool-design-principles.md`
6. `commands/implementation-plan.md`
7. `commands/workflow-implement-plan.md`
8. `commands/workflow-from-plan.md`
9. `docs/pi-docs/extensions.md`
10. `docs/pi-docs/sdk.md`
11. `docs/pi-docs/packages.md`
12. `packages/shared/AGENTS.md`
13. `packages/shared/package.json`
14. `packages/shared/src/axi/index.ts`
15. `packages/shared/src/fs-axi/index.ts`
16. `packages/fs-axi/AGENTS.md`
17. `packages/fs-axi/README.md`
18. `packages/fs-axi/index.ts`
19. `packages/workspace-axi/AGENTS.md`
20. `packages/workspace-axi/README.md`
21. `packages/workspace-axi/index.ts`
22. `packages/jujutsu-axi/AGENTS.md`
23. `packages/jujutsu-axi/README.md`
24. `packages/jujutsu-axi/index.ts`
25. `packages/logseq/AGENTS.md`
26. `packages/logseq/README.md`
27. `test/pi-sdk-session.ts`
28. Pi’s installed subagent example:
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/subagent/README.md`
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/subagent/index.ts`
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/subagent/agents.ts`
29. Pi SDK examples:
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/sdk/03-custom-prompt.ts`
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/sdk/05-tools.ts`
    - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/sdk/06-extensions.ts`
30. OpenWiki primary references, fetched read-only or cloned into a temporary directory if needed:
    - `https://www.langchain.com/blog/introducing-openwiki-an-open-source-agent-for-repo-documentation`
    - `https://github.com/langchain-ai/openwiki`
    - `README.md`
    - `package.json`
    - `LICENSE`
    - `src/agent/index.ts`
    - `src/agent/prompt.ts`
    - `src/agent/utils.ts`
    - `src/agent/docs-only-backend.ts`
    - `examples/openwiki-update.yml`
    - `openwiki/architecture/overview.md`
    - `openwiki/agent/workflow.md`

Before any implementation workflow starts, inspect `jj status` in the target repository. At plan-writing time the repository contained 60 pre-existing changed files spanning PAM, Literature AXI, Obsidian AXI, Pi Resource Control, root scripts/docs, and shared code. Do not implement this plan in that mixed change unless the primary orchestrator can prove exact fileset ownership; prefer a dedicated Jujutsu workspace or a fresh working change after existing work is committed.

## Architectural/product claim

> A Pi-native AXI extension can provide OpenWiki-like, self-maintaining repository documentation more safely and with less duplicated infrastructure by combining bounded wiki retrieval, an isolated Pi SDK documentation agent, immutable staged proposals, and stale-checked confirmed application—without exposing a raw OpenWiki CLI, granting the worker arbitrary repository writes, or loading the whole wiki into every model turn.

The plan is meant to prove five related claims:

1. A compact `repo_wiki_query` surface can retrieve useful repository context without automatic full-wiki prompt injection or a vector database.
2. A nested in-memory Pi `AgentSession` can inherit Pi’s selected model/auth configuration while running with only capability-limited custom tools.
3. Repository source reads and model-generated wiki writes can be separated structurally: source tools are read-only, staged wiki tools write only to Pi-owned proposal storage, and the repository is untouched until `repo_wiki_apply` receives an exact proposal ID and `confirm:true`.
4. Deterministic source snapshots can be the canonical change detector, with Git/Jujutsu history as bounded advisory context rather than the sole correctness mechanism.
5. The result can fit this monorepo’s reusable-headless-core boundary: deterministic logic lives in `packages/shared/src/repo-wiki-axi`, while Pi registration, SDK orchestration, prompt guidance, and `/wiki` UX live in `packages/repo-wiki-axi`.

## Scope and milestone boundary

The milestone includes:

- repository code mode only;
- default committed wiki root `openwiki/`;
- required entrypoint `openwiki/quickstart.md`;
- host-generated `openwiki/.repo-wiki.json` manifest;
- bounded lexical retrieval and source-path mapping;
- source snapshots that include working-copy content and do not depend solely on Git `HEAD`;
- optional bounded Git/Jujutsu history evidence;
- staged `init`, `update`, and `repair` proposals;
- exact stale-checked proposal application;
- a single `/wiki` human command and compact status indicator;
- deterministic unit, SDK, dummy-model, and package-load coverage.

The milestone does not include personal-brain connectors, hosted wiki rendering, embeddings/vector search, automatic background generation, automatic `AGENTS.md` mutation, arbitrary shell access for the documentation worker, or a direct runtime dependency on LangChain/OpenWiki.

## Agent execution rules

- Implementation must be run through phase-scoped workflows when this plan is consumed by `/workflow-implement-plan`.
- The primary agent/session is the orchestrator. It launches workflows, reviews phase reports, asks for approvals, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop.
- Substantive work happens inside workflows: research, file edits, validation, review, failure analysis, repair loops, and synthesis.
- Execute file-changing implementation steps in dependency order within each phase unless dependencies explicitly allow parallel work.
- Parallelize only read-only research, review, validation analysis, or implementation steps with explicitly disjoint edit scopes.
- Do not begin a dependent step or phase until prerequisite acceptance criteria pass or are explicitly deferred in a decision/progress record.
- After each step, run its validation, update relevant docs when status/risk/milestone distance changes, add spike or decision records for architectural decisions, and inspect `jj status`.
- Every phase workflow must invoke an independent validation agent that did not implement the phase. If validation fails, run a bounded repair loop and rerun independent validation.
- After each phase passes validation, the primary orchestrator must inspect `jj status`, review the diff, commit only that phase’s files with Jujutsu, and start the next phase from a clean/fresh working change.
- Workflow subagents must not commit, squash, rebase, move bookmarks, or create the next working change.
- Do not commit mid-phase and do not move to the next phase before the current phase is validated and committed.
- Stop if validation still fails after the planned repair loop, if unrelated work cannot be isolated, if the worker security boundary weakens, or if an unresolved product decision changes the public tool/storage contract.
- No implementation is authorized by this plan-writing request. `requires-approval-before-execution` remains true.

## Ground rule for every step and phase

Run from the repository root unless a package-local command explicitly changes directory:

```bash
cd /Users/oneopane/Documents/code/pi-extensions
jj status --no-pager
```

Once package scripts exist, use the cheapest deterministic proof first:

```bash
bun run typecheck:shared
bun run test:shared
bun run typecheck:repo-wiki-axi
bun run typecheck:test:repo-wiki-axi
bun run test:repo-wiki-axi
```

At each phase gate, run the affected package checks plus:

```bash
bun run typecheck
bun run test
bash scripts/check-generated-artifacts.sh
jj status --no-pager
```

Before final acceptance, run:

```bash
bun run test:local-gate
```

Ground rules:

- **Validation:** Each implementation step runs its narrow validation before handoff. Each phase runs package-level checks and the commands named in the phase report. Final acceptance runs root typecheck, root tests, generated-artifact hygiene, and the canonical local gate.
- **Independent validation:** A validation subagent that did not edit the phase must inspect the implementation, tool schemas, path/capability boundaries, proposal staleness behavior, test evidence, docs, and `jj status`.
- **Repair loop:** Allow at most two focused repair iterations per phase by default. Each repair must address reported evidence, avoid scope expansion, and be followed by a fresh independent validation run. Stop after the second failed validation unless the user approves a revised plan.
- **Documentation:** Update `packages/repo-wiki-axi/README.md` and `AGENTS.md` whenever public behavior or boundaries change. Update root `README.md`, `AGENTS.md`, `TESTING.md`, and `package.json` when package registration/scripts change. Update `docs/progress.md` when milestone status, risk, gate state, or remaining distance changes. Record research in `docs/spikes/` and durable protocol/storage/security decisions in `docs/decisions/`.
- **Phase report:** Every phase workflow returns objective IDs completed, changed files, validation commands/results, skipped checks and reasons, independent validator findings, repair attempts, risks/deferrals, `jj status`, exact suggested commit filesets, and a suggested commit message.
- **Jujutsu commits:** Workflow subagents never commit. After successful phase validation, the primary orchestrator uses Jujutsu-aware inspection/planning, reviews the exact diff, commits only phase-owned files, and creates/enters a fresh working change before launching the next phase.
- **Dirty repository:** If pre-existing changes overlap any phase output, stop or move implementation to a dedicated workspace. Never absorb the 60 pre-existing plan-writing-time changes into this feature’s phase commits.
- **No real-model default tests:** Model behavior tests use `dummy/rulebot` or deterministic fake sessions. Real-provider canaries are opt-in and must not enter the default gate.

## Confirmed implementation decisions

- Create a new loaded package at `packages/repo-wiki-axi` named `@oneopane/pi-repo-wiki-axi`.
- Add a headless shared core at `packages/shared/src/repo-wiki-axi` and export it as `@oneopane/shared/repo-wiki-axi`.
- Expose exactly three primary model-facing tools in the MVP:
  - `repo_wiki_query`
  - `repo_wiki_propose`
  - `repo_wiki_apply`
- `repo_wiki_query` is read-only and uses `view: "status" | "outline" | "search" | "context" | "changes" | "proposal"` with bounded `limit`, `maxChars`, and `full` controls.
- `repo_wiki_propose` supports `goal: "init" | "update" | "repair"`; `dryRun:true` previews evidence/model/egress without a model run, while `confirm:true` authorizes proposal generation. It must not mutate the target repository.
- `repo_wiki_apply` requires `proposalId` and `confirm:true`, applies only the immutable staged proposal, and refuses stale repository/wiki fingerprints.
- Default wiki output is `openwiki/`; `openwiki/quickstart.md` is required after successful initialization.
- The host, not free-form model output, owns `openwiki/.repo-wiki.json`. The manifest records schema version, generated source snapshot/revision metadata, model/run provenance, page titles/summaries, and source mappings.
- Proposal artifacts live outside repositories under `~/.pi/repo-wiki-axi/repos/<repo-hash>/proposals/<proposal-id>/`; tests override the root with `PI_REPO_WIKI_AXI_HOME`.
- The nested documentation agent uses an in-memory Pi SDK session, the selected Pi model/model registry, an empty temporary cwd/agent directory, a dedicated system prompt, and only custom capability-limited tools.
- The worker receives no built-in `bash`, `write`, or `edit` tool and must not load normal project/global extensions recursively.
- Internal worker tools are conceptually `wiki_source_query` and `wiki_stage_page`; public naming may remain internal, but capabilities must remain broad, typed, bounded, and root-closed.
- The worker can read safe repository-relative source content and existing wiki content, but can write only to the proposal staging directory.
- Secret-like files, `.env`, credentials, VCS internals, Pi state, dependency caches, and generated directories are excluded by default. Explicit safe examples such as `.env.example` may be handled only after deterministic policy tests.
- Deterministic source snapshots are canonical for detecting actual content changes, including dirty working-copy changes. Git/Jujutsu adapters add bounded history/context but are not required for correctness.
- Retrieval is lexical/source-map based in the MVP. Do not add embeddings, a vector database, or a hosted index.
- Pi integration uses tool prompt snippets/guidelines rather than loading the whole wiki into every turn.
- Register one human command, `/wiki`, for status/browse/propose/review/apply UX. Do not auto-run generation on `session_start`.
- Do not automatically edit `AGENTS.md` or `CLAUDE.md` in the MVP. Cross-agent pointer publishing is deferred.
- Do not depend on or shell out to the OpenWiki CLI in the production design. If a compatibility spike compares behavior, keep it read-only or temporary and record the result.
- Personal memory/connectors belong to existing domain extensions such as Logseq, Obsidian, web, and session tooling; they are not part of `repo-wiki-axi`.

## Open decisions to resolve first

These are bounded Step 1 decisions, not invitations to reopen the architecture:

1. **Manifest source snapshot size:** choose whether `openwiki/.repo-wiki.json` stores per-source hashes or only a source-snapshot digest plus page mappings, with detailed snapshots retained in Pi-owned state. Recommendation: committed manifest stores the digest and page mappings; Pi-owned state stores the detailed file-hash map, with VCS revision fallback for cross-machine updates.
2. **Jujutsu evidence adapter:** define the smallest safe argv-based evidence set for current-change and since-baseline context. Recommendation: use deterministic snapshots for correctness and initially expose only bounded `jj diff --summary`/selected log context when a `.jj` workspace is detected; do not duplicate `jujutsu-axi` workspace management.
3. **Proposal retention:** choose TTL/count pruning. Recommendation: retain the newest 20 proposals per repository for 14 days, never prune a currently referenced proposal during a running call, and make cleanup deterministic/testable.
4. **SDK credential wiring:** prove the smallest supported way to create an isolated child session with the current selected model and Pi credential/model registry without loading normal extensions. This requires a deterministic SDK spike before service implementation.

If any recommendation changes a public schema, storage location, or security boundary, record it under `docs/decisions/` before Step 2 proceeds.

## Forbidden shortcuts

- Do not expose `openwiki({ args: string })`, raw shell strings, or one tool per OpenWiki CLI flag.
- Do not add `openwiki` or LangChain as a runtime dependency merely to reuse its CLI.
- Do not let the documentation worker use built-in `bash`, unrestricted `write`, unrestricted `edit`, or normal project/global extension discovery.
- Do not let a proposal mutate the repository before `repo_wiki_apply` receives the exact proposal ID and `confirm:true`.
- Do not apply a proposal after its source/wiki fingerprints become stale.
- Do not write proposal staging under the target repository, `/tmp` without ownership/permissions controls, or a user-provided arbitrary path.
- Do not automatically edit `AGENTS.md`, `CLAUDE.md`, source code, package manifests, or files outside `openwiki/` as part of wiki generation.
- Do not inject the entire wiki into the system prompt or every turn.
- Do not add vector search, embeddings, personal connectors, hosted services, file watchers, scheduled jobs, or CI auto-apply in the MVP.
- Do not use Git `HEAD` as the only change detector; it misses dirty content and can misrepresent Jujutsu working changes.
- Do not follow symlinks outside the repository, wiki root, or proposal root.
- Do not read `.env`, credential files, VCS object stores, Pi session/state directories, or generated dependency trees during documentation generation.
- Do not let model output author the host manifest without schema validation and host normalization.
- Do not return unbounded wiki pages, patches, source files, model transcripts, or tool logs to the parent model context.
- Do not run real-provider model calls in default tests or silently send repository content to a provider without `confirm:true`.
- Do not let workflow subagents commit, skip independent validation, commit mid-phase, or collapse all phases into one unreviewable implementation run.
- Do not parallelize file-changing steps that touch root `package.json`, `TESTING.md`, shared exports, package registration, or the same package modules.
- Do not continue after a failed repair loop, ambiguous change ownership, or an unresolved security/storage contract.

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---|---|---:|---|---|---|---|
| Step 1 — Baseline spike and decision closure | `step-1-baseline-decisions` | Not started | None | Read-only research may parallelize; final docs serialized | `docs/spikes/`, `docs/decisions/`, `docs/progress.md` | OpenWiki/Pi SDK spike, storage/security decisions, clean-workspace gate |
| Step 2 — Package scaffold and public contracts | `step-2-package-contracts` | Not started | Step 1 | No | New package scaffold, shared export, root package/test docs | Package skeleton, TypeBox schemas/types, root wiring |
| Step 3 — Safe repository, wiki, snapshot, and query core | `step-3-query-core` | Not started | Step 2 | Internal read-only research can parallelize; edits serialized | `packages/shared/src/repo-wiki-axi/**`, shared tests | Path policy, snapshots, manifest codec, lexical query/context/change views |
| Step 4 — Proposal store, staging, validation, and apply core | `step-4-proposal-apply-core` | Not started | Step 3 | No | Shared proposal/apply modules and tests | Immutable proposal records, patch generation, stale checks, queued apply |
| Step 5 — Isolated Pi SDK documentation agent | `step-5-isolated-agent` | Not started | Steps 3-4 | Research/spike parallel safe; implementation serialized | `packages/repo-wiki-axi/src/agent/**`, SDK/dummy tests | Capability-limited child session, worker tools, prompt, generation report |
| Step 6 — Register AXI tools and compact outputs | `step-6-tool-surface` | Not started | Steps 3-5 | No | `packages/repo-wiki-axi/index.ts`, schemas/formatters/tool tests | Three public tools, prompt guidance, bounded structured results |
| Step 7 — `/wiki` UX and runtime ergonomics | `step-7-command-ux` | Not started | Step 6 | No | Command/status/rendering modules and tests | Human status/browse/propose/review/apply workflow; no auto-generation |
| Step 8 — Deterministic E2E, security, and failure coverage | `step-8-e2e-security` | Not started | Steps 3-7 | Test analysis can parallelize; fixture edits serialized | Package/shared tests, dummy rules, SDK/RPC tests | End-to-end staged flow, abort, stale, containment, truncation, no-op evidence |
| Step 9 — Documentation, package integration, and acceptance closure | `step-9-acceptance` | Not started | Step 8 | Read-only review may parallelize; docs/root edits serialized | Package/root docs, acceptance decision, progress | Local gate evidence, final docs, acceptance record |

## Phase execution groups

Each phase workflow implements the named phase, invokes an independent validation agent, loops through focused repair if validation fails, and returns a structured phase report. The primary orchestrator reviews that report, inspects Jujutsu state, commits only the phase files, and starts a fresh working change before launching the next phase.

| Phase | Steps | Workflow role | Commit gate | Suggested commit message |
|---|---|---|---|---|
| Phase 0 — Baseline and decisions | Step 1 | Research OpenWiki/Pi SDK boundaries, resolve bounded storage/security decisions, and prove a clean implementation lane | Spike and decision records reviewed; no unresolved public-contract/security decision; `jj status` ownership clear | `docs: define repo wiki axi architecture` |
| Phase 1 — Contracts and query core | Steps 2-3 | Create package/contracts, then implement deterministic safe read/query/snapshot primitives in dependency order | Shared/package typecheck and focused tests pass; independent validator confirms path, secret, truncation, and query contracts | `repo-wiki: add contracts and query core` |
| Phase 2 — Staged mutation and generation services | Steps 4-5 | Implement immutable proposal/apply core, then isolated SDK worker and staged generation | Proposal/apply and SDK/dummy tests pass; no repository write possible before apply; validator confirms worker capability boundary | `repo-wiki: add staged generation service` |
| Phase 3 — Pi tools and command UX | Steps 6-7 | Register public AXI tools and `/wiki` human workflow with compact rendering/status | Tool schemas, outputs, command tests, package-load checks, and docs pass; no auto-generation or unbounded output | `repo-wiki: expose axi tools and wiki command` |
| Phase 4 — E2E and acceptance | Steps 8-9 | Complete deterministic integration/security coverage, root wiring/docs, and acceptance evidence | Package/shared/root checks, generated-artifact guard, and local gate pass; acceptance decision records remaining deferrals | `repo-wiki: complete e2e acceptance` |

## Dynamic workflow metadata

- `execution-mode`: `sequential-implementation-with-parallel-research`
- `recommended-workflow-name`: `implement_repo_wiki_axi`
- `requires-approval-before-execution`: `true`
- `phase-execution-model`: `one workflow per phase, with implementation agent(s), independent validation agent(s), repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase`
- `phase-groups`:
  - Phase 0: `step-1-baseline-decisions`
  - Phase 1: `step-2-package-contracts`, `step-3-query-core`
  - Phase 2: `step-4-proposal-apply-core`, `step-5-isolated-agent`
  - Phase 3: `step-6-tool-surface`, `step-7-command-ux`
  - Phase 4: `step-8-e2e-security`, `step-9-acceptance`
- `parallel-safe-work`:
  - read-only OpenWiki source review and Pi SDK/examples review in Step 1;
  - read-only survey of path/snapshot/query patterns in `fs-axi`, `workspace-axi`, `logseq`, and Pi SDK examples;
  - independent security review, test-gap analysis, output-contract review, and documentation review;
  - validation commands that do not contend for generated files, when the phase workflow confirms they are safe;
  - explicitly disjoint test-analysis tasks that do not edit shared fixtures or root scripts.
- `parallel-unsafe-work`:
  - all root `package.json`, `bun.lock`, `README.md`, `AGENTS.md`, and `TESTING.md` edits;
  - shared package exports and `packages/shared/src/repo-wiki-axi/**` implementation;
  - proposal store/apply transactions;
  - isolated agent runner and worker tool integration;
  - public tool registration and `/wiki` command registration;
  - any two steps that touch the same schemas, fixtures, manifests, or package entrypoint.
- `global-validation`:
  - `bun run typecheck:shared`
  - `bun run test:shared`
  - `bun run typecheck:repo-wiki-axi`
  - `bun run typecheck:test:repo-wiki-axi`
  - `bun run test:repo-wiki-axi`
  - `bun run typecheck`
  - `bun run test`
  - `bash scripts/check-generated-artifacts.sh`
  - `bun run test:local-gate`
  - `jj status --no-pager`
- `global-stop-conditions`:
  - pre-existing changes cannot be isolated from phase files;
  - public schema/storage/security decisions remain unresolved;
  - source, wiki, or proposal path containment cannot fail closed;
  - the isolated worker can reach unrestricted built-in tools or normal extension discovery;
  - proposal generation mutates the target repository;
  - stale proposals can apply;
  - default tests require a real model/provider;
  - validation fails after two repair iterations;
  - scope expands into personal memory, embeddings, hosted services, CI automation, or automatic instruction-file mutation.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---|---|---|---|---|---|---|---|
| `step-1-baseline-decisions` | Step 1 | Phase 0 | None | `AGENTS.md`; `TESTING.md`; `docs/axi-tool-design-principles.md`; Pi SDK/extension docs/examples; OpenWiki refs | `docs/spikes/repo-wiki-openwiki-pi-sdk-research.md`; `docs/decisions/repo-wiki-axi-storage-and-security.md`; `docs/progress.md` | docs review; `jj status --no-pager` | Read-only research only | Dirty change ownership unclear; SDK isolation cannot be proven; public storage/security decision unresolved |
| `step-2-package-contracts` | Step 2 | Phase 1 | `step-1-baseline-decisions` | root/package conventions; `packages/fs-axi/**`; shared exports | `packages/repo-wiki-axi/**` scaffold; shared export; root scripts/manifest/docs | package/shared typecheck; schema tests; package-load smoke | No | Naming conflict; root wiring overlaps unrelated work; schemas cannot express guards cleanly |
| `step-3-query-core` | Step 3 | Phase 1 | `step-2-package-contracts` | shared fs/workspace cores; package schemas; decision record | `packages/shared/src/repo-wiki-axi/**`; `packages/shared/test/**` repo-wiki fixtures/tests | `bun run typecheck:shared`; focused shared tests; package tests | Research only | Path/secret policy cannot fail closed; output cannot be bounded; snapshot semantics ambiguous |
| `step-4-proposal-apply-core` | Step 4 | Phase 2 | `step-3-query-core` | query core; Pi mutation queue docs; Logseq dry-run/apply patterns | shared proposal/store/patch/apply modules and tests | shared/package typecheck; proposal/apply/stale/concurrency tests | No | Multi-file apply cannot preserve reviewed patch; stale checks bypassable; proposal store escapes Pi home |
| `step-5-isolated-agent` | Step 5 | Phase 2 | `step-3-query-core`, `step-4-proposal-apply-core` | Pi SDK docs/examples; `test/pi-sdk-session.ts`; worker contracts | package agent runner, prompt, worker tools, SDK/dummy fixtures/tests | package typecheck/tests; deterministic child-session smoke; abort test | Research only | Worker loads unrestricted tools/extensions; credentials require duplicate provider config; repo mutates during proposal |
| `step-6-tool-surface` | Step 6 | Phase 3 | `step-3-query-core`, `step-4-proposal-apply-core`, `step-5-isolated-agent` | AXI principles; fs/workspace/literature registration patterns | package `index.ts`, schemas, formatters, tool tests, README | package typecheck/tests; tool schema/output tests; load smoke | No | Tool surface drifts into CLI mirror; outputs unbounded; mutation guard unclear |
| `step-7-command-ux` | Step 7 | Phase 3 | `step-6-tool-surface` | Pi extension/TUI docs; package tools; command examples | command/status/rendering modules, tests, docs | package tests; command discovery; no-UI mode tests | No | Command auto-generates; non-TUI modes break; UI bypasses proposal/apply guards |
| `step-8-e2e-security` | Step 8 | Phase 4 | `step-3-query-core`, `step-4-proposal-apply-core`, `step-5-isolated-agent`, `step-6-tool-surface`, `step-7-command-ux` | all implementation/tests; dummy model harness; local gate | test fixtures/rules/SDK or JSON smoke tests; security test docs | focused/shared/package/root tests; artifact guard | Analysis only | Any containment, stale, secret-read, abort, no-op, or repo-mutation test fails after repair |
| `step-9-acceptance` | Step 9 | Phase 4 | `step-8-e2e-security` | package/root docs; validation scripts; all evidence | package/root docs; acceptance decision; progress | all global validation including local gate | Review only | Related root/local-gate failure; docs/contracts disagree; unresolved high-severity risk |

### Workflow conversion notes

- The initial manifest-extraction subagent should read this plan, `AGENTS.md`, and `commands/workflow-implement-plan.md`, then emit phase groups, objective dependencies, edit scopes, validation commands, current completion status, and stop conditions as structured JSON.
- `/workflow-implement-plan` should run one workflow per phase exactly as listed in `## Phase execution groups`; it must not run all phases in one workflow.
- Within each phase, use `parallel(...)` only for read-only research, independent code/security review, test-gap analysis, or documentation review. Step 1 may parallelize OpenWiki research and Pi SDK research before one serialized synthesis/decision writer.
- File-changing objectives must run in a sequential `for ... of` loop inside each phase workflow. Phase 1 runs Step 2 before Step 3; Phase 2 runs Step 4 before Step 5; Phase 3 runs Step 6 before Step 7; Phase 4 runs Step 8 before Step 9.
- The independent validation subagent must verify the current phase’s acceptance criteria, run all phase commands, inspect exact changed files and `jj status`, check docs/contracts, and specifically audit path containment, bounded output, proposal immutability/staleness, worker tool restrictions, and absence of real-provider defaults as applicable.
- Run the repair loop only for focused failures within approved edit scope. After each repair, rerun a fresh independent validation agent. Stop after two failed repair iterations, on scope expansion, or on ambiguous ownership/security semantics.
- The final synthesis/validation agent must verify all objective IDs are complete, every phase was independently validated and committed by the primary orchestrator, global validation passed, documentation matches the implemented surface, and non-goals were not introduced.
- Workflow subagents must not commit. Jujutsu commits are performed only by the primary orchestrator after successful phase validation and diff review.
- The converted workflow should be written as a `.workflow.js` script for review by default. It must not execute or write implementation files unless the user separately invokes `/workflow-implement-plan` or explicitly runs the generated workflow after approval.

## Ralph workflow metadata

This section is a human-readable export aid. Ralph Wiggum v3 canonical state must be structured JSON under `.ralph/<work-id>/`; Ralph must not parse this Markdown as canonical state.

### Suggested workflow config

- `mode: research-plan-execute`
- Approval policy: require explicit approval before Phase 0 implementation work and again if Step 1 changes any confirmed public schema, storage, model-egress, or worker security decision.
- Fresh-session execution expectation: use one fresh session packet per phase, with objective-specific Order-1 context inlined and Order-2 context listed.
- Phase checkpoint guidance: checkpoint after every step and mandatory acceptance checkpoint after each phase validation report.
- Phase commit policy: workflow workers do not commit; the primary orchestrator commits one validated phase at a time with explicit filesets, then begins the next phase in a fresh working change.
- Max-iteration guidance: two implementation/repair iterations per phase before stopping; one additional read-only diagnosis iteration may be used to explain the failure without editing.
- Validation policy: narrow package/shared checks after each step, independent validation per phase, global local gate at final acceptance.

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| `step-1-baseline-decisions` | `AGENTS.md`, `TESTING.md`, `docs/axi-tool-design-principles.md`, `docs/plans/repo-wiki-axi-implementation-plan.md` | Pi SDK/extension docs and examples; OpenWiki primary refs; `docs/progress.md` | docs review; `jj status --no-pager` | Workspace ownership unclear; SDK isolation/security decision unresolved |
| `step-2-package-contracts` | `package.json`, `packages/fs-axi/package.json`, `packages/fs-axi/index.ts`, `packages/shared/package.json` | `packages/workspace-axi/index.ts`, `packages/literature-axi/index.ts`, `tsconfig.base.json` | shared/package typecheck; schema tests; load smoke | Package/tool naming conflict; root changes not isolatable |
| `step-3-query-core` | `packages/shared/src/fs-axi/index.ts`, `packages/shared/src/axi/index.ts`, `docs/decisions/repo-wiki-axi-storage-and-security.md` | workspace/logseq cores; generated-dir policies; OpenWiki manifest examples | `bun run typecheck:shared`; focused shared tests; package tests | Containment/secret policy not fail-closed; unbounded output; unclear snapshot semantics |
| `step-4-proposal-apply-core` | `docs/pi-docs/extensions.md`, `packages/logseq/README.md`, query-core public types | Logseq dry-run implementation; mutation queue examples; Jujutsu plan store patterns | shared/package typecheck; stale/apply/concurrency tests | Reviewed patch not preserved; stale proposal applies; proposal path escape |
| `step-5-isolated-agent` | `docs/pi-docs/sdk.md`, `test/pi-sdk-session.ts`, Pi SDK examples `03`, `05`, `06` | Pi subagent example; dummy-model package; package worker contracts | package typecheck/tests; deterministic SDK child smoke; abort test | Worker gains unrestricted tools/extensions; duplicate auth required; repo changes during propose |
| `step-6-tool-surface` | `docs/axi-tool-design-principles.md`, `packages/fs-axi/index.ts`, `packages/workspace-axi/index.ts` | literature/process tool registration; package services | package typecheck/tests; schema/output/load tests | CLI mirror emerges; guard/output contracts ambiguous |
| `step-7-command-ux` | `docs/pi-docs/extensions.md`, package tool registration, Pi command examples | TUI docs/rendering examples; no-UI tests | package tests; command discovery; TUI/RPC/print behavior checks | UX bypasses guards; auto-generation introduced; non-TUI failure |
| `step-8-e2e-security` | `TESTING.md`, `test/pi-sdk-session.ts`, all package/shared tests | dummy-model rules; local gate scripts; generated artifact guard | focused/shared/package/root tests; artifact guard | Security/failure-path tests fail after repair; real provider required |
| `step-9-acceptance` | `packages/repo-wiki-axi/README.md`, `AGENTS.md`, root `README.md`, `TESTING.md`, `package.json` | all validation evidence; `docs/progress.md`; acceptance decision template | global validation and `bun run test:local-gate` | Related root failure; docs drift; unresolved high-severity risk |

## Phase 0 — Baseline and decisions

# Step 1 — Baseline spike and decision closure

## Objective ID

`step-1-baseline-decisions`

## Description

Convert the design discussion and external OpenWiki/Pi SDK research into durable repository evidence, resolve the four bounded open decisions, and establish a clean implementation lane before package files are created.

## Dependencies

- None.
- The primary orchestrator must first identify a Jujutsu workspace/working change where phase files can be isolated from the 60 pre-existing changed files observed during plan creation.

## Parallelization and edit-safety

- Parallel-safe for read-only research: one agent may inspect OpenWiki behavior/licensing while another inspects Pi SDK isolation/custom-tool/model-registry patterns and a third surveys existing AXI storage/apply patterns.
- Serialized for writing the spike, decision record, and progress update because those documents synthesize all research and must not receive concurrent edits.

## Inputs / files to read

- All items in `## Before starting`.
- Current `jj status --no-pager` and workspace list.
- Existing `docs/spikes/`, `docs/decisions/`, and `docs/progress.md` conventions.

## Outputs / files to change

- `docs/spikes/repo-wiki-openwiki-pi-sdk-research.md`
- `docs/decisions/repo-wiki-axi-storage-and-security.md`
- `docs/progress.md` if milestone/risk status changes or the file needs a new milestone entry.
- This plan only if Step 1 research requires an explicitly approved contract correction.

## Decision context

OpenWiki validates the product idea—local Markdown, incremental updates, instruction pointers, Git evidence, and a constrained documentation agent—but its npm package is a CLI rather than a stable library API. Pi already provides model selection, credentials, tool registration, SDK sessions, prompt control, streaming, and deterministic dummy-model infrastructure. The unresolved details are proposal state shape/retention, committed-vs-private source snapshots, minimal Jujutsu history evidence, and exact SDK credential/resource isolation.

## Recommendation

Record OpenWiki as MIT-licensed design inspiration and do not vendor or depend on its runtime. Prove an isolated in-memory Pi session in a throwaway deterministic spike before committing to service code. Keep source snapshots canonical, keep detailed proposal state in Pi-owned storage, and make Git/Jujutsu evidence advisory.

## Execution steps

1. Inspect Jujutsu workspaces/current status and identify a clean feature lane; record unrelated changes without modifying them.
2. Review OpenWiki’s current README, package exports, prompt/workflow, docs-only backend, update metadata, and GitHub Action.
3. Review Pi SDK session creation, custom tool selection, temporary resource-loader isolation, current model/model-registry access, cancellation, and event streaming.
4. Run a deterministic throwaway SDK spike or focused test proving:
   - an in-memory child session can use a selected dummy model;
   - it can run with only named custom tools;
   - its cwd/agent directory can avoid normal project/global extension discovery;
   - abort disposes the session cleanly.
5. Decide committed manifest vs Pi-owned detailed snapshot fields.
6. Decide safe minimal Git/Jujutsu advisory evidence and filesystem snapshot fallback.
7. Decide proposal retention/cleanup policy and state-root override.
8. Write the spike and decision record, including rejected alternatives and external attribution requirements.
9. Have an independent validator confirm the decisions are sufficient for Steps 2-5 and that no implementation code remains from the spike unless explicitly retained as a deterministic test fixture.

## Acceptance criteria

- A durable spike summarizes OpenWiki and Pi SDK evidence with exact source references.
- A decision record fixes storage roots, manifest ownership, snapshot authority, proposal retention, model-egress confirmation, worker tool/cwd/resource isolation, and VCS advisory boundaries.
- A deterministic SDK spike proves or disproves the proposed child-session configuration without real credentials.
- The plan remains implementable without an OpenWiki/LangChain runtime dependency.
- A clean/isolated Jujutsu implementation lane is identified.
- Independent validation reports no unresolved security/public-contract blocker.
- `jj status --no-pager` is recorded.

## Stop conditions

- Stop if a child SDK session cannot reuse Pi’s selected model/auth path without separate provider configuration.
- Stop if custom-tool-only execution or extension discovery isolation cannot be enforced.
- Stop if proposal/snapshot state cannot be kept outside the target repository while remaining deterministic and testable.
- Stop if implementation changes cannot be isolated from the existing dirty working change.
- Stop and revise this plan if the result requires a subprocess, unrestricted built-ins, OpenWiki runtime dependency, or automatic repository mutation.

## Validation evidence

- [ ] OpenWiki source/revision and files inspected recorded.
- [ ] Pi SDK version/examples inspected recorded.
- [ ] Deterministic SDK spike command and pass/fail recorded.
- [ ] `docs/spikes/repo-wiki-openwiki-pi-sdk-research.md` created/reviewed.
- [ ] `docs/decisions/repo-wiki-axi-storage-and-security.md` created/reviewed.
- [ ] Independent validator result recorded.
- [ ] Skipped checks and reasons recorded.
- [ ] `jj status --no-pager` inspected and phase filesets identified.
- [ ] Workflow subagents made no commits.

## Phase 1 — Contracts and query core

# Step 2 — Package scaffold and public contracts

## Objective ID

`step-2-package-contracts`

## Description

Create the new extension package and shared export scaffold, define stable TypeBox/public TypeScript contracts for the three tools and core records, and wire package-local validation without exposing incomplete runtime behavior.

## Dependencies

- Step 1 accepted.
- Storage/security decision record complete.
- Clean/isolated Jujutsu working change established after the Phase 0 commit.

## Parallelization and edit-safety

- Serialized. Root manifest/scripts, shared exports, package schemas, and package entrypoint are tightly coupled.
- Read-only comparison of existing package conventions may run in parallel before edits.

## Inputs / files to read

- `package.json`
- `tsconfig.base.json`
- `TESTING.md`
- `README.md`
- `AGENTS.md`
- `packages/fs-axi/package.json`
- `packages/fs-axi/tsconfig.json`
- `packages/fs-axi/tsconfig.test.json`
- `packages/fs-axi/index.ts`
- `packages/shared/package.json`
- `packages/shared/src/index.ts`
- `docs/decisions/repo-wiki-axi-storage-and-security.md`

## Outputs / files to change

- `packages/repo-wiki-axi/AGENTS.md`
- `packages/repo-wiki-axi/README.md`
- `packages/repo-wiki-axi/package.json`
- `packages/repo-wiki-axi/tsconfig.json`
- `packages/repo-wiki-axi/tsconfig.test.json`
- `packages/repo-wiki-axi/index.ts`
- `packages/repo-wiki-axi/src/types.ts`
- `packages/repo-wiki-axi/src/schemas.ts`
- `packages/repo-wiki-axi/test/schemas.test.ts`
- `packages/shared/package.json`
- Root `package.json`
- Root `AGENTS.md`, `README.md`, and `TESTING.md`
- `bun.lock` only if dependency/workspace resolution legitimately changes it.

## Decision context

The monorepo convention is a loaded extension package with a headless shared core. AXI guidance favors a small typed tool surface and strict public schemas. Incomplete tools must not be registered merely to satisfy a scaffold milestone.

## Recommendation

Define the complete MVP input/result types early, but keep runtime registration inert until Step 6. Add root scripts:

- `typecheck:repo-wiki-axi`
- `typecheck:test:repo-wiki-axi`
- `test:repo-wiki-axi`

Add aggregate scripts only after the scaffold checks pass.

## Execution steps

1. Create package documentation and configs following `fs-axi` conventions.
2. Define shared/public record types:
   - wiki status/manifest/page/source mapping;
   - source snapshot/change evidence;
   - proposal metadata/file patch/validation/usage;
   - query/propose/apply parameters and result details.
3. Define strict TypeBox schemas for the three public tools, including bounded fields and `dryRun`/`confirm` semantics.
4. Add schema tests for valid modes, invalid combinations, missing confirmation, unsafe scope input, and compatibility preparation only if needed.
5. Add shared export placeholder only when a compilable headless module exists; avoid dangling exports.
6. Add package/root typecheck/test scripts and Pi manifest entry only after the extension entrypoint safely loads without background work.
7. Update root/package docs and package map.
8. Run narrow tests, then independent validation of naming, schema clarity, and root wiring.

## Acceptance criteria

- Package loads without filesystem scans, timers, watchers, model calls, or other startup side effects.
- Tool names and modes exactly match confirmed decisions.
- Schemas reject ambiguous propose/apply combinations and expose bounded output options.
- Package-local typecheck/test scripts pass.
- Root package manifest, aggregate scripts, docs, and lockfile remain aligned.
- No incomplete tool claims behavior it does not implement.
- Independent validator approves package boundaries and public contract consistency.

## Stop conditions

- Stop if a package/tool name conflicts with an existing loaded resource.
- Stop if root files overlap unrelated uncommitted edits that cannot be safely merged or isolated.
- Stop if schema design requires raw command strings, arbitrary output roots, or a fourth public mutation tool.
- Stop if scaffold loading starts background resources.

## Validation evidence

- [ ] `bun run typecheck:shared` pass/fail.
- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck:test:repo-wiki-axi` pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Package-load smoke pass/fail.
- [ ] Root manifest/docs diff reviewed.
- [ ] Independent validator result recorded.
- [ ] Skipped checks and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

# Step 3 — Safe repository, wiki, snapshot, and query core

## Objective ID

`step-3-query-core`

## Description

Implement the deterministic headless core that resolves repository/wiki roots, enforces path and secret policies, inventories and snapshots source content, parses/validates wiki manifests, and serves compact status/outline/search/context/changes/proposal views.

## Dependencies

- Step 2 contracts and scaffold.
- Step 1 storage/security decisions.

## Parallelization and edit-safety

- Read-only research into existing shared cores can run in parallel.
- File-changing work is serialized because path policy, snapshots, manifest types, retrieval scoring, formatting, and fixtures share contracts and test data.

## Inputs / files to read

- `packages/shared/AGENTS.md`
- `packages/shared/src/axi/index.ts`
- `packages/shared/src/fs-axi/index.ts`
- `packages/shared/src/workspace-axi/index.ts`
- `packages/logseq/src/paths.ts` and direct graph containment helpers, if present
- `packages/repo-wiki-axi/src/types.ts`
- `packages/repo-wiki-axi/src/schemas.ts`
- `docs/decisions/repo-wiki-axi-storage-and-security.md`
- OpenWiki generated manifest/update examples from the Step 1 spike.

## Outputs / files to change

- `packages/shared/src/repo-wiki-axi/index.ts`
- `packages/shared/src/repo-wiki-axi/types.ts`
- `packages/shared/src/repo-wiki-axi/paths.ts`
- `packages/shared/src/repo-wiki-axi/policy.ts`
- `packages/shared/src/repo-wiki-axi/inventory.ts`
- `packages/shared/src/repo-wiki-axi/snapshot.ts`
- `packages/shared/src/repo-wiki-axi/manifest.ts`
- `packages/shared/src/repo-wiki-axi/query.ts`
- `packages/shared/src/repo-wiki-axi/evidence.ts`
- `packages/shared/src/repo-wiki-axi/format.ts`
- `packages/shared/package.json`
- Shared tests/fixtures under `packages/shared/test/repo-wiki-axi/` or existing shared test conventions.
- `packages/repo-wiki-axi/README.md`

## Decision context

The query path is the low-risk foundation and the main runtime value. It must work with an absent wiki, an existing OpenWiki-compatible Markdown directory, dirty source content, Git/Jujutsu/no-VCS repositories, malformed manifests, and bounded model context. It must never rely on a model call.

## Recommendation

Use safe repository-relative paths, realpath containment, generated/secret deny policies, deterministic sorted inventories, SHA-256 content hashes, source-map-aware lexical scoring, and compact AXI text plus structured details. `context` should combine the next information an agent normally needs rather than requiring separate outline/search/read calls.

## Execution steps

1. Implement repository-root resolution from the tool cwd with explicit supported override only if the contract decision allows it.
2. Implement `openwiki/` root resolution and fail-closed symlink containment.
3. Implement source inclusion/exclusion policy:
   - ignore `.git`, `.jj`, `.pi`, `node_modules`, build/dist/coverage/target caches, proposal state, and `openwiki/` as source input;
   - deny `.env`, credentials, private keys, and known secret patterns;
   - cap file count, per-file bytes, total bytes, depth, and output.
4. Implement deterministic source inventory and content snapshot hashing, preserving changed/deleted/added paths.
5. Implement manifest codec/validation and absent/malformed/legacy wiki states.
6. Implement bounded lexical search across wiki Markdown with title/summary/source boosts and deterministic tie-breaking.
7. Implement query views:
   - `status`: existence, page count, manifest validity, snapshot/revision, stale/change count;
   - `outline`: page title/summary/source rows;
   - `search`: bounded page/line previews;
   - `context`: combined ranked page summaries and snippets within `maxChars`;
   - `changes`: source snapshot delta mapped to affected pages plus unmapped changes;
   - `proposal`: metadata lookup hook that is definitive-empty until Step 4 storage exists.
8. Add optional advisory VCS evidence adapters using argv arrays and strict timeout/output bounds; snapshot delta remains authoritative.
9. Return definitive empty states and contextual next steps.
10. Add fixtures for no wiki, healthy wiki, stale wiki, malformed manifest, symlink escape, secret files, generated trees, dirty content, no VCS, Git, and Jujutsu detection where available.
11. Run focused tests and independent security/output-contract validation.

## Acceptance criteria

- All paths are repository-relative and containment rejects traversal, absolute paths, NULs, `~`, and symlink escapes.
- Secret/generated policy tests fail closed and do not expose contents in errors/telemetry.
- Source snapshots detect added, modified, and deleted dirty files deterministically.
- Query views return compact text, structured details, limits/truncation metadata, and definitive empty states.
- `context` returns useful combined information within `maxChars` without reading every wiki page into model context.
- Git/Jujutsu failures degrade to snapshot-only evidence without breaking correctness.
- No vector/embedding dependency is introduced.
- Shared and package typechecks/tests pass.
- Independent validator approves containment, boundedness, and manifest authority.

## Stop conditions

- Stop if symlink/path containment cannot fail closed on supported platforms.
- Stop if source-secret policy cannot avoid content leakage.
- Stop if the manifest must be authored free-form by the model to support retrieval.
- Stop if query performance requires an unplanned database/embedding service.
- Stop if VCS integration expands into workspace management already owned by `jujutsu-axi`.

## Validation evidence

- [ ] `bun run typecheck:shared` pass/fail.
- [ ] Focused shared repo-wiki tests pass/fail.
- [ ] `bun run test:shared` pass/fail.
- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Containment/secret/generated fixtures reviewed.
- [ ] Truncation and definitive-empty output reviewed.
- [ ] Independent validator result recorded.
- [ ] Skipped VCS/platform tests and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

## Phase 2 — Staged mutation and generation services

# Step 4 — Proposal store, staging, validation, and apply core

## Objective ID

`step-4-proposal-apply-core`

## Description

Implement Pi-owned immutable proposal storage, staged wiki tree handling, patch generation, validation, retention, stale-fingerprint checks, and exact confirmed application into `openwiki/`.

## Dependencies

- Step 3 path, snapshot, manifest, and query core.
- Step 1 proposal-state decisions.

## Parallelization and edit-safety

- Serialized. Proposal IDs, state files, patch generation, retention, validation, and multi-file apply are one transactional safety boundary.
- Independent read-only review of Logseq dry-run/apply and mutation-queue patterns may run before implementation.

## Inputs / files to read

- `docs/decisions/repo-wiki-axi-storage-and-security.md`
- `packages/shared/src/repo-wiki-axi/**` from Step 3
- `packages/logseq/README.md` and its dry-run/apply implementation files
- `docs/pi-docs/extensions.md` mutation queue guidance
- `packages/jujutsu-axi/index.ts` plan ID/state patterns
- Pi `withFileMutationQueue` documentation/examples.

## Outputs / files to change

- `packages/shared/src/repo-wiki-axi/proposal-store.ts`
- `packages/shared/src/repo-wiki-axi/staging.ts`
- `packages/shared/src/repo-wiki-axi/patch.ts`
- `packages/shared/src/repo-wiki-axi/validate.ts`
- `packages/shared/src/repo-wiki-axi/apply.ts`
- `packages/shared/src/repo-wiki-axi/retention.ts`
- Shared proposal/apply fixtures and tests.
- `packages/repo-wiki-axi/README.md`
- Decision record only if implementation reveals an approved amendment.

## Decision context

Proposal generation is intentionally separated from repository mutation. The proposal must be reviewable, replay-resistant, tied to exact source/wiki fingerprints, and applicable without asking the model to regenerate or reinterpret changes. Multi-file application is not truly filesystem-atomic, so prevalidation, queueing, backups/rollback, and exact patch preservation are required.

## Recommendation

Use cryptographically random or collision-resistant proposal IDs generated by the host, private proposal directories with restrictive permissions, immutable metadata after completion, content hashes for every staged/current file, and prevalidated apply with per-target `withFileMutationQueue`. Apply should either complete the exact proposal or restore pre-apply content and report failure.

## Execution steps

1. Implement state-root resolution with `PI_REPO_WIKI_AXI_HOME` override and repository hashing.
2. Define proposal lifecycle: `preparing`, `ready`, `applied`, `failed`, `expired`; only `ready` may apply.
3. Create private proposal directories and staged wiki trees outside the repository.
4. Persist base source snapshot, base wiki snapshot, model/provider/run metadata, generation scope, validation results, staged file hashes, and exact file operations.
5. Generate bounded unified patch summaries while keeping full patches/artifacts out of default model output.
6. Validate staged docs:
   - required `quickstart.md` for init;
   - safe Markdown-relative paths;
   - no symlinks/binary files;
   - internal links resolve where statically checkable;
   - source references exist or are explicitly marked deleted for repair;
   - no empty/thin stub proliferation according to documented thresholds;
   - host-generated manifest matches staged pages.
7. Implement proposal lookup for `repo_wiki_query(view:"proposal")`.
8. Implement apply preflight comparing current source/wiki fingerprints to proposal base fingerprints.
9. Apply exact operations under file mutation queues with prevalidated backups and rollback on failure.
10. Mark applied proposals and refuse replay unless a future explicit idempotency decision says otherwise.
11. Implement deterministic retention/cleanup.
12. Add tests for missing/expired/replayed/stale proposals, concurrent apply, rollback, no-op proposal, deleted page, malformed stage, permissions, and proposal-root escapes.
13. Run independent mutation-safety validation.

## Acceptance criteria

- Proposal creation and generation never mutate the target repository.
- Proposal artifacts cannot escape the Pi-owned state root and are created with private permissions where supported.
- Ready proposals are immutable or hash-verified before apply.
- Apply requires `confirm:true`, exact proposal ID, ready state, and matching source/wiki fingerprints.
- Stale, expired, replayed, malformed, or partially missing proposals are refused with actionable errors.
- Multi-file failure restores original repository files or stops before any write; tests prove the chosen behavior.
- `withFileMutationQueue` covers each target’s full mutation window.
- No-op proposals do not churn manifests or timestamps.
- Shared/package validation passes and independent validator approves the boundary.

## Stop conditions

- Stop if the applied repository diff can differ from the reviewed proposal.
- Stop if stale checks can be bypassed by dirty content, symlinks, or missing manifest state.
- Stop if rollback/prevalidation cannot prevent partial unreported application.
- Stop if proposal state requires repository-local storage.
- Stop if apply expands beyond `openwiki/`.

## Validation evidence

- [ ] `bun run typecheck:shared` pass/fail.
- [ ] Proposal/store/apply focused tests pass/fail.
- [ ] `bun run test:shared` pass/fail.
- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Stale/replay/rollback/concurrency evidence recorded.
- [ ] Repository unchanged during proposal-generation test recorded.
- [ ] Independent validator result recorded.
- [ ] Skipped platform permission tests and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

# Step 5 — Isolated Pi SDK documentation agent

## Objective ID

`step-5-isolated-agent`

## Description

Implement the model-backed proposal generator as an isolated in-memory Pi SDK session with a dedicated prompt and capability-limited custom tools that read safe repository evidence and write only to proposal staging.

## Dependencies

- Step 3 query/source core.
- Step 4 proposal staging/store/validation core.
- Step 1 deterministic SDK isolation proof.

## Parallelization and edit-safety

- Read-only research on Pi SDK event/model/resource APIs and documentation-agent prompt requirements may run in parallel.
- Agent runner, custom worker tools, prompt, event aggregation, and tests are serialized because they share lifecycle and security contracts.

## Inputs / files to read

- `docs/pi-docs/sdk.md`
- `docs/pi-docs/extensions.md`
- Pi SDK examples `03-custom-prompt.ts`, `05-tools.ts`, and `06-extensions.ts`
- Pi subagent example `index.ts` and `README.md`
- `test/pi-sdk-session.ts`
- `packages/dummy-model/**`
- `docs/spikes/repo-wiki-openwiki-pi-sdk-research.md`
- `docs/decisions/repo-wiki-axi-storage-and-security.md`
- Step 3-4 public APIs.

## Outputs / files to change

- `packages/repo-wiki-axi/src/agent/runner.ts`
- `packages/repo-wiki-axi/src/agent/prompt.ts`
- `packages/repo-wiki-axi/src/agent/model.ts`
- `packages/repo-wiki-axi/src/agent/events.ts`
- `packages/repo-wiki-axi/src/agent/worker-tools.ts`
- `packages/repo-wiki-axi/src/service/propose.ts`
- `packages/repo-wiki-axi/test/agent-runner.test.ts`
- `packages/repo-wiki-axi/test/worker-tools.test.ts`
- `packages/repo-wiki-axi/test/propose-service.test.ts`
- Dummy rules/fixtures under package test conventions.
- `packages/repo-wiki-axi/README.md`

## Decision context

The primary safety claim depends on capability design, not prompt promises. The child agent must not see unrestricted built-ins or repository-local extension prompts. It should inherit Pi’s selected model and credential resolution, run in memory, stream bounded progress, honor abort, and dispose reliably. The host should generate the manifest from structured page metadata supplied through staging tools.

## Recommendation

Create the child session with a temporary empty cwd and agent directory, an explicit system prompt override, in-memory settings/session, the selected parent model/model registry, and an explicit allowlist containing only custom tools. Close custom tool implementations over the real repository root and proposal stage root so neither root is model-controlled.

## Execution steps

1. Implement model selection that defaults to `ctx.model` and validates optional `provider/model` overrides against `ctx.modelRegistry` availability.
2. Create a temporary empty runtime/resource environment that does not discover target-project or global extensions/skills/context files.
3. Define custom `wiki_source_query` modes for bounded inventory/search/inspect/changes/history using Step 3 core; never accept an arbitrary root.
4. Define custom `wiki_stage_page` modes for reading staged/existing wiki pages and upserting/removing staged pages only. Upsert requires title, summary, source paths, and content; host normalizes metadata.
5. Configure the child with no built-in tools and only the two custom tools.
6. Write the documentation prompt for init/update/repair:
   - ground claims in source tools and history evidence;
   - require `quickstart.md` for init;
   - keep navigation compact and avoid thin pages;
   - preserve useful existing docs;
   - update only affected pages where evidence supports it;
   - never request secrets or out-of-scope paths;
   - report uncertainties instead of inventing facts.
7. Stream compact progress through the parent tool’s `onUpdate`; retain detailed event/run evidence in proposal state, not parent model context.
8. On completion, host-build the manifest, validate stage, finalize proposal, and return structured usage/change/validation data.
9. On abort/error, dispose child session, mark proposal failed, clean temporary resources, and leave repository untouched.
10. Add deterministic dummy-model tests for init, update, repair, malformed worker calls, denied source reads, denied staging paths, abort, model error, no-op, and cleanup.
11. Add a test asserting normal project/global extensions and built-in tools are absent from the child tool list.
12. Run independent SDK/security validation.

## Acceptance criteria

- Child sessions use Pi’s configured model path without a second OpenWiki-style credentials file.
- Optional model override is validated and cannot target an unknown/unavailable model silently.
- Child tool inventory contains only approved custom tools.
- Target-project/global extensions, skills, context files, and built-in tools are absent.
- Source reads and stage writes are root-closed, bounded, secret-filtered, and cancellation-aware.
- Proposal generation writes only Pi-owned staging/state and leaves the repository byte-for-byte unchanged.
- Host-generated manifest is schema-valid and corresponds to staged pages/source mappings.
- Abort/error disposes sessions and temporary resources and returns actionable bounded diagnostics.
- Deterministic tests require no real provider.
- Independent validator approves the capability boundary and lifecycle cleanup.

## Stop conditions

- Stop if the child session needs unrestricted built-ins or normal extension discovery.
- Stop if Pi credentials/model selection cannot be reused without a parallel configuration store.
- Stop if model output can choose repository/staging roots or write arbitrary files.
- Stop if abort/session disposal leaks processes, timers, temp directories, or partial ready proposals.
- Stop if deterministic dummy-model coverage cannot exercise the full staged flow.

## Validation evidence

- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck:test:repo-wiki-axi` pass/fail.
- [ ] Worker/runner/propose focused tests pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Child tool inventory evidence recorded.
- [ ] Repository-unchanged assertion recorded.
- [ ] Abort/error cleanup evidence recorded.
- [ ] Independent validator result recorded.
- [ ] Skipped SDK/platform checks and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

## Phase 3 — Pi tools and command UX

# Step 6 — Register AXI tools and compact outputs

## Objective ID

`step-6-tool-surface`

## Description

Connect the shared query/proposal/apply cores and isolated generation service to the three public Pi tools with strict schemas, compact AXI output, structured details, progress updates, and tool-specific prompt guidance.

## Dependencies

- Step 3 query core.
- Step 4 proposal/apply core.
- Step 5 proposal generation service.

## Parallelization and edit-safety

- Serialized because all tools share the package entrypoint, schemas, formatting, service wiring, and prompt guidance.
- Independent read-only output-contract review may run in parallel with implementation but must not edit the same files.

## Inputs / files to read

- `docs/axi-tool-design-principles.md`
- `packages/fs-axi/index.ts`
- `packages/workspace-axi/index.ts`
- `packages/process-axi/index.ts`
- `packages/literature-axi/index.ts`
- `packages/repo-wiki-axi/src/schemas.ts`
- Step 3-5 services/types.

## Outputs / files to change

- `packages/repo-wiki-axi/index.ts`
- `packages/repo-wiki-axi/src/tools/query.ts`
- `packages/repo-wiki-axi/src/tools/propose.ts`
- `packages/repo-wiki-axi/src/tools/apply.ts`
- `packages/repo-wiki-axi/src/format.ts`
- `packages/repo-wiki-axi/src/next.ts`
- `packages/repo-wiki-axi/test/tools.test.ts`
- `packages/repo-wiki-axi/test/format.test.ts`
- `packages/repo-wiki-axi/README.md`

## Decision context

The public interface must embody AXI principles rather than expose internal service/CLI mechanics. Query is easy/read-only. Propose is repository-read-only but incurs model cost and source egress, so it requires `dryRun:true` or `confirm:true`. Apply mutates the repository and requires exact proposal confirmation.

## Recommendation

Register exactly the confirmed three tools. Keep default output small, return full structured records in `details`, provide one-to-three contextual next calls, and throw to signal invalid/failed operations. Prompt guidelines must name each tool explicitly and state security/cost/mutation semantics.

## Execution steps

1. Register `repo_wiki_query` with views and combined `context`/`changes` behavior.
2. Register `repo_wiki_propose` with strict `goal`, scope, model, limit, `dryRun`, and `confirm` validation.
3. Register `repo_wiki_apply` with proposal ID, stale preflight, and `confirm:true` requirement.
4. Implement concise text formatters following AXI output contracts, including totals, truncation, definitive empty states, warnings, and next steps.
5. Keep complete patches/transcripts out of default content; expose bounded proposal summaries and retrieval through query/full controls.
6. Stream proposal progress with `onUpdate` and cancellation signal.
7. Add prompt snippets/guidelines instructing Pi to use `repo_wiki_query(view:"context")` before broad exploration when a wiki exists, to preview/confirm proposal egress, and to review proposal before apply.
8. Ensure tools behave in TUI, RPC, JSON, and print modes without mandatory dialogs.
9. Add tests for schema combinations, error signaling, output caps, empty states, next steps, progress, cancellation, details shape, dry-run, and confirmation guards.
10. Run package-load smoke and independent AXI/security review.

## Acceptance criteria

- Exactly three public `repo_wiki_*` tools are model-visible.
- Tool schemas expose no raw command, arbitrary root, arbitrary state path, or unrestricted write operation.
- Query is read-only and bounded.
- Propose requires `dryRun:true` or `confirm:true`, reports provider/model/source scope, and never mutates the repository.
- Apply requires exact `proposalId` and `confirm:true` and refuses stale proposals.
- Default outputs are compact with structured details and contextual next steps.
- Errors are signaled by throws where appropriate, not fake success-shaped results.
- All Pi run modes are supported without hidden interactive prompts.
- Package tests/load smoke pass and independent validator approves AXI alignment.

## Stop conditions

- Stop if the public surface grows into a CLI mirror or adds overlapping tools.
- Stop if proposal cost/egress can occur without explicit intent.
- Stop if full patches/transcripts can overflow parent context by default.
- Stop if non-TUI modes require UI confirmation.
- Stop if apply can invoke generation or reinterpret a proposal.

## Validation evidence

- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck:test:repo-wiki-axi` pass/fail.
- [ ] Tool/format focused tests pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Package-load smoke pass/fail.
- [ ] TUI/RPC/JSON/print compatibility evidence recorded.
- [ ] Independent validator result recorded.
- [ ] Skipped checks and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

# Step 7 — `/wiki` UX and runtime ergonomics

## Objective ID

`step-7-command-ux`

## Description

Add a single human-facing `/wiki` command that composes status, browsing, proposal generation, proposal review, and confirmed apply without weakening tool guards, plus a compact optional status indicator for existing/stale wikis.

## Dependencies

- Step 6 public tools/services.

## Parallelization and edit-safety

- Serialized because command routing, status lifecycle, UI rendering, and package registration share runtime state.
- Read-only UX review can run independently.

## Inputs / files to read

- `docs/pi-docs/extensions.md`
- `docs/pi-docs/tui.md`
- Pi command/status/rendering examples referenced by extension docs.
- `packages/pi-resource-control/index.ts`
- `packages/handoff/index.ts`
- Step 6 tool/service APIs.

## Outputs / files to change

- `packages/repo-wiki-axi/src/command.ts`
- `packages/repo-wiki-axi/src/status.ts`
- `packages/repo-wiki-axi/src/render.ts` only if custom rendering is justified.
- `packages/repo-wiki-axi/index.ts`
- `packages/repo-wiki-axi/test/command.test.ts`
- `packages/repo-wiki-axi/test/status.test.ts`
- `packages/repo-wiki-axi/README.md`

## Decision context

Agents use typed tools; humans benefit from one discoverable command. The command may prompt in TUI/RPC modes, but model tools and print/JSON behavior must remain deterministic. Startup must stay cheap: wiki status detection may inspect bounded metadata, but generation, full snapshots, watchers, or child sessions must never start automatically.

## Recommendation

Implement `/wiki` with an interactive menu in TUI and concise textual status/follow-up guidance in non-interactive modes. Reuse service functions rather than recursively calling model tools. Require explicit review/confirmation before generation and apply. Set a small footer status only when a wiki exists or a proposal is pending; clear it on shutdown/reload.

## Execution steps

1. Register `/wiki` with subarguments or a menu for `status`, `outline`, `propose`, `review`, and `apply` while keeping one command namespace.
2. Use `ctx.ui.select/confirm` only when `ctx.hasUI`; require explicit args or return guidance in JSON/print modes.
3. Display model/egress scope before proposal generation.
4. Display changed-page/patch summary and validation before apply.
5. Preserve exact proposal/apply service guards; the command cannot bypass `confirm` or stale checks.
6. Add bounded startup/session status detection using manifest/proposal metadata only; no source scan/model call/watchers.
7. Clean status/widget state on `session_shutdown` and handle reload idempotently.
8. Add tests for cancellation, no UI, no wiki, stale wiki, pending proposal, failed proposal, stale apply, reload, and shutdown cleanup.
9. Update README examples and limitations.
10. Run independent UX/security validation.

## Acceptance criteria

- `/wiki` is the only new human command and is discoverable.
- TUI flow composes status/propose/review/apply with clear confirmation and cancellation.
- RPC/JSON/print modes do not hang or rely on unavailable custom UI.
- Startup/session hooks perform no model calls, source scans, watchers, timers, or repository writes.
- Status is compact, idempotent across reload, and cleaned on shutdown.
- Command paths cannot bypass model-egress or apply confirmation/staleness guards.
- Package tests pass and independent validator approves runtime lifecycle behavior.

## Stop conditions

- Stop if the command needs duplicate business logic instead of service reuse.
- Stop if startup status requires a full repository scan.
- Stop if any mode can auto-generate or auto-apply.
- Stop if UI behavior cannot degrade safely outside TUI.
- Stop if lifecycle hooks leak status/resources after reload/shutdown.

## Validation evidence

- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] Command/status focused tests pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] Command discovery smoke pass/fail.
- [ ] TUI vs no-UI behavior evidence recorded.
- [ ] Reload/shutdown cleanup evidence recorded.
- [ ] Independent validator result recorded.
- [ ] Skipped Pilotty/manual checks and reasons recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

## Phase 4 — E2E and acceptance

# Step 8 — Deterministic E2E, security, and failure coverage

## Objective ID

`step-8-e2e-security`

## Description

Close integration and security gaps with deterministic tests that exercise the complete query → propose → review → apply lifecycle and prove failure behavior across containment, secrets, stale state, cancellation, model errors, no-op updates, and Pi run modes.

## Dependencies

- Steps 3-7 complete and phase-committed.

## Parallelization and edit-safety

- Parallel-safe for read-only test-gap analysis, threat review, output-contract review, and documentation audit.
- Test fixture/rule/helper edits are serialized to avoid shared state and root script conflicts.

## Inputs / files to read

- `TESTING.md`
- `packages/dummy-model/AGENTS.md` and package docs/tests.
- `test/pi-sdk-session.ts`
- `test/pi-jsonl.ts`
- `test/pi-rpc-process.ts`
- `test/pi-isolation.ts`
- `scripts/local-test-gate.sh`
- `scripts/check-generated-artifacts.sh`
- All `packages/repo-wiki-axi` and shared repo-wiki implementation/tests.
- Step 1 decision/threat evidence.

## Outputs / files to change

- `packages/repo-wiki-axi/test/e2e-rules/*.rules.json`
- `packages/repo-wiki-axi/test/repo-wiki-e2e.test.ts`
- Additional focused package/shared test files and fixtures.
- Root deterministic smoke helper only if existing helpers cannot express the test safely.
- `TESTING.md` when commands/tier guidance changes.
- `docs/spikes/repo-wiki-axi-security-review.md` if the threat review produces durable findings.
- `docs/progress.md` when risk/gate state changes.

## Decision context

Unit tests cannot alone prove the child SDK session’s tool allowlist, repository non-mutation before apply, exact proposal application, abort propagation, or behavior through Pi’s real extension load path. Default validation must remain credential-free and deterministic.

## Recommendation

Use layered coverage: pure shared unit tests, package service tests, in-process SDK tests with `dummy/rulebot`, and one real Pi JSON/RPC process smoke if needed. Avoid brittle TUI snapshots; use stable event/tool/result assertions. Add explicit negative tests for every major security claim.

## Execution steps

1. Build a temporary representative repository fixture with source files, generated trees, secret files, an existing wiki, malformed/stale states, Git/Jujutsu/no-VCS variants where deterministic.
2. Add full init flow test:
   - query reports missing wiki;
   - confirmed propose creates ready external proposal;
   - repository remains unchanged;
   - proposal review is bounded;
   - confirmed apply creates exact staged docs/manifest.
3. Add full update/no-op/repair flows with dirty source content and source-page mappings.
4. Add negative tests for traversal, symlink escape, secret read, arbitrary stage path, built-in tool access, extension discovery, stale proposal, replay, concurrent apply, partial failure/rollback, expired proposal, unknown model, provider error, and malformed model tool calls.
5. Add abort/cancellation tests proving child disposal and failed proposal cleanup.
6. Add output-cap tests for huge source/wiki/patch/model transcript data.
7. Add no-real-credential assertion and isolated state-root cleanup.
8. Add package-load and command/tool discovery smoke through SDK or JSON/RPC.
9. Run an independent security/acceptance validator that did not write the tests; require it to identify missing adversarial cases.
10. Run a bounded repair loop for related failures and rerun the independent validator.

## Acceptance criteria

- Deterministic E2E proves the complete staged lifecycle and exact repository diff.
- The repository is unchanged before apply in every generation path, including model error and abort.
- Child tool allowlist and extension/resource isolation are asserted.
- Containment, secrets, stale/replay, rollback, concurrency, retention, no-op, truncation, and cleanup failures are covered.
- Dirty working-copy source changes are detected independent of Git `HEAD`.
- Tests run without network or real credentials.
- Package/shared typechecks and tests pass.
- Independent validator finds no unmitigated high-severity gap.

## Stop conditions

- Stop if any test shows repository mutation before confirmed apply.
- Stop if worker access can escape approved tools/roots or read denied secrets.
- Stop if stale/replayed proposal tests fail.
- Stop if cancellation leaks sessions/temp/state or leaves a ready proposal.
- Stop if deterministic tests require real providers or network.
- Stop if failures remain after two repair iterations.

## Validation evidence

- [ ] `bun run typecheck:shared` pass/fail.
- [ ] `bun run test:shared` pass/fail.
- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck:test:repo-wiki-axi` pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] SDK/JSON/RPC E2E command and pass/fail recorded.
- [ ] Security negative-test matrix reviewed.
- [ ] Independent validator result recorded.
- [ ] Repair iterations and outcomes recorded.
- [ ] Generated artifacts created/removed recorded.
- [ ] `jj status --no-pager` inspected.
- [ ] Workflow subagents made no commits.

# Step 9 — Documentation, package integration, and acceptance closure

## Objective ID

`step-9-acceptance`

## Description

Finalize user/agent documentation, root package/test integration, acceptance records, and global validation so the extension is installable, understandable, and safe to use without relying on design-chat context.

## Dependencies

- Step 8 deterministic acceptance coverage passes.

## Parallelization and edit-safety

- Parallel-safe for read-only docs/API consistency review and validation analysis.
- Serialized for package/root docs, root scripts/manifest, lockfile, progress, and acceptance decision edits.

## Inputs / files to read

- `packages/repo-wiki-axi/AGENTS.md`
- `packages/repo-wiki-axi/README.md`
- `package.json`
- `AGENTS.md`
- `README.md`
- `TESTING.md`
- `scripts/local-test-gate.sh`
- `scripts/check-generated-artifacts.sh`
- All phase reports and validation evidence.
- `docs/progress.md`

## Outputs / files to change

- `packages/repo-wiki-axi/README.md`
- `packages/repo-wiki-axi/AGENTS.md`
- Root `AGENTS.md`
- Root `README.md`
- Root `TESTING.md`
- Root `package.json`
- `bun.lock` only if legitimately required.
- `docs/decisions/repo-wiki-axi-mvp-acceptance.md`
- `docs/progress.md`
- This plan’s status/checklist only if the repository’s plan-completion convention calls for it.

## Decision context

The extension is not accepted merely because package tests pass. Users and future agents need exact tool examples, state locations, privacy/model-egress behavior, proposal review/apply semantics, limits, non-goals, troubleshooting, and cleanup guidance. Root package scripts and docs must remain aligned.

## Recommendation

Document the safe default workflow first: status/context query, propose dry-run, confirmed proposal generation, proposal review, and confirmed apply. Clearly state that repository content may be sent to the selected model only after confirmed proposal generation and that generated docs remain reviewable. Record deferred work rather than adding it during closure.

## Execution steps

1. Audit public schemas, prompt guidance, tool output, command UX, package docs, and root docs for exact agreement.
2. Document installation/load behavior, tool/command examples, output/state paths, privacy/egress, model selection, limits, cleanup, failure recovery, and proposal retention.
3. Document generated wiki contract and manifest ownership.
4. Document Git/Jujutsu/snapshot semantics and no-VCS behavior.
5. Update root package map, scripts, `TESTING.md`, and local gate if needed.
6. Run package/shared/root validation and generated artifact guard.
7. Run `bun run test:local-gate`.
8. Have an independent final validator review code, tests, docs, non-goals, phase reports, and exact `jj status`.
9. Run focused repair and revalidation if needed; stop after two failed iterations.
10. Write `docs/decisions/repo-wiki-axi-mvp-acceptance.md` with evidence, known limitations, and deferred milestones.
11. Update `docs/progress.md` and plan status/checklist according to repository convention.

## Acceptance criteria

- Package/root docs accurately describe all three tools and `/wiki` without relying on the design discussion.
- Privacy/model-egress, staging, stale checks, state paths, retention, and repository mutation boundaries are explicit.
- Root Pi manifest, scripts, package map, tests, and lockfile are aligned.
- `bun run typecheck`, `bun run test`, generated artifact guard, and `bun run test:local-gate` pass.
- Independent final validation passes.
- MVP acceptance decision exists and lists non-goals/deferrals.
- Phase report identifies exact filesets safe for the final Jujutsu commit.

## Stop conditions

- Stop if package and root docs disagree with runtime behavior.
- Stop if any global/local-gate failure is related to this extension after repair.
- Stop if final diff includes unrelated pre-existing work.
- Stop if a high-severity security/privacy risk remains unresolved.
- Stop rather than adding deferred embeddings, connectors, CI, hosted UI, or automatic instruction-file mutation during acceptance closure.

## Validation evidence

- [ ] `bun run typecheck:shared` pass/fail.
- [ ] `bun run test:shared` pass/fail.
- [ ] `bun run typecheck:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck:test:repo-wiki-axi` pass/fail.
- [ ] `bun run test:repo-wiki-axi` pass/fail.
- [ ] `bun run typecheck` pass/fail.
- [ ] `bun run test` pass/fail.
- [ ] `bash scripts/check-generated-artifacts.sh` pass/fail.
- [ ] `bun run test:local-gate` pass/fail.
- [ ] Independent final validator result recorded.
- [ ] Skipped validations and reasons recorded.
- [ ] Acceptance decision path recorded.
- [ ] Important final diffs reviewed.
- [ ] `jj status --no-pager` inspected and exact commit filesets recorded.
- [ ] Workflow subagents made no commits.

## Suggested implementation order summary

1. Commit this plan separately if desired, then establish a clean Jujutsu workspace/change for implementation.
2. Run Phase 0 to preserve OpenWiki/Pi SDK research, prove child-session isolation, and close storage/security decisions.
3. Have the primary orchestrator validate and commit Phase 0.
4. Run Phase 1: scaffold contracts first, then implement safe deterministic query/snapshot core.
5. Validate independently and commit Phase 1.
6. Run Phase 2: build immutable proposal/apply storage first, then the isolated model-backed proposal agent.
7. Validate the capability and repository-non-mutation boundary independently, then commit Phase 2.
8. Run Phase 3: expose the three AXI tools, then add `/wiki` UX without automatic generation.
9. Validate public contracts/run modes and commit Phase 3.
10. Run Phase 4 deterministic E2E/security coverage, global docs/integration, local gate, and acceptance decision.
11. Commit Phase 4 only after independent final validation; leave deferred features for separate plans.

## Agent prompt for phased execution

```md
Implement `docs/plans/repo-wiki-axi-implementation-plan.md` through `/workflow-implement-plan` one phase at a time. You are the primary orchestrator only: launch the phase workflow, review its report, ask for required approvals, inspect Jujutsu state, and commit the validated phase with explicit filesets. All research, edits, validation, review, repair, and synthesis must happen inside workflows. Start with Phase 0 and do not begin if the existing dirty working change cannot be isolated. Within each phase, run file-changing objectives sequentially, use an independent validation agent, allow at most two focused repair iterations, and stop on unresolved security/storage decisions or validation failure. Workflow subagents must not commit. After each successful phase, commit it with Jujutsu and start the next phase from a fresh working change.
```

## Agent prompt for dynamic workflow execution

```md
Use `/workflow-from-plan docs/plans/repo-wiki-axi-implementation-plan.md docs/workflows/implement-repo-wiki-axi.workflow.js` to generate a reviewable workflow script. Do not run it without explicit approval. The generated workflow must extract the objective manifest, preserve the five phase groups, parallelize only read-only research/review, implement file-changing objectives sequentially within each phase, invoke an independent validation agent, run a bounded repair loop, return phase reports, and never commit. For actual implementation, prefer `/workflow-implement-plan` so the primary orchestrator can perform one Jujutsu commit after each validated phase.
```

## Non-goals

- Shipping or wrapping LangChain/OpenWiki as a runtime dependency.
- Reproducing OpenWiki’s personal-brain mode, Gmail, Notion, Slack, X, Hacker News, or web-search connectors.
- Adding embeddings, semantic/vector search, a database server, or hosted wiki UI.
- Automatically loading the whole wiki into every Pi turn.
- Automatically generating/updating docs on Pi startup, file changes, schedules, or session settlement.
- Automatically editing `AGENTS.md`, `CLAUDE.md`, source code, or files outside `openwiki/`.
- Adding GitHub Actions/GitLab CI auto-update or auto-apply in this milestone.
- Providing arbitrary shell, arbitrary filesystem writes, arbitrary output roots, or generic agent passthrough tools.
- Replacing `fs-axi`, `workspace-axi`, `jujutsu-axi`, Logseq, Obsidian, web, or session domain responsibilities.
- Building a general-purpose nested-agent framework; only the documentation proposal use case is in scope.
- Requiring real model credentials or network access in default tests.
- Supporting binary repositories, generated API reference extraction, or language-specific semantic indexing beyond existing bounded source inspection in the MVP.
- Guaranteeing generated documentation truth; proposals remain reviewable model output grounded in bounded evidence.

## Risks and gates

| Risk/Gate | Impact | Mitigation | Gate |
|---|---|---|---|
| Dirty target repository with 60 pre-existing changed files | Feature work or commits could absorb unrelated changes | Dedicated Jujutsu workspace/fresh change; explicit filesets; stop on overlap | Before Phase 0 and every phase commit |
| SDK isolation does not exclude normal extensions/tools | Worker could gain unintended capabilities or recurse | Deterministic Step 1 spike; temp cwd/agent dir; explicit custom-tool allowlist; tool inventory assertion | Phase 0 / Step 5 |
| Duplicate or unavailable model credential path | Extension would recreate OpenWiki configuration or fail unpredictably | Reuse current model/model registry; validate override; stop if separate credential store is required | Step 1 / Step 5 |
| Repository content sent without intent | Privacy/cost surprise | `repo_wiki_propose` requires `dryRun:true` or `confirm:true`; preview provider/model/source scope | Step 6 |
| Source-secret leakage | Credentials or private material could reach the model/output | Fail-closed deny policy, content/path tests, bounded errors, no `.env` reads | Step 3 / Step 8 |
| Path or symlink escape | Read/write outside repository, wiki, or proposal roots | Realpath containment, safe relative paths, symlink fixtures, root-closed tools | Steps 3-5 / Step 8 |
| Proposal generation mutates repository | Violates primary safety claim | External private staging; worker has no repository write tool; byte-for-byte tests | Steps 4-5 / Step 8 |
| Reviewed proposal differs from applied diff | Review becomes meaningless | Immutable hashes, exact operations, stale preflight, rollback, apply tests | Step 4 / Step 8 |
| Stale/replayed proposal applies | Overwrites newer docs/source state | Source/wiki fingerprints, lifecycle state, single apply, expiry tests | Step 4 / Step 8 |
| Multi-file partial application | Wiki may become inconsistent | Prevalidate all operations, file queues, backups/rollback, failure injection tests | Step 4 |
| Query output/context bloat | Model context degradation | Lexical ranking, source maps, maxChars/limits, truncation metadata, compact defaults | Step 3 / Step 6 |
| Source snapshot cost on large repositories | Slow status/update and excessive hashing | Ignore/generated policy, caps, cached detailed state, bounded status path, benchmark fixture | Step 3 / Step 8 |
| Git/Jujutsu semantic drift | Wrong incremental scope or missed dirty changes | Source snapshot is authoritative; VCS evidence advisory and bounded | Step 3 |
| Model generates inaccurate or thin docs | Low trust/usefulness | Grounded source tools, source mappings, stage validation, review-before-apply, repair mode | Steps 5-6 / Step 8 |
| Child session/model failure or abort leaks state | Temp files/sessions/proposals accumulate | Abort propagation, dispose/finally cleanup, failed lifecycle state, retention tests | Step 5 / Step 8 |
| UX bypasses safety in TUI or fails headlessly | Inconsistent behavior and hidden writes | Service-level guards; `ctx.hasUI` gating; no-UI tests; one `/wiki` command | Step 7 |
| Scope creep into personal memory/CI/vector search | Delays MVP and crosses package boundaries | Explicit non-goals and stop conditions; separate future plans | Every phase |
| Root validation affected by unrelated ongoing work | Acceptance evidence ambiguous | Package-local checks first; isolated workspace; explicit related/unrelated failure analysis | Every phase / Step 9 |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---:|
| Plan has required YAML frontmatter including workflow readiness | File frontmatter | Complete |
| Assumptions and prerequisites frame the body | Opening paragraph and `## Scope and milestone boundary` | Complete |
| Required reading list is concrete | `## Before starting` | Complete |
| Architectural/product claim is explicit | `## Architectural/product claim` | Complete |
| Agent/orchestrator/workflow/commit rules are explicit | `## Agent execution rules` | Complete |
| Per-step/phase validation and repair rules are explicit | `## Ground rule for every step and phase` | Complete |
| Confirmed design decisions are preserved | `## Confirmed implementation decisions` | Complete |
| Bounded open decisions are identified | `## Open decisions to resolve first` | Complete |
| Forbidden implementation/workflow shortcuts are explicit | `## Forbidden shortcuts` | Complete |
| Resumable checklist contains required columns | `## Step checklist` | Complete |
| Mandatory phase execution groups contain commit gates/messages | `## Phase execution groups` | Complete |
| Dynamic workflow metadata and exact manifest columns exist | `## Dynamic workflow metadata` | Complete |
| Workflow conversion notes cover extraction, phases, parallelism, validation, repair, synthesis, and commits | `### Workflow conversion notes` | Complete |
| Ralph metadata/config/objective seed exists with exact columns | `## Ralph workflow metadata` | Complete |
| Every step has stable objective ID and exact required subsection structure | Steps 1-9 | Complete |
| Shared vs extension ownership boundary is explicit | Confirmed decisions and Steps 2-6 | Complete |
| Query/propose/apply public surface is fixed | Confirmed decisions and Steps 2/6 | Complete |
| Staged non-mutating generation and confirmed exact apply are planned | Steps 4-6 | Complete |
| Child Pi SDK capability isolation is explicitly proven/tested | Steps 1 and 5 | Complete |
| Snapshot authority and Git/Jujutsu advisory boundary are planned | Steps 1 and 3 | Complete |
| Deterministic no-real-model acceptance coverage is planned | Step 8 | Complete |
| Required ending sections are present | Final sections below Phase 4 | Complete |
| Implementation was not started | Only this plan document was created | Complete |
| Final implementation validation has passed | Future phase evidence | Not started |
