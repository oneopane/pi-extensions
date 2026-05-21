# 05 — Testing, Rollout, and Risks

## Testing strategy

### Default deterministic test matrix

| Layer | Default after PAM green? | Model | Primary assertions | Command examples |
| --- | --- | --- | --- | --- |
| Source typecheck | Yes | none | package source types | `bun run typecheck:src` |
| Test typecheck | Yes | none | test fixtures match current contracts | `bun run typecheck:test` |
| Package tests | Yes | none or dummy where package-local | pure logic and package integration | `bun run test:<pkg>` |
| SDK integration | Yes where meaningful | `dummy/rulebot` | provider/session/tool loop without CLI | package-specific Bun tests |
| JSON/RPC CLI | Yes when `pi` install is reliable | `dummy/rulebot` or no model | real Pi process protocol/event streams | `bun run test:dummy-model:cli`, `bun run test:pi-rpc` |
| Pilotty TUI smoke | Optional/manual/nightly initially | dummy by default | terminal startup, command UI, cancel, interrupt | `bash scripts/dummy-model-pilotty-smoke.sh` |
| Real-model canary | No | real provider | provider-specific payload/auth/network/tool-choice behavior | `bash scripts/prompt-workbench-pilotty-e2e.sh` |

### Current recommended local validation order

Until PAM is green:

```bash
bun run typecheck:src
bun run typecheck:test:pam
bun run test:pam
```

For non-PAM changes:

```bash
bun run typecheck:test:<pkg>
bun run test:<pkg>
```

For deterministic CLI/RPC changes:

```bash
bun run test:dummy-model:cli
bun run test:pi-rpc
```

For broad final validation after PAM is fixed:

```bash
bun run typecheck
bun run test
bun run test:dummy-model:cli
bun run test:pi-rpc
```

Do not run real-model canaries unless the task explicitly requires provider-specific evidence.

## Rollout plan

### Stage 1 — Baseline restoration

- Fix PAM test typecheck.
- Classify PAM failures.
- Rewrite/update PAM fixtures to current typed/durable contracts.
- Restore `bun run typecheck` and `bun run test`.

**Exit criteria:** root typecheck and root test are green.

### Stage 2 — Shared helper extraction

- Add root test-only helpers for isolation, JSONL parsing, RPC child processes, dummy Pi args, and SDK sessions.
- Refactor existing dummy-model/shared smokes to prove helpers.

**Exit criteria:** existing opt-in CLI/RPC smokes still pass and helper consumers typecheck.

### Stage 3 — Deterministic E2E vertical slice

- Add Hunkdiff dummy-model fixture.
- Add Hunkdiff SDK and JSON/RPC tests for a tool-call loop.
- Add deterministic abort coverage using dummy delay.

**Exit criteria:** at least one extension has model/tool E2E without a real model.

### Stage 4 — Pilotty boundary cleanup

- Keep command/no-model smokes.
- Add dummy-model model/tool/interrupt sessions to the broad Pilotty script.
- Rename/split real-model gates.
- Strengthen generated artifact status checks.

**Exit criteria:** default Pilotty suite can run without real model credentials and does not add generated artifacts.

### Stage 5 — CI default gate

- Add deterministic CI workflow.
- Install/verify `bun` and `pi`.
- Run typecheck, package tests, CLI/RPC smokes, and artifact hygiene.
- Keep Pilotty optional until stable in CI.

**Exit criteria:** default CI uses no real provider credentials and protects root gates.

### Stage 6 — Coverage reporting

- Add package-local coverage scripts.
- Upload reports in CI.
- Record baselines and package-specific gaps.
- Add thresholds only after stable green runs.

**Exit criteria:** package-level coverage trends are visible without creating premature failures.

### Stage 7 — Real canary workflow

- Preserve Prompt Workbench Codex canary.
- Optionally add Hunkdiff real model tool-choice canary.
- Run manually or on a separate schedule with secrets.

**Exit criteria:** canaries are clearly separate from default tests.

## Migration plan

### From red PAM baseline to green

1. Fix typecheck failures in `packages/pam/test/store.test.ts`.
2. Run `bun run typecheck:test:pam` after each narrow change.
3. Classify runtime test failures by cluster.
4. Add typed/durable fixture helpers before editing many tests.
5. Run targeted files for each cluster.
6. Run `bun run test:pam`.
7. Run root gates.

### From broad Pilotty assertions to layered assertions

1. Move command discovery/command execution semantics into SDK or JSON/RPC tests.
2. Keep Pilotty checks for visible terminal behavior.
3. Use stable string assertions, not golden screens.
4. Preserve full snapshots as failure artifacts only.

### From real-model default checks to deterministic dummy checks

1. Identify checks that prove Pi agent/tool/session mechanics.
2. Replace with dummy-model fixtures.
3. Keep original real-model checks only if they prove provider behavior.
4. Rename canary gates and script comments accordingly.

### From ad-hoc generated logs to controlled artifacts

1. Keep script `LOG_DIR` overridable.
2. Use temp dirs outside the repo in CI when possible.
3. Compare full status before/after.
4. Fail if generated paths are added/tracked.
5. Document cleanup steps.

