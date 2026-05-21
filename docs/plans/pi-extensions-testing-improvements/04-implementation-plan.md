# 04 — Atomic Implementation Plan

This plan is for future implementation agents. Do not implement it as part of this RFC-only session.

Each task is intended to be independently reviewable and testable. Prefer small PRs/changesets.

## Phase 0 — Preflight and branch hygiene

### T00. Confirm root, tools, and current VCS state

- **Dependencies:** none.
- **Read:** `.pi/skills/pi-extensions-testing/SKILL.md`, this RFC's `evidence.md`.
- **Run:**
  ```bash
  pwd
  git rev-parse --show-toplevel 2>/dev/null || jj root 2>/dev/null
  command -v bun pi pilotty jq
  jj status 2>/dev/null || git status --short
  ```
- **Acceptance:** implementation notes record root/tool availability and unrelated dirty files are left untouched.

### T01. Decide implementation slice

- **Dependencies:** T00.
- **Action:** choose one independent slice from this plan. Do not mix PAM baseline fixes with Pilotty/CI/coverage unless the task explicitly depends on them.
- **Acceptance:** PR/change description references task IDs and exact validation commands.

## Phase 1 — Restore PAM typecheck baseline

Do this before adding new PAM coverage.

### PAM-TC-01. Fix `packages/pam/test/store.test.ts` private backend access

- **Dependencies:** T00.
- **File:** `packages/pam/test/store.test.ts`.
- **Problem:** `bun run typecheck:test:pam` reports private `MeshStore.backend` access.
- **Action options:**
  1. Use public MeshStore APIs if they exist.
  2. Keep backend object in a local variable before passing it into `MeshStore`, then use that variable in assertions.
  3. If backend internals are intentionally tested, add a narrow test-only public accessor only after architecture review.
- **Do not:** make `MeshStore.backend` public just to satisfy tests unless that is an intentional API decision.
- **Validation:**
  ```bash
  bun run typecheck:test:pam
  cd packages/pam && bun test test/store.test.ts
  ```
- **Acceptance:** no TS2341 private-access errors remain.

### PAM-TC-02. Update stale `MeshRun` and run/task literal shapes

- **Dependencies:** PAM-TC-01 can be parallel if edits do not overlap.
- **File:** `packages/pam/test/store.test.ts`.
- **Problem:** tests use missing `MeshRun` import/name and stale fields `context`, `events`, `children`, plus stale statuses like `"open"`/`"pending"`.
- **Action:** import or avoid current public types; update object literals to current `MeshRun`/task shapes using valid fields and statuses.
- **Validation:** same as PAM-TC-01.
- **Acceptance:** no TS2304/TS2353/TS2322 errors for `MeshRun`, stale fields, or stale statuses remain.

### PAM-TC-03. Update stale `MeshEvent` literals

- **Dependencies:** PAM-TC-01/02 if same file edits overlap.
- **File:** `packages/pam/test/store.test.ts`.
- **Problem:** `MeshEvent` literals are missing current fields such as artifact/event/causality/link metadata.
- **Action:** add a test fixture builder for valid mesh events or use an existing event creation API so tests do not hand-roll stale shapes.
- **Validation:**
  ```bash
  bun run typecheck:test:pam
  cd packages/pam && bun test test/store.test.ts
  ```
- **Acceptance:** no `MeshEvent` type errors remain.

### PAM-TC-04. Add/adjust store test fixture helpers

- **Dependencies:** PAM-TC-01 through PAM-TC-03.
- **File candidates:** `packages/pam/test/store.test.ts`, `packages/pam/test/helpers/storeFixtures.ts`.
- **Action:** extract small builders for current run/task/event records if repeated.
- **Validation:** `bun run typecheck:test:pam`; targeted store test.
- **Acceptance:** fixtures reduce duplicated stale literals and future drift risk.

### PAM-TC-05. Prove PAM test typecheck is green

- **Dependencies:** PAM-TC-01 through PAM-TC-04.
- **Run:**
  ```bash
  bun run typecheck:test:pam
  bun run typecheck:test
  bun run typecheck
  ```
