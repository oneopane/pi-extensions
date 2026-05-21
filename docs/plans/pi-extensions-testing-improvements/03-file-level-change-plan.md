# 03 — File-Level Change Plan

This file describes future implementation changes. This RFC session intentionally changed only documentation under `docs/plans/pi-extensions-testing-improvements/`.

## Root files

| Path | Current evidence | Future change | Dependency |
| --- | --- | --- | --- |
| `package.json` | Has root test/typecheck scripts and root `pi.extensions`; no coverage scripts; no `typecheck:test:dummy-model`. | Add scripts only after helper/test work lands: deterministic extension E2E, coverage reporting, optional canaries, maybe `typecheck:test:dummy-model`. Keep root `pi.extensions` unchanged. | PAM baseline for required gates; dummy-model test tsconfig if adding test typecheck. |
| `README.md` | Testing docs omit Hunkdiff/dummy-model scripts and root extension list omits Hunkdiff. | Update testing docs, default/canary policy, dummy-model explicit-load examples, generated artifact warning, CI commands. | Can be independent docs-only; should align with landed scripts. |
| `.gitignore` | Contains generated `.pi/...` patterns, but generated files are already added in VCS status. | Do not blindly ignore all `.pi/**`; optionally add any missing generated paths discovered by scripts. Pair with status guard because ignore cannot protect already-added files. | Artifact hygiene task. |
| `bunfig.toml` | Absent. | Optional only if Bun coverage/test config needs centralization. Do not add unless required. | Coverage reporting decision. |
| `.github/workflows/*.yml` | `.github/` absent. | Add deterministic CI workflow after PAM baseline or as non-blocking stabilization workflow. | CI provider confirmation; PAM baseline for required job. |
| `test/helpers.ts` | Contains `withEnv` and `fakePi`. | Keep existing helpers; optionally re-export/import new test-only helper modules. | Shared helper phase. |
| `test/pi-isolation.ts` | Missing. | Add isolated env/temp-dir helper for Pi, extension stores, logs, cleanup, `NO_COLOR=1`. | Shared helper phase. |
| `test/pi-jsonl.ts` | Missing. | Add JSONL parser, event normalizer, semantic subsequence assertions. | Shared helper phase. |
| `test/pi-rpc-process.ts` | Missing. | Add RPC child-process helper with send/wait/timeout/cleanup. | Shared helper phase. |
| `test/dummy-pi.ts` | Missing. | Add dummy-model explicit CLI args/env builder. | Shared helper phase. |
| `test/pi-sdk-session.ts` | Missing. | Add `DefaultResourceLoader`/`createAgentSession` helper for SDK integration tests. | Shared helper phase. |
| `scripts/check-generated-hygiene.sh` or equivalent | Missing. | Add full-status generated artifact guard. | Artifact hygiene phase. |

## Existing scripts

| Path | Current evidence | Future change | Test/acceptance |
| --- | --- | --- | --- |
| `scripts/dummy-model-pilotty-smoke.sh` | Deterministic Pilotty smoke with dummy-model; logs under `.pi/dummy-model/pilotty-logs`. | Keep small. Optionally support CI temp `LOG_DIR` default and common status guard. | `bash scripts/dummy-model-pilotty-smoke.sh` where `pilotty` exists. |
| `scripts/pi-extensions-pilotty-e2e.sh` | Broad Pilotty suite; optional real-model Hunkdiff checks behind `RUN_MODEL_TESTS=1`; tracked-only mutation check. | Add deterministic dummy-model model/tool/interrupt sessions; rename/supplement real gate; replace `git diff --name-only` guard with full status/untracked/generated guard. | Script passes with no real model; generated artifacts not added. |
| `scripts/prompt-workbench-pilotty-e2e.sh` | Real Codex canary; validates debug JSONL and export artifact. | Keep opt-in/manual. Add clearer canary naming/docs and temp log guidance; do not move to default CI. | Manual/canary run only with credentials. |
| `scripts/pi-extensions-real-canaries.sh` | Missing. | Optional wrapper for real-model canaries if multiple canaries remain. | Skips by default without env gates. |

## Documentation files