## Observability and diagnostics

### Test output

All process/Pilotty scripts should log:

- repository root,
- selected extension paths,
- provider/model,
- `PI_DUMMY_RULES` fixture path,
- `LOG_DIR`,
- status/canary gates,
- command being run,
- machine-readable result JSONL where useful.

### Failure artifacts

Default deterministic E2E should save:

- stdout/stderr logs,
- parsed JSONL event summaries,
- normalized event snapshots,
- Pilotty text snapshots,
- Pilotty full JSON snapshots only for debugging.

### Debug flags

- `PI_DUMMY_TRACE=1` can help debug dummy fixture matching but should not be enabled in stable snapshot assertions unless normalized.
- `PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1` belongs to the Prompt Workbench real canary and targeted structured-output debugging.

## Rollback plan

Most changes are test/docs/script-only and can be rolled back independently:

| Change area | Rollback |
| --- | --- |
| PAM test fixture changes | Revert test/helper edits; restore previous expectations only if current contracts are intentionally changed. |
| Shared helpers | Remove helper imports and delete helper files; keep package tests local. |
| Dummy-model fixtures | Delete package-local fixture and consumer tests. |
| Pilotty script changes | Revert script sections; keep canary gate names documented if already adopted. |
| CI workflow | Disable workflow or mark jobs non-required while preserving local scripts. |
| Coverage scripts | Remove scripts/artifact upload; no production effect. |

Root `pi.extensions` should not change, so no provider deregistration rollback is needed.

## Risks and mitigations

### Risk: PAM tests are hiding real public contract regressions

- **Mitigation:** classify failures before quarantine; preserve public contract tests; add replacement coverage for any deleted legacy test.
- **Owner:** PAM baseline implementation agents.

### Risk: fixture builders encode implementation details too deeply

- **Mitigation:** provide builders at durable/public contract boundaries; keep names tied to domain concepts (`typedAgent`, `programRun`, `attentionItem`) rather than storage internals where possible.

### Risk: dummy-model diverges from real provider behavior

- **Mitigation:** use dummy-model only for Pi extension/agent/tool/session mechanics. Keep real canaries for provider-specific payload/auth/network/tool-choice behavior.

### Risk: tests overfit to dummy-model internals

- **Mitigation:** extension tests should assert Pi-visible events and final extension behavior, not private dummy matcher/provider internals.

### Risk: Pilotty remains flaky

- **Mitigation:** keep Pilotty tests small, use generous waits, assert stable text only, move details to SDK/JSON/RPC, save artifacts for diagnosis.

### Risk: generated artifacts keep entering VCS

- **Mitigation:** full-status guard, CI artifact hygiene job, default CI logs outside repo, and explicit cleanup docs.

### Risk: CI cannot install `pi` or `pilotty` reliably

- **Mitigation:** make unit/typecheck jobs required first; add CLI/RPC job once install is codified; keep Pilotty optional until stable.

### Risk: coverage thresholds block stabilization

- **Mitigation:** reporting first, thresholds later and package-specific.

### Risk: root README/docs drift again

- **Mitigation:** keep `packages/shared/test/pi-package-load.test.ts` as executable root manifest contract and update README in the same PR as script/manifest changes.

## Acceptance criteria

### Baseline acceptance

- `bun run typecheck:src` passes.
- `bun run typecheck:test` passes.
- `bun run typecheck` passes.
- `bun run test` passes.
- No PAM skip/quarantine lacks an entry in `packages/pam/docs/pam_rlm_ralph_test_quarantine.md`.

### Deterministic E2E acceptance

- Dummy-model remains absent from root `pi.extensions`.
- SDK tests can load dummy-model explicitly and select `dummy/rulebot`.
- JSON/RPC tests can run a dummy-model prompt through real `pi`.
- Hunkdiff has a dummy-model tool-call loop test.
- At least one abort/cancellation path uses dummy-model delay rather than a real model.

### Pilotty/canary acceptance

- Default Pilotty smoke does not require real provider credentials.
- Real-model canaries are named/gated as canaries and skipped by default.
- Prompt Workbench Codex canary remains available for provider-specific structured-output behavior.

### Artifact hygiene acceptance

- Generated path guard detects added/tracked generated files.
- Scripts compare full status, not only `git diff --name-only`.
- CI fails if generated artifacts are introduced.

### CI/coverage acceptance

- Deterministic CI gate exists and requires no real model.
- CLI/RPC job runs when `pi` installation is codified.
- Coverage reports are generated per package and uploaded or summarized.
- Coverage thresholds, if any, are package-specific and introduced after baseline stability.

## Implementation agent checklist

- [ ] Read this RFC and evidence before editing.
- [ ] Use the narrowest validation command for your task.
- [ ] Do not add dummy-model to root `pi.extensions`.
- [ ] Do not use a real model unless implementing a canary task.
- [ ] Keep generated `.pi/**` artifacts out of commits.
- [ ] For PAM, classify failures before quarantine/delete decisions.
- [ ] Prefer SDK/JSON/RPC for semantic assertions.
- [ ] Keep Pilotty assertions coarse and visible-string based.
- [ ] Record exact commands and results in PR notes.
