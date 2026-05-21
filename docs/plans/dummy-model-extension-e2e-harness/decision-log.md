# Decision Log

## Accepted decisions

### D1 — Create a follow-on RFC directory

Decision: create `docs/plans/dummy-model-extension-e2e-harness/`.

Rationale: `docs/plans/deterministic-dummy-model/` is the canonical design/history for implementing the dummy provider itself. This RFC is about applying the existing provider as an extension E2E harness.

### D2 — Use dummy-model as the default model path for extension E2E

Decision: default model-dependent extension E2E tests should use `dummy/rulebot` loaded from `packages/dummy-model/index.ts`.

Rationale: the package is a real Pi provider extension, deterministic, cheap, and already verified through unit, SDK, JSON/RPC, and Pilotty smoke paths.

### D3 — Keep dummy-model explicit-load only

Decision: do not add dummy-model to root `pi.extensions` by default.

Rationale: current README explicitly says it is not auto-loaded. Explicit loading prevents test-only provider registration from affecting normal Pi extension usage.

### D4 — Prefer SDK/JSON/RPC for detailed assertions

Decision: use SDK and JSON/RPC tests for exact semantic assertions; use Pilotty for small terminal/UI smokes.

Rationale: Pilotty provides valuable real TUI coverage but is slower and more timing-sensitive. JSON/RPC event streams and SDK subscriptions are better for deterministic detail.

### D5 — Use per-extension rule fixtures

Decision: put extension-specific dummy rules under `packages/<extension>/test/e2e-rules/*.rules.json` when fixtures are needed.

Rationale: fixtures should live near the tests and extension behavior they protect. Shared examples remain under `packages/dummy-model/test/fixtures/`.

### D6 — Migrate generic tool-call and interrupt checks to dummy by default

Decision: replace most default real-model Hunkdiff tool-call and interrupt coverage in generalized E2E with dummy fixtures.

Rationale: dummy-model can deterministically emit a tool call and delayed response, proving Pi/extension tool execution and UI cancellation mechanics without external model flake.

### D7 — Preserve real-model canaries for provider-specific behavior

Decision: keep real model checks, but make them opt-in and scoped.

Rationale: dummy-model cannot prove provider payload mutation, actual API/tool-choice behavior, auth, network streaming, or real provider abort semantics.

## Rejected alternatives

### R1 — Real models for all E2E tests

Rejected because real models are nondeterministic, slower, cost money, require credentials, and make CI flaky. They remain useful only as canaries.

### R2 — Broad Pilotty-only testing

Rejected as the only strategy because terminal automation is slower and more fragile. Pilotty should verify real TUI smoke paths after SDK/JSON/RPC cover detailed semantics.

### R3 — Fake HTTP servers or shallow provider mocks

Deprioritized because fake servers require protocol emulation and shallow mocks can bypass Pi's real provider/agent/tool/session loop. Dummy-model exercises the right provider seam in-process.

### R4 — Auto-loading dummy-model globally

Rejected for now. It contradicts current package documentation and could pollute normal extension usage with test-only provider/model registration.

### R5 — Replacing all real-provider checks with dummy-model

Rejected. Provider-specific behaviors must remain real canaries or provider-specific fake/server tests.

## Follow-up decisions for implementation PRs

### F1 — Script naming

Choose between split scripts (`pi-extensions-dummy-cli-e2e.sh`, `pi-extensions-real-canaries.sh`) and a single script with clearer flags (`RUN_DUMMY_MODEL_TESTS`, `RUN_REAL_MODEL_CANARIES`). Recommendation: split deterministic and real canary entry points for CI clarity.

### F2 — Shared helper location

Choose helper location based on reuse. Recommendation: if multiple packages import the helper, use `packages/shared/test/dummy-model-harness.ts`; otherwise keep it in `packages/dummy-model/test/harness/`.

### F3 — Dummy-model hardening scope

Decide whether to implement usage defaults, stable clock, regex prevalidation, and broader tool-call ids before or after harness migration. Recommendation: migrate harness first; harden only if tests require it.

### F4 — CI policy

Decide whether Pilotty runs in default CI, nightly, or manual. Recommendation: default SDK/JSON/RPC first; Pilotty opt-in until stable in CI.

### F5 — Prompt Workbench dummy seam

Decide whether to add a dummy-compatible Prompt Workbench seam/test for non-Codex behavior. Recommendation: only if it does not weaken the real Codex canary or claim provider-specific coverage.