| Path | Future change |
| --- | --- |
| `docs/plans/dummy-model-extension-e2e-harness/*` | Reference as narrower deterministic E2E plan; do not overwrite. |
| `packages/dummy-model/README.md` | Add harness helper links and fixture conventions after helpers land. |
| `packages/hunkdiff/pi-extension/README.md` | Document deterministic dummy-model test path vs live Hunk daemon/manual validation. |
| `packages/prompt-workbench/docs/manual-validation.md` | Mark items automated by unit/JSON/RPC/Pilotty after implementation; preserve manual canary items. |
| `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` | Update only if tests are actually classified/quarantined; do not pre-fill from this RFC. |
| Root `README.md` | Bring testing/canary/CI docs up to date. |

## Package-specific file opportunities

### `packages/dummy-model`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/dummy-model/tsconfig.test.json` | Add test typecheck config if root adds `typecheck:test:dummy-model`. | `tsc -p packages/dummy-model/tsconfig.test.json` passes. |
| `packages/dummy-model/test/cli-smoke.test.ts` | Replace local JSONL/RPC helpers with shared helpers once available. Add abort RPC test if protocol support is stable. | `bun run test:dummy-model:cli` passes. |
| `packages/dummy-model/test/sdk-integration.test.ts` | Extract create-session pattern or use shared `pi-sdk-session` helper. | Existing SDK tests pass unchanged semantically. |
| `packages/dummy-model/test/config.test.ts` | Add if testing default `.pi/dummy-model/rules.json` discovery. | Deterministic temp CWD test proves fallback discovery. |
| `packages/dummy-model/src/schema.ts` | Optional regex prevalidation hardening. | Invalid regex reports rule id/path at parse time. |
| `packages/dummy-model/src/provider.ts` | Optional stable timestamp/usage/default-id hardening only if tests need it. | Unit tests cover behavior; existing fixtures remain compatible. |

### `packages/hunkdiff`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/hunkdiff/tsconfig.test.json` | Include root test helpers if Hunkdiff tests import them. | `bun run typecheck:test:hunkdiff` passes. |
| `packages/hunkdiff/test/e2e-rules/hunk-session-list.rules.json` | New deterministic dummy-model rule fixture. | Fixture parses and drives exactly one tool call. |
| `packages/hunkdiff/test/sdk-dummy-e2e.test.ts` | New SDK integration test loading dummy-model + Hunkdiff extension. | Asserts `tool_execution_start/end:hunk_session_list` and final deterministic text. |
| `packages/hunkdiff/test/json-rpc-dummy-e2e.test.ts` | New CLI/RPC test using real `pi` process and same fixture. | Gated on `pi` availability or root script; JSONL events match stable subsequence. |
| `packages/hunkdiff/pi-extension/index.ts` | No functional change expected; tests should exercise registered tool names. | Tool names remain stable. |
| `packages/hunkdiff/pi-extension/schemas.ts` | No immediate change; current tests already cover builders/validation. | Existing schema tests stay green. |

### `packages/improvement-kit`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/improvement-kit/test/rpc-commands.test.ts` | Add JSON/RPC process tests for `/fb` and `/form` command surfaces with isolated store. | Passes with no TUI and no model. |
| `packages/improvement-kit/test/extension-load.test.ts` | Optional SDK load/command registration smoke if shared package-load is too coarse. | `DefaultResourceLoader` sees commands/tools without duplicate surfaces. |
| `packages/improvement-kit/test/form-commands.test.ts` | Keep semantic form validation here; avoid moving to Pilotty. | Existing package tests stay green. |
| `packages/improvement-kit/test/proposal-commands.test.ts` | Optional process-level command smoke for proposal flows if public command behavior is critical. | Isolated store persists expected proposal state. |

