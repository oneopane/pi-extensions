# Decision Log

## Confirmed decisions

### D-001 — Use the repository testing skill policy

- **Decision:** Follow `.pi/skills/pi-extensions-testing/SKILL.md`.
- **Rationale:** It is the canonical repo-specific testing workflow and matches current code/scripts.
- **Status:** Confirmed.

### D-002 — Restore PAM green baseline before adding new PAM coverage

- **Decision:** Prioritize `typecheck:test:pam` and `test:pam` remediation before new PAM E2E.
- **Rationale:** Root `typecheck` and root `test` are blocked by PAM. Adding new coverage before stabilizing the baseline would increase noise.
- **Status:** Confirmed.

### D-003 — Use dummy-model for default model-dependent E2E

- **Decision:** Use `packages/dummy-model` (`dummy/rulebot`, API `dummy-rule-stream`) for deterministic model-dependent tests.
- **Rationale:** It exercises Pi's normal provider/agent/tool/session paths without external auth/network/model flakiness.
- **Status:** Confirmed.

### D-004 — Keep dummy-model explicit-load only

- **Decision:** Do not add `packages/dummy-model/index.ts` to root `pi.extensions`.
- **Rationale:** Root manifest should load user-facing extensions only. Explicit loading preserves production isolation.
- **Status:** Confirmed.

### D-005 — Prefer SDK/JSON/RPC before Pilotty

- **Decision:** Use SDK integration and JSON/RPC CLI tests for detailed assertions; keep Pilotty small and terminal-specific.
- **Rationale:** SDK/JSON/RPC are cheaper, more deterministic, and easier to assert semantically.
- **Status:** Confirmed.

### D-006 — Keep real-model canaries opt-in

- **Decision:** Real-model checks, especially Prompt Workbench Codex structured-output behavior, remain opt-in/manual/scheduled canaries.
- **Rationale:** They prove provider-specific behavior and depend on credentials/network/model availability.
- **Status:** Confirmed.

### D-007 — Do not use broad Pilotty golden snapshots

- **Decision:** Use stable visible string assertions and save full snapshots only as artifacts.
- **Rationale:** Golden terminal snapshots are brittle across rendering/timing/environment changes.
- **Status:** Confirmed.

### D-008 — Strengthen generated artifact hygiene beyond `.gitignore`

- **Decision:** Future scripts/CI should detect generated files in full VCS status, including untracked and already-added generated paths.
- **Rationale:** `.gitignore` patterns exist, but generated `.pi/**` files are currently present as added status entries.
- **Status:** Confirmed.

### D-009 — Start coverage with reporting, not thresholds

- **Decision:** Add package-local coverage reporting first and delay thresholds until the suite is green and baselines are stable.
- **Rationale:** PAM is red; hard thresholds now would create noisy failures and obscure stabilization work.
- **Status:** Confirmed.

### D-010 — Create a new broader RFC package

- **Decision:** Write this RFC under `docs/plans/pi-extensions-testing-improvements/`.
- **Rationale:** The existing `dummy-model-extension-e2e-harness` plan is narrower and should not be overwritten.
- **Status:** Confirmed.

## Rejected alternatives

### R-001 — Default real-model E2E

- **Rejected because:** real providers are auth-dependent, expensive, slow/flaky, and unnecessary for extension/agent-loop behavior covered by dummy-model.

### R-002 — Add dummy-model to root manifest

- **Rejected because:** it changes user-facing package load behavior and contradicts explicit-load policy.

### R-003 — Hide PAM failures with blanket quarantine

- **Rejected because:** PAM quarantine policy forbids hiding public contract regressions. Tests require classification and replacement coverage.

### R-004 — Use only `git diff --name-only` for mutation checks

- **Rejected because:** it misses untracked files and does not protect against generated files already added to VCS.

### R-005 — Enforce coverage thresholds immediately

- **Rejected because:** root tests are red and no coverage baseline exists.

### R-006 — Restart broad exploration from scratch

- **Rejected because:** required files and prior handoff were sufficient and consistent after targeted verification.

## Follow-up decisions needed

1. Confirm CI provider and whether GitHub Actions is acceptable.
2. Decide whether helper/hygiene tasks can proceed before PAM baseline or should wait for PAM green.
3. Decide whether CI Pilotty smokes are required, optional, or nightly/manual.
4. Decide first packages to receive coverage thresholds after reporting stabilizes.
5. Decide naming/backward compatibility for `RUN_MODEL_TESTS` vs `RUN_REAL_MODEL_CANARIES`.
