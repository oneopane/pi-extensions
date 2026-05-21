# 01 — Context and Existing System

## Scope

This is a repository-wide testing improvement plan for `/Users/oneopane/Documents/code/pi-extensions`. It covers root gates, package-level tests, deterministic model-dependent E2E, Pilotty smokes, real-model canaries, artifact hygiene, CI readiness, coverage, and package-specific gaps.

This document records current facts verified against the codebase on 2026-05-20. It does not implement code.

## Repository shape

Confirmed workspace packages:

| Package | Role | Current test files | Non-test TS files |
| --- | --- | ---: | ---: |
| `packages/dummy-model` | Deterministic Pi provider/model for tests | 5 | 7 |
| `packages/hunkdiff` | Hunk CLI/Pi extension tools | 4 | 4 |
| `packages/improvement-kit` | Feedback/forms/proposal extension and SDK | 26 | 13 |
| `packages/pam` | Persistent Agent Mesh extension/runtime | 79 | 190 |
| `packages/prompt-workbench` | Prompt preparation/workbench extension | 17 | 36 |
| `packages/shared` | Headless shared utilities | 16 | 84 |

Root `package.json` is a Bun/TypeScript workspace and a Pi package manifest. It currently loads these user-facing extensions:

```text
./packages/improvement-kit/index.ts
./packages/pam/index.ts
./packages/prompt-workbench/index.ts
./packages/hunkdiff/pi-extension/index.ts
```

`packages/dummy-model` is intentionally not auto-loaded from root. It is explicit-load only.

## Root scripts

Verified root scripts include:

```text
bun run typecheck
bun run typecheck:src
bun run typecheck:test
bun run typecheck:test:{shared,prompt-workbench,improvement-kit,pam,hunkdiff}
bun run test
bun run test:{shared,prompt-workbench,improvement-kit,pam,hunkdiff,dummy-model}
bun run test:dummy-model:cli
bun run test:pi-rpc
```

Notable gap: there is `typecheck:dummy-model` for source, but no root `typecheck:test:dummy-model` and no `packages/dummy-model/tsconfig.test.json` was observed in required reads. Dummy-model tests compile through Bun but are not included in root test typechecking.

## Current testing policy

The repository-specific skill `.pi/skills/pi-extensions-testing/SKILL.md` defines the canonical test selection policy:

1. Unit/package tests for pure logic.
2. SDK integration tests for Pi agent/tool/session behavior.
3. JSON/RPC CLI tests for real `pi` process event streams.
4. Pilotty TUI smokes for terminal/UI behavior only.
5. Real-model canaries only for provider-specific behavior.

It explicitly says not to use real LLMs as the default E2E path and to use `packages/dummy-model` unless the test proves real provider behavior.

## Existing deterministic model harness

`packages/dummy-model/README.md` documents a real Pi provider/model pair:

- provider: `dummy`
- model: `rulebot`
- API id: `dummy-rule-stream`

It registers through Pi's normal provider path (`pi.registerProvider(..., { streamSimple })`) and supports deterministic text, thinking, tool calls, provider errors, and delay actions. Rule fixtures are selected with `PI_DUMMY_RULES` or default to `.pi/dummy-model/rules.json` in the current working directory.

Existing tests already prove important harness properties:

- `packages/dummy-model/test/sdk-integration.test.ts` creates a session through `DefaultResourceLoader`, selects `modelRegistry.find("dummy", "rulebot")`, and asserts deterministic text and a `read` tool-call loop.
- `packages/dummy-model/test/cli-smoke.test.ts` gates real `pi` JSON/RPC process tests behind `PI_DUMMY_MODEL_CLI_SMOKE=1` and asserts JSONL events.
- `scripts/dummy-model-pilotty-smoke.sh` drives a real Pi TUI with Pilotty and asserts the deterministic response `Hello from the deterministic dummy model.`