### `packages/pam`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/pam/tsconfig.test.json` | Current relaxed settings still surface stale test type drift. No strictness change until green. | `bun run typecheck:test:pam` passes. |
| `packages/pam/test/store.test.ts` | Fix stale private/backend/type/status shapes or split obsolete tests after classification. | Typecheck passes; targeted `bun test test/store.test.ts` passes. |
| `packages/pam/test/fixtures/*.ts` or `packages/pam/test/helpers/*.ts` | Add typed agent/durable event/attention fixture builders. | Failing clusters can seed current valid objects. |
| `packages/pam/test/invocation-runner.test.ts` | Update tests to register typed agent definitions before manifest creation. | Invocation-runner cluster passes. |
| `packages/pam/test/sdk-session-worker-backend.test.ts` | Same typed definition fixture as invocation runner. | Worker backend test passes. |
| `packages/pam/test/durable-topology-timeline.test.ts` | Use durable event/projector fixture builder that populates `ProgramRun`/`NodeRun` indexes. | Unknown ProgramRun failures resolved. |
| `packages/pam/test/loop-rlm-projections.test.ts` | Same durable fixture builder for specialized projections. | Projection tests find seeded objects. |
| `packages/pam/test/attention.test.ts` | Align expectations to current attention derivation or classify legacy expectations. | Attention tests pass or documented replacement exists. |
| `packages/pam/test/projections.test.ts` | Align relation/search event fixture expectations to current projector semantics. | Projection/search cluster passes. |
| `packages/pam/test/completions.test.ts` | Update completion cache seed or expected refs. | Completion test passes. |
| `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` | Record any intentional quarantine/delete with replacement coverage. | No unexplained skips. |

### `packages/prompt-workbench`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/prompt-workbench/test/rpc-commands.test.ts` | Add process-level command discovery/recipe doctor/export preflight tests if feasible without TUI. | No real model needed. |
| `packages/prompt-workbench/test/model-generation.test.ts` | Keep Codex payload hook unit tests around adapter behavior. | Existing structured-output assertions stay green. |
| `packages/prompt-workbench/test/model-structured-output.test.ts` | Keep fixture tests for structured output extraction/sanitization. | Real Codex canary remains the provider integration proof. |
| `packages/prompt-workbench/docs/manual-validation.md` | Mark which checklist items are automated after tests land. | Manual list shrinks to true TUI/canary behaviors. |
| `scripts/prompt-workbench-pilotty-e2e.sh` | Preserve as opt-in Codex canary. | Not run by default CI. |

### `packages/shared`

| Path | Future change | Acceptance |
| --- | --- | --- |
| `packages/shared/test/pi-rpc-smoke.test.ts` | Refactor to shared RPC helper; possibly expand command assertions to include Hunkdiff root load. | `bun run test:pi-rpc` passes. |
| `packages/shared/test/pi-package-load.test.ts` | Keep exact root extension load contract. | Fails if root manifest changes unintentionally. |
| `packages/shared/test/pi-session-index.test.ts` | Use as model for helper isolation and session indexing tests. | Existing tests stay green. |
| `packages/shared/test/structured-output.test.ts` | Keep provider adapter unit boundary for Prompt Workbench canary. | Unit tests cover non-real-provider behavior. |

## CI files

If GitHub Actions is selected, propose these workflow jobs:

| File/job | Purpose | Required after PAM green? |
| --- | --- | --- |
| `.github/workflows/test.yml` / `typecheck` | `bun install --frozen-lockfile`, `bun run typecheck`. | Yes |
| `.github/workflows/test.yml` / `unit-matrix` | Run package tests, possibly matrixed by package. | Yes |
| `.github/workflows/test.yml` / `cli-rpc` | Install/verify `pi`, run `test:dummy-model:cli` and `test:pi-rpc`. | Yes if `pi` install is reliable; otherwise optional until codified. |
| `.github/workflows/test.yml` / `artifact-hygiene` | Run generated artifact guard after tests. | Yes |
| `.github/workflows/pilotty-smoke.yml` | Deterministic Pilotty smoke where `pilotty` is available. | Optional/nightly initially. |
| `.github/workflows/real-canaries.yml` | Manual/scheduled real-provider canaries with secrets. | No default requirement. |

## Coverage files

| Path | Future change | Acceptance |
| --- | --- | --- |
| `package.json` | Add `coverage:*` scripts after green, likely package-local. | Reports generated without failing thresholds initially. |
| `coverage/` | Already ignored. | Coverage output not committed. |
| CI artifact config | Upload per-package coverage output. | Developers can inspect gap trends. |
