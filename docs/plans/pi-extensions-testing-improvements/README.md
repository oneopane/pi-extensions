# RFC: Repository-Wide Testing Improvements for pi-extensions

Status: Draft RFC / implementation-ready design  
Date: 2026-05-20  
Repository root verified as: `/Users/oneopane/Documents/code/pi-extensions`  
Selected slug: `pi-extensions-testing-improvements`

## Output directory and collision decision

`docs/plans/` exists. `docs/plans/pi-extensions-testing-improvements/` did not exist at preflight time, so this broader testing RFC is written there. The existing narrower RFC at `docs/plans/dummy-model-extension-e2e-harness/` is referenced but not overwritten.

## Navigation

| File | Purpose |
| --- | --- |
| [01-context-and-existing-system.md](01-context-and-existing-system.md) | Current architecture, test flows, constraints, package status, and evidence. |
| [02-proposed-architecture.md](02-proposed-architecture.md) | Proposed layered testing architecture, helper design, CI/coverage shape, and tradeoffs. |
| [03-file-level-change-plan.md](03-file-level-change-plan.md) | Future file inventory and expected changes by package/script/helper. |
| [04-implementation-plan.md](04-implementation-plan.md) | Atomic dependency-aware implementation plan for agents. |
| [05-testing-rollout-and-risks.md](05-testing-rollout-and-risks.md) | Validation, rollout, migration, observability, rollback, risks, and acceptance criteria. |
| [evidence.md](evidence.md) | Commands run, summarized outputs, file/symbol references, and confidence. |
| [open-questions.md](open-questions.md) | Blocking and non-blocking questions. |
| [decision-log.md](decision-log.md) | Confirmed decisions, rejected alternatives, and follow-up decisions. |

## Executive summary

The repository already has a strong package-level test base, but the default root gates are currently not green because PAM test typechecking and PAM unit tests fail. Source typechecking is green, and all non-PAM package tests plus opt-in dummy-model CLI/RPC smokes passed in this verification session.

Recommended strategy:

1. **Restore the green baseline first.** Fix PAM test typecheck drift and classify/rewrite PAM failing tests before layering more PAM coverage.
2. **Keep model-dependent default E2E deterministic.** Use `packages/dummy-model` (`dummy/rulebot`, API `dummy-rule-stream`) as the default model harness and keep it explicit-load only.
3. **Add shared SDK/JSON/RPC helpers before broad E2E growth.** Prefer SDK integration and JSON/RPC process tests for semantic assertions; keep Pilotty for small terminal smokes.
4. **Separate deterministic tests from real-provider canaries.** Prompt Workbench Codex structured-output validation remains opt-in because it proves provider-specific payload/tool-choice behavior.
5. **Strengthen generated artifact hygiene and CI readiness.** Current `.gitignore` has generated-log patterns, but generated `.pi/**` files are already present as added VCS changes; future scripts should compare full status including untracked files and/or default logs outside the repo in CI.
6. **Introduce coverage reporting after green.** Start with per-package reporting and gap analysis; defer hard thresholds until the suite is stable.

## Verified current baseline

- `bun run typecheck:src` passed.
- `bun run typecheck:test:pam` failed in `packages/pam/test/store.test.ts` with private `MeshStore.backend` access, stale `MeshRun`/`MeshEvent` shapes, stale `context` fields, and stale statuses.
- `bun run test:pam` failed: 251 pass / 80 fail across 79 files.
- These passed: `test:shared`, `test:prompt-workbench`, `test:improvement-kit`, `test:hunkdiff`, `test:dummy-model`, `test:dummy-model:cli`, and `test:pi-rpc`.
- `.github/` and `bunfig.toml` were absent.
- Tooling was available locally: `bun`, `pi`, `pilotty`, and `jq`.

See [evidence.md](evidence.md) for details.

## High-level recommendation

Adopt this default test ladder:

```text
unit/package tests
  -> SDK integration tests with DefaultResourceLoader
  -> JSON/RPC CLI process tests
  -> Pilotty TUI smokes
  -> opt-in real-model canaries
```

Do not add `packages/dummy-model` to root `pi.extensions`; load it explicitly in tests using `--no-extensions -e ./packages/dummy-model/index.ts --provider dummy --model rulebot`.

## Acceptance criteria summary

This RFC is complete when future implementation achieves:

- `bun run typecheck` is green.
- `bun run test` is green.
- PAM failures are fixed, rewritten, or explicitly classified according to `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` without hiding public contract regressions.
- Deterministic model-dependent E2E covers at least one SDK path and one JSON/RPC path using dummy-model.
- Hunkdiff has a deterministic dummy-model tool-call loop test that does not require a live Hunk session.
- Pilotty default smokes remain small and deterministic; real-model checks are opt-in canaries.
- Generated artifacts are not committed and scripts detect tracked and untracked repository mutation.
- CI has a default deterministic gate and optional/manual real-provider canary jobs.
- Coverage reporting exists by package before thresholds are enforced.

## Implementation-agent quick start

1. Read `evidence.md`, then `04-implementation-plan.md`.
2. Start with Phase 1 PAM baseline work unless assigned an explicitly independent docs/hygiene/CI task.
3. Run the narrowest command listed on each task.
4. Keep generated `.pi/**` outputs uncommitted.
5. Do not use real LLMs unless implementing an explicitly labeled canary task.