The existing RFC at `docs/plans/dummy-model-extension-e2e-harness/` recommends using dummy-model for SDK integration, JSON/RPC CLI, tool-call loops, cancellation/abort, command tests, and small Pilotty smokes. This broader RFC adopts that recommendation without overwriting that plan.

## Existing JSON/RPC and package-load smokes

`packages/shared/test/pi-rpc-smoke.test.ts` starts `pi --mode rpc --no-session --no-extensions -e <repoRoot>` and sends `get_commands`, gated by `PI_RPC_EXTENSION_SMOKE=1`. It currently asserts command discovery for Prompt Workbench and absence of old `clarify:*` commands.

`packages/shared/test/pi-package-load.test.ts` uses `DefaultResourceLoader` with `additionalExtensionPaths: [repoRoot]` and verifies root package extension entrypoints load exactly:

```text
packages/hunkdiff/pi-extension/index.ts
packages/improvement-kit/index.ts
packages/pam/index.ts
packages/prompt-workbench/index.ts
```

This is the strongest current guard that root `pi.extensions` matches package load behavior.

## Existing Pilotty scripts

### `scripts/dummy-model-pilotty-smoke.sh`

A small deterministic TUI smoke. It:

- requires `pilotty` and `pi`,
- writes logs under `.pi/dummy-model/pilotty-logs/<timestamp>` by default,
- runs Pi with `--no-extensions -e ./packages/dummy-model/index.ts --provider dummy --model rulebot`,
- points `PI_DUMMY_RULES` at `packages/dummy-model/test/fixtures/basic-text.rules.json`,
- asserts a stable visible response string.

### `scripts/pi-extensions-pilotty-e2e.sh`

A broad non-Prompt-Workbench extension TUI suite. It covers:

- Improvement Kit `/fb` and `/form` command discovery and workflows,
- PAM `/pam:*` help/doctor/audit surfaces,
- Hunkdiff extension/tool registration,
- reload resilience,
- restricted tool allowlist behavior,
- cross-session feedback persistence,
- no-model behavior,
- optional real-model Hunkdiff tool-call and interrupt checks behind `RUN_MODEL_TESTS=1`.

It writes logs under `.pi/pi-extensions-e2e-logs/<timestamp>` by default and currently checks only `git diff --name-only` before/after. That misses untracked files and does not explicitly catch generated files that have already been added to VCS.

### `scripts/prompt-workbench-pilotty-e2e.sh`

A real-model Prompt Workbench Codex canary. It:

- drives real Pi TUI sessions through Pilotty,
- uses `CODEX_MODEL` defaulting to `openai-codex/gpt-5.5`,
- enables `PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1`,
- asserts Codex adapter evidence in `.pi/prompt-workbench/debug/structured-output-*.jsonl`,
- exports and validates a prompt artifact,
- checks recipe doctor output,
- asserts unsupported model failure.

This script should remain opt-in because it proves provider-specific structured-output behavior and depends on real auth/network/model behavior.

## Current baseline status

### Green parts

Verified in this session:

- `bun run typecheck:src` passed.
- `bun run typecheck:test:shared` passed.
- `bun run typecheck:test:prompt-workbench` passed.
- `bun run typecheck:test:improvement-kit` passed.
- `bun run typecheck:test:hunkdiff` passed.
- `bun run test:shared` passed: 106 pass / 1 skip.
- `bun run test:prompt-workbench` passed: 84 pass.
- `bun run test:improvement-kit` passed: 84 pass.
- `bun run test:hunkdiff` passed: 12 pass.
- `bun run test:dummy-model` passed: 11 pass / 2 skip.
- `bun run test:dummy-model:cli` passed: 2 pass.
- `bun run test:pi-rpc` passed: 1 pass.

### Failing parts

`bun run typecheck:test:pam` failed only in `packages/pam/test/store.test.ts`. Current error clusters:

- private `MeshStore.backend` access,
- stale/incomplete `MeshEvent` literal shape,
- missing `MeshRun` and `MeshEvent` names,
- stale object literals containing `context`, `events`, and `children` fields that no longer exist on current `MeshRun`,
- stale statuses such as `"open"` and `"pending"` where current types expect task/run status unions such as `"running" | "succeeded" | "failed" | "blocked" | "cancelled" | "queued"`.