- **Acceptance:** commands pass; any remaining failures are outside PAM test typecheck and get new task IDs.

## Phase 2 — Restore PAM unit baseline

### PAM-CL-01. Classify failing PAM clusters before edits

- **Dependencies:** PAM-TC-05 preferred, but can begin with current failing output.
- **Read:** `packages/pam/docs/pam_rlm_ralph_test_quarantine.md`.
- **Action:** create a private implementation note or PR description classifying failures as `contract`, `architecture`, `migration`, or `legacy`.
- **Do not:** skip/quarantine tests without recording required quarantine metadata.
- **Validation:** none beyond review.
- **Acceptance:** every failing cluster has an owner task and classification.

### PAM-CL-02. Add typed agent definition fixture builder

- **Dependencies:** PAM-CL-01.
- **Problem evidence:** many failures throw `No typed agent definition is registered for <agent>` from `packages/pam/src/core/runtime/manifest.ts` `definitionFor`.
- **File candidates:** `packages/pam/test/helpers/typedDefinitions.ts`, invocation-related tests.
- **Action:** create a helper that seeds `AgentRecord` plus current typed definition/revision summary required by invocation manifests.
- **Affected tests:** `invocation-runner.test.ts`, `sdk-session-worker-backend.test.ts`, `invocation-manifest.test.ts`, policy/daemon/flow call clusters.
- **Validation:**
  ```bash
  cd packages/pam && bun test test/invocation-runner.test.ts test/sdk-session-worker-backend.test.ts
  ```
- **Acceptance:** typed-definition errors are gone in targeted cluster.

### PAM-CL-03. Update invocation/manifest tests to use typed fixtures

- **Dependencies:** PAM-CL-02.
- **Files:** invocation, manifest, policy, daemon server, replay input, flow call tests that prepare invocations.
- **Action:** replace hand-rolled stale agent seeds with typed fixture helper.
- **Validation:** run the smallest affected test file set, then `bun run test:pam` when cluster is green.
- **Acceptance:** manifest/invocation failure count is materially reduced without weakening assertions.

### PAM-CL-04. Add durable ProgramRun/NodeRun fixture builder

- **Dependencies:** PAM-CL-01.
- **Problem evidence:** projection tests throw `Unknown ProgramRun: <id>` from `packages/pam/src/services/projections.ts`.
- **File candidates:** `packages/pam/test/helpers/durableFixtures.ts`.
- **Action:** create builder that appends current durable execution events and/or state objects required by `DurableExecutionIndex` projectors.
- **Affected tests:** `durable-topology-timeline.test.ts`, `loop-rlm-projections.test.ts`, `program-monitor.test.ts`, flow call projection tests.
- **Validation:** targeted projection test files.
- **Acceptance:** Unknown ProgramRun/NodeRun errors disappear in targeted tests.

### PAM-CL-05. Align attention projection tests to current semantics

- **Dependencies:** PAM-CL-01; PAM-CL-04 if attention derives from durable events.
- **Files:** `packages/pam/test/attention.test.ts`, `packages/pam/test/durable-budget.test.ts`, public-surface attention expectations.
- **Action:** determine whether current behavior should derive legacy attention items. If yes, fix fixture seeds/projector. If no, classify old expectations and add replacement tests for current public contract.
- **Validation:**
  ```bash
  cd packages/pam && bun test test/attention.test.ts test/durable-budget.test.ts test/public-surface.test.ts
  ```
- **Acceptance:** attention-related failures are resolved without hiding public UI contract regressions.

### PAM-CL-06. Align projection/search/completion fixture expectations

- **Dependencies:** PAM-CL-04.
- **Files:** `projections.test.ts`, `completions.test.ts`, `lineage-projection.test.ts`, `timeline-projection.test.ts`, `actions.test.ts` as needed.
- **Action:** update fixtures so relation/search/completion indexes receive current durable events and object refs; update expected output only when contract intentionally changed.
- **Validation:** targeted test files.
- **Acceptance:** projection/search/completion clusters pass.