`bun run test:pam` failed: 251 pass / 80 fail across 79 files. Failure clusters include:

- invocation manifests now requiring typed agent definitions (`createInvocationManifest` / `definitionFor`),
- durable `ProgramRun`/`NodeRun` projection tests unable to find seeded objects,
- attention projection deriving zero items where old tests expected legacy attention,
- projection/search/completion expectation drift,
- public surface expectations no longer matching attention behavior,
- durable budget legacy attention projection drift.

## PAM quarantine policy

`packages/pam/docs/pam_rlm_ralph_test_quarantine.md` allows quarantine only for obsolete private implementation details or transitional assumptions. It explicitly says not to use quarantine to hide public contract regressions or real bugs.

Tests must be classified as:

- `contract`,
- `architecture`,
- `migration`,
- `legacy`.

Any quarantine requires path/name, classification, reason, replacement coverage, restore phase, and status. The log currently has no quarantined or deleted tests.

## Generated artifact hygiene status

`.gitignore` contains generated path patterns:

```text
.pi/dummy-model/pilotty-logs/
.pi/pi-extensions-e2e-logs/
.pi/prompt-workbench/debug/
.pi/prompt-workbench/e2e-logs/
.pi/tmp-fixtures/
```

However, generated files are present in the working copy. Verification found:

- `.pi/pi-extensions-e2e-logs`: 588 files,
- `.pi/dummy-model/pilotty-logs`: 4 files,
- `.pi/prompt-workbench/debug`: 3 files,
- `.pi/tmp-fixtures`: 2 files,
- 574 added generated `.pi/pi-extensions-e2e-logs` / `.pi/tmp-fixtures` entries reported by VCS status.

`git check-ignore --no-index` confirms the patterns would ignore samples, but the files are already added/tracked in the working copy. Future hygiene must detect both untracked generated files and generated files accidentally added to VCS.

## Documentation gaps

Root `README.md` testing docs are stale relative to `package.json`:

- It lists only Improvement Kit, PAM, and Prompt Workbench as root extensions; `package.json` also loads Hunkdiff.
- It describes default tests for shared/prompt-workbench/improvement-kit/PAM, but root scripts now also include Hunkdiff and dummy-model tests.
- It documents `test:pi-rpc` and PAM real SDK smoke but not `test:hunkdiff`, `test:dummy-model`, `test:dummy-model:cli`, or Pilotty/canary boundaries.

## External dependencies and documentation

| Dependency/doc | Current role | Default gate? |
| --- | --- | --- |
| Bun (`/opt/homebrew/bin/bun`) | Package scripts, Bun test runner, TypeScript workspace workflows. | Yes |
| Pi CLI (`/opt/homebrew/bin/pi`) | JSON/RPC CLI smokes and real extension process tests. | Yes once CI install is codified; opt-in locally today for CLI smokes. |
| Pilotty (`/opt/homebrew/bin/pilotty`) | Interactive TUI smokes/canaries. | Optional/manual/nightly until CI stability is proven. |
| `jq` (`/usr/bin/jq`) | Pilotty script result/debug assertions. | Required only for scripts that use it. |
| Hunk local daemon/CLI | Live behavior behind Hunkdiff tools. | No for default tests; use mocked CLI/dummy-model fixtures by default. |
| Real provider credentials/Codex model | Prompt Workbench structured-output provider canary. | No; opt-in canary only. |
| Pi documentation | Consult only when changing Pi SDK/CLI/TUI usage. | Reference, not a test dependency. |

## CI and coverage status

- `.github/` was absent.
- `bunfig.toml` was absent.
- No `coverage` or `test:coverage` scripts were found in root or package `package.json` files.

Coverage should start as reporting, not hard thresholds, until root gates are green and PAM failures are classified.

## Package-level gap analysis

### `packages/dummy-model`

Current coverage: schema, matcher, stream, SDK integration, and opt-in CLI smoke.

Opportunities:

- Extract reusable dummy Pi CLI/session helpers from existing tests.
- Add RPC abort coverage using a delayed response fixture.
- Add tests for default rule-file discovery under `.pi/dummy-model/rules.json`.
- Optionally harden regex prevalidation, stable timestamps, usage defaults, and repeated tool-call IDs if fixtures require it.
- Add test typechecking for dummy-model tests.

### `packages/hunkdiff`

Current coverage: argv schemas/builders, formatters, path normalization, CLI runner including abort.

Opportunities:

- Add a deterministic dummy-model SDK tool-call loop for `hunk_session_list`.
- Add JSON/RPC CLI tests for the same tool-call loop.
- Add extension registration smoke with `DefaultResourceLoader` that does not require a live Hunk daemon.
- Keep live Hunk daemon interaction as optional/manual or mocked process tests, not default E2E.

### `packages/improvement-kit`

Current coverage: storage, feedback/forms commands, proposals, SDK install, domains, session search, tool-box rendering.

Opportunities:

- Add JSON/RPC process command smoke for `/fb` and `/form` using isolated stores.
- Extract shared command-discovery assertions now covered only in broad Pilotty.
- Add artifact hygiene checks around command tests that write store state.
- Keep UI/Pilotty checks small: command completion, form cancel, and persistence across process only.

### `packages/pam`

Current coverage is broad but currently red.

Opportunities after baseline restoration:

- Add typed agent definition fixture builders for invocation/manifest tests.
- Add durable event fixture builders for `ProgramRun`, `NodeRun`, attention, budget, projection, and completion tests.
- Add compact API parity tests around `pam_run`, `pam_jobs`, `pam_flow`, `pam_registry_compact`, `pam_doctor`, and `pam_artifacts` after green.
- Use dummy-model only for model-backed PAM behavior that cannot be proven with pure services.
- Avoid adding new PAM E2E until `typecheck:test:pam` and `test:pam` are green.

### `packages/prompt-workbench`

Current coverage: recipes, artifact flow, structured-output extraction, model-generation unit seams, preview/export/privacy boundaries.

Opportunities:

- Automate more of `packages/prompt-workbench/docs/manual-validation.md` through unit or JSON/RPC command tests where no terminal is required.
- Keep Codex payload/tool-choice assertions in the real-model Pilotty canary.
- Add deterministic no-model/unsupported-model command tests that fail before generation.
- Ensure export/privacy tests cover both artifact JSON and handoff envelope outputs in process-level flows.

### `packages/shared`

Current coverage: forms, prompt primitives/materializer/recipes/artifacts, structured output, Pi package load, Pi session index, RPC smoke.

Opportunities:

- Host reusable test-only helpers for isolated Pi env, JSONL parsing, RPC process management, and dummy-model CLI args.
- Add normalization helpers so package tests do not duplicate volatile field filtering.
- Keep package-load smoke, but keep coverage reporting package-local to avoid root extension load skewing coverage metrics.

## Confirmed facts, inferred conclusions, assumptions

### Confirmed facts

- Root path, package scripts, package counts, test results, and tool availability were verified in this session.
- Dummy-model is not in root `pi.extensions`.
- Source typecheck is green; PAM test typecheck/test are red.
- Generated `.pi/**` artifacts are present as VCS additions despite ignore patterns.

### Inferred conclusions

- PAM failures are mostly fixture/contract drift from durable/typed runtime evolution, not broad source type failures.
- Hunkdiff lacks deterministic model/tool E2E because current tests are unit/process-level around the Hunk CLI adapter.
- Root README is stale relative to current scripts and manifest.

### Assumptions

- GitHub Actions is a plausible CI provider, but the CI design should be portable until the provider is confirmed.
- Existing Bun/Pi/Pilotty tooling should be reused instead of adding a new test framework.
- Real-provider credentials should not be required for default CI.