### PAM-CL-07. Record any legitimate quarantine/deletion

- **Dependencies:** PAM-CL-01 and attempted targeted fixes.
- **File:** `packages/pam/docs/pam_rlm_ralph_test_quarantine.md`.
- **Action:** if a test encodes obsolete private implementation details, record required metadata and add/point to replacement coverage.
- **Validation:** review plus targeted replacement tests.
- **Acceptance:** no skipped/deleted tests lack a policy entry.

### PAM-CL-08. Prove PAM package is green

- **Dependencies:** PAM-CL-02 through PAM-CL-07.
- **Run:**
  ```bash
  bun run typecheck:test:pam
  bun run test:pam
  ```
- **Acceptance:** both pass.

### PAM-CL-09. Prove root baseline is green

- **Dependencies:** PAM-TC-05 and PAM-CL-08.
- **Run:**
  ```bash
  bun run typecheck
  bun run test
  ```
- **Acceptance:** both pass.

## Phase 3 — Shared deterministic helper layer

### HLP-01. Add isolated Pi environment helper

- **Dependencies:** root baseline preferred; can be independent if tests are added in same PR.
- **File:** `test/pi-isolation.ts`.
- **Action:** create temp directories and environment for Pi CLI/SDK tests: `PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`, package store dirs, `NO_COLOR=1`, cleanup.
- **Validation:** unit test for helper or first consumer test.
- **Acceptance:** helper creates only expected temp/log directories and restores env.

### HLP-02. Add JSONL parser/normalizer helper

- **Dependencies:** HLP-01 optional.
- **File:** `test/pi-jsonl.ts`.
- **Action:** parse stdout JSONL, collect non-JSON diagnostics if needed, normalize timestamps/session ids/absolute paths, assert event subsequences.
- **Validation:** refactor `packages/dummy-model/test/cli-smoke.test.ts` or add helper unit test.
- **Acceptance:** existing CLI smoke assertions pass via helper.

### HLP-03. Add RPC process helper

- **Dependencies:** HLP-02.
- **File:** `test/pi-rpc-process.ts`.
- **Action:** spawn `pi --mode rpc`, send commands, wait for response or event types, capture stderr, timeout/kill reliably.
- **Validation:** refactor `packages/shared/test/pi-rpc-smoke.test.ts`.
- **Acceptance:** `bun run test:pi-rpc` passes and child cleanup is deterministic.

### HLP-04. Add dummy-model Pi args/env builder

- **Dependencies:** HLP-01.
- **File:** `test/dummy-pi.ts`.
- **Action:** produce command args/env for explicit dummy load and extension-under-test paths.
- **Required flags:** `--no-extensions`, `-e ./packages/dummy-model/index.ts`, `--provider dummy`, `--model rulebot`, `--no-session` by default.
- **Validation:** unit test generated args; first Hunkdiff consumer.
- **Acceptance:** dummy-model remains explicit-load only.

### HLP-05. Add SDK session helper

- **Dependencies:** HLP-01.
- **File:** `test/pi-sdk-session.ts`.
- **Action:** wrap `DefaultResourceLoader`, `AuthStorage`, `ModelRegistry`, `SessionManager.inMemory`, `SettingsManager.inMemory`, and model selection.
- **Validation:** refactor `packages/dummy-model/test/sdk-integration.test.ts` or add Hunkdiff SDK test.
- **Acceptance:** can load dummy-model plus an extension under test and select `dummy/rulebot`.

### HLP-06. Update package test typecheck includes

- **Dependencies:** whichever packages consume helpers.
- **Files:** package `tsconfig.test.json` files; add dummy-model test tsconfig if needed.
- **Action:** include root test helpers without broadening production compile.
- **Validation:** package test typecheck scripts.
- **Acceptance:** typecheck passes for every package that imports shared helpers.

## Phase 4 — Deterministic dummy-model E2E vertical slice

### E2E-01. Add Hunkdiff dummy rule fixture

- **Dependencies:** HLP-04.
- **File:** `packages/hunkdiff/test/e2e-rules/hunk-session-list.rules.json`.
- **Action:** first rule emits `hunk_session_list` tool call with explicit id and `callIndex: 0`; second rule matches `lastToolResult.toolName: "hunk_session_list"` and emits final text.
- **Validation:** fixture parsing through dummy-model test helper or consumer test.
- **Acceptance:** fixture is deterministic and does not require live Hunk sessions.

### E2E-02. Add Hunkdiff SDK dummy tool-call test

- **Dependencies:** HLP-05, E2E-01.
- **File:** `packages/hunkdiff/test/sdk-dummy-e2e.test.ts`.
- **Action:** load dummy-model + Hunkdiff extension; enable `hunk_session_list`; prompt fixture; assert tool start/end and final text.
- **Validation:**
  ```bash
  cd packages/hunkdiff && bun test test/sdk-dummy-e2e.test.ts
  bun run typecheck:test:hunkdiff
  ```
- **Acceptance:** passes without real model and without live Hunk daemon.

### E2E-03. Add Hunkdiff JSON CLI dummy test

- **Dependencies:** HLP-02, HLP-04, E2E-01.
- **File:** `packages/hunkdiff/test/json-dummy-e2e.test.ts` or combined CLI/RPC file.
- **Action:** spawn `pi --mode json` with dummy fixture and Hunkdiff extension; assert event subsequence.
- **Validation:** package test script or opt-in root script depending on `pi` availability.
- **Acceptance:** deterministic JSONL assertion with child stderr on failure.

### E2E-04. Add Hunkdiff RPC dummy test

- **Dependencies:** HLP-03, HLP-04, E2E-01.
- **File:** same as E2E-03 or separate.
- **Action:** spawn `pi --mode rpc`; send prompt; assert response and event subsequence.
- **Validation:** root deterministic CLI/RPC script.
- **Acceptance:** no hanging child process; passes with `pi` on PATH.

### E2E-05. Add deterministic abort fixture and one abort test

- **Dependencies:** HLP-03 or HLP-05.
- **File candidates:** `packages/dummy-model/test/fixtures/delayed-abort.rules.json`, cross-package fixture if extension-specific.
- **Action:** use dummy `delayMs` to test abort through SDK or RPC.
- **Validation:** targeted abort test.
- **Acceptance:** deterministic abort coverage without real model.

## Phase 5 — Package-specific gap fill

### PKG-DM-01. Add dummy-model test typecheck

- **Dependencies:** HLP-06 optional.
- **Files:** `packages/dummy-model/tsconfig.test.json`, `package.json` scripts.
- **Action:** include `index.ts`, `src/**/*.ts`, `test/**/*.ts`, root test helpers if used.
- **Validation:** `bun run typecheck:test:dummy-model`.
- **Acceptance:** root `typecheck:test` includes dummy-model tests if desired.

### PKG-DM-02. Add dummy rule config discovery test

- **Dependencies:** none.
- **Files:** dummy-model tests.
- **Action:** verify `.pi/dummy-model/rules.json` discovery in temp cwd when `PI_DUMMY_RULES` is unset.
- **Validation:** `bun run test:dummy-model`.
- **Acceptance:** default discovery is documented and tested.

### PKG-IK-01. Add Improvement Kit JSON/RPC command smoke

- **Dependencies:** HLP-01/HLP-03.
- **Files:** `packages/improvement-kit/test/rpc-commands.test.ts`.
- **Action:** run real Pi RPC with Improvement Kit only and isolated store; assert `/fb` or command-discovery equivalent, record/list behavior where protocol supports commands.
- **Validation:** targeted test; root opt-in script if `pi` required.
- **Acceptance:** moves semantic command assertion out of broad Pilotty.

### PKG-PW-01. Automate no-model/unsupported-model preflight where possible

- **Dependencies:** HLP-03 optional.
- **Files:** Prompt Workbench tests.
- **Action:** test command behavior that fails before generation without real provider.
- **Validation:** `bun run test:prompt-workbench`.
- **Acceptance:** real canary remains only for Codex provider behavior.

### PKG-PW-02. Map manual-validation items to automated tests

- **Dependencies:** PKG-PW-01.
- **File:** `packages/prompt-workbench/docs/manual-validation.md`.
- **Action:** mark automated checks and retain true manual/canary checks.
- **Validation:** docs review.
- **Acceptance:** future agents know which checks are default tests vs manual.

### PKG-SH-01. Refactor shared RPC smoke to helper

- **Dependencies:** HLP-03.
- **File:** `packages/shared/test/pi-rpc-smoke.test.ts`.
- **Action:** remove duplicated process parsing logic.
- **Validation:** `bun run test:pi-rpc`.
- **Acceptance:** helper is proven by existing smoke.

### PKG-SH-02. Keep root package-load contract explicit

- **Dependencies:** none.
- **File:** `packages/shared/test/pi-package-load.test.ts`.
- **Action:** update only if root manifest intentionally changes. Do not include dummy-model.
- **Validation:** `bun run test:shared`.
- **Acceptance:** root extension list remains user-facing only.

## Phase 6 — Pilotty and real canary boundary

### PIL-01. Strengthen generated artifact/status guard in Pilotty scripts

- **Dependencies:** artifact helper optional.
- **Files:** `scripts/dummy-model-pilotty-smoke.sh`, `scripts/pi-extensions-pilotty-e2e.sh`, `scripts/prompt-workbench-pilotty-e2e.sh`.
- **Action:** compare full VCS status including untracked/generated paths, not just `git diff --name-only`; support `LOG_DIR` outside repo.
- **Validation:** run script with temp `LOG_DIR` where tools exist; inspect status before/after.
- **Acceptance:** generated additions are detected even if ignored patterns exist.

### PIL-02. Add dummy-model model/tool session to broad Pilotty suite

- **Dependencies:** E2E-01.
- **File:** `scripts/pi-extensions-pilotty-e2e.sh`.
- **Action:** add a default deterministic session with dummy-model + Hunkdiff; assert stable final text/tool visibility.
- **Validation:** `bash scripts/pi-extensions-pilotty-e2e.sh` with no real model.
- **Acceptance:** model-dependent default Pilotty coverage does not require `RUN_MODEL_TESTS=1`.

### PIL-03. Add deterministic interrupt Pilotty smoke

- **Dependencies:** E2E-05.
- **File:** `scripts/pi-extensions-pilotty-e2e.sh`.
- **Action:** run delayed dummy prompt, send interrupt key(s), assert prompt usable or generating state cleared.
- **Validation:** broad Pilotty script.
- **Acceptance:** default interrupt UI coverage without real provider.

### PIL-04. Rename/split real-model gates

- **Dependencies:** PIL-02/PIL-03 preferred.
- **Files:** scripts and docs.
- **Action:** replace or supplement `RUN_MODEL_TESTS=1` with `RUN_REAL_MODEL_CANARIES=1`; keep backward-compatible alias if useful.
- **Validation:** default script skips canaries; env-gated run attempts canaries.
- **Acceptance:** canary boundary is obvious.

### PIL-05. Preserve Prompt Workbench Codex canary

- **Dependencies:** none.
- **File:** `scripts/prompt-workbench-pilotty-e2e.sh`.
- **Action:** document as opt-in canary; do not add to default `bun run test`.
- **Validation:** docs review; optional manual run only with credentials.
- **Acceptance:** provider-specific coverage remains available but non-default.

## Phase 7 — Generated artifact hygiene outside Pilotty

### ART-01. Add generated artifact guard script

- **Dependencies:** none.
- **File:** `scripts/check-generated-artifacts.sh` or similar.
- **Action:** fail if generated paths appear in VCS status as added/modified/tracked; use `jj status` when available else `git status --porcelain --untracked-files=all`.
- **Validation:** run in current dirty worktree should report existing generated additions.
- **Acceptance:** guard detects tracked/added generated files and can be used in CI.

### ART-02. Add script-local cleanup guidance

- **Dependencies:** ART-01.
- **Files:** script comments and README.
- **Action:** document `LOG_DIR`, `KEEP_SESSIONS`, temp dirs, and how to avoid committing artifacts.
- **Validation:** docs review.
- **Acceptance:** users can run smokes without polluting the repo.

## Phase 8 — CI readiness

### CI-01. Add non-blocking CI skeleton or wait for PAM green

- **Dependencies:** decision on CI provider; PAM-CL-09 for required gate.
- **Files:** `.github/workflows/test.yml` if GitHub Actions.
- **Action:** setup checkout, Bun, install, source typecheck, package tests. If PAM still red, either wait or mark stabilization job non-required.
- **Validation:** workflow syntax plus local command parity.
- **Acceptance:** CI design does not normalize a red root gate as acceptable final state.

### CI-02. Add deterministic CLI/RPC job

- **Dependencies:** HLP/E2E tasks and reliable `pi` install path.
- **Action:** run `bun run test:dummy-model:cli` and `bun run test:pi-rpc`.
- **Validation:** CI green with `pi` installed.
- **Acceptance:** no real provider credentials needed.

### CI-03. Add artifact hygiene job

- **Dependencies:** ART-01.
- **Action:** run guard after tests.
- **Validation:** CI fails if generated paths are added.
- **Acceptance:** generated `.pi/**` outputs cannot silently enter commits.

### CI-04. Add optional Pilotty job

- **Dependencies:** PIL-02/PIL-03 and `pilotty` install path.
- **Action:** run deterministic Pilotty smoke on schedule/manual or optional required job if stable.
- **Validation:** script artifacts uploaded.
- **Acceptance:** failures include screenshots/logs.

### CI-05. Add manual real canary workflow

- **Dependencies:** PIL-04/PIL-05; secrets available.
- **Action:** workflow_dispatch only, optional schedule if desired.
- **Validation:** dry run skips without secrets or reports clear missing config.
- **Acceptance:** no default CI dependency on real LLMs.

## Phase 9 — Coverage reporting

### COV-01. Add package-local coverage scripts

- **Dependencies:** root green preferred.
- **File:** `package.json`.
- **Action:** add `coverage:<pkg>` scripts using package-local `bun test --coverage test`; avoid a root monolithic run initially.
- **Validation:** run on at least `shared`, `dummy-model`, and `hunkdiff` first.
- **Acceptance:** coverage output is useful and ignored.

### COV-02. Add coverage CI artifacts

- **Dependencies:** COV-01.
- **Action:** upload package coverage outputs as artifacts.
- **Validation:** CI artifact appears.
- **Acceptance:** no hard thresholds yet.

### COV-03. Establish baselines and gap report

- **Dependencies:** COV-01/COV-02 and green root.
- **Action:** record per-package coverage summary in docs or CI summary.
- **Acceptance:** package-level gaps become measurable.

### COV-04. Add thresholds selectively

- **Dependencies:** stable coverage data over multiple runs.
- **Action:** begin with packages where coverage is deterministic and meaningful.
- **Acceptance:** thresholds protect important logic without blocking integration-heavy package evolution.

## Final acceptance checklist

- [ ] `bun run typecheck` passes.
- [ ] `bun run test` passes.
- [ ] `bun run test:dummy-model:cli` passes where `pi` is available.
- [ ] `bun run test:pi-rpc` passes where `pi` is available.
- [ ] PAM failing tests are fixed/classified according to quarantine policy.
- [ ] Dummy-model remains explicit-load only and absent from root `pi.extensions`.
- [ ] At least one Hunkdiff model/tool loop is covered by dummy-model in SDK and JSON/RPC layers.
- [ ] Pilotty default smokes are deterministic and real canaries are opt-in.
- [ ] Generated artifact guard detects tracked and untracked generated files.
- [ ] CI default gate uses no real model credentials.
- [ ] Coverage reporting exists before thresholds are enforced.
