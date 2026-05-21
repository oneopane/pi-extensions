# 05 — Testing, Rollout, and Risks

## Testing strategy

### Test matrix

| Layer | Default? | Model | Primary assertions | When to run |
| --- | --- | --- | --- | --- |
| Dummy-model unit tests | Yes | Internal dummy stream | schema, matching, stream event order, errors, abort | every local/CI test run |
| SDK integration | Yes | `dummy/rulebot` | agent/tool loop, session messages, tool events | default package tests after helpers exist |
| JSON CLI | Yes/CI | `dummy/rulebot` | JSONL event subsequences and final messages | CI with `pi` available |
| RPC CLI | Yes/CI | `dummy/rulebot` | prompt/response/abort protocol and events | CI with `pi` available |
| Pilotty TUI smoke | Optional default or nightly | `dummy/rulebot` | real terminal startup, command UI, visible model/tool output, cancel | local/manual or CI with `pilotty` |
| Real model canaries | No | real provider | provider payload/tool-choice/auth/network quirks | opt-in/nightly/manual |

### Unit tests

Keep and expand only as dummy-model changes:

- schema validation,
- duplicate ids,
- invalid action shape,
- regex validation if added,
- first-match wins,
- no-match diagnostics,
- text/thinking/tool-call event ordering,
- provider error action,
- delay and abort behavior,
- usage/timestamp/tool-call id hardening if implemented.

Current verified command:

```bash
bun run typecheck:dummy-model
bun run test:dummy-model
```

### SDK integration tests

SDK tests should be the default detailed integration layer for model-dependent extension behavior.

Recommended assertions:

- extension provider/tool/command registration is visible after `DefaultResourceLoader.reload`,
- `modelRegistry.find("dummy", "rulebot")` succeeds,
- `session.prompt` emits expected `message_update` and `tool_execution_*` events,
- final `session.messages` roles and content match expected deterministic sequence,
- abort tests finish under bounded timeout.

Do not use SDK tests as the only coverage for CLI/TUI behavior.

### JSON mode CLI tests

JSON mode should assert stable event streams from a real Pi process.

Recommended event assertions:

- process exits with code 0 for happy paths,
- JSONL parses without stderr-dependent timing,
- event sequence includes `message_update` deltas and `agent_end`,
- tool-call tests include `tool_execution_start` and `tool_execution_end`,
- provider errors are represented deterministically,
- volatile fields are normalized or ignored.

### RPC mode CLI tests

RPC mode should cover process integration and abort/cancel protocol.

Recommended event assertions:

- prompt command receives `{ success: true }` response,
- prompt events continue until `agent_end`,
- abort command reliably stops a delayed dummy response,
- process cleanup kills child on timeout/failure,
- extension UI protocol is tested here only when a command can be driven without a terminal.

### Pilotty TUI tests

Pilotty should verify that real terminal behavior remains sane:

- startup renders extension names or expected no-model state,
- command completion surfaces `/fb`, `/form`, and `/pam:*`,
- form collect cancel leaves session usable,
- dummy model prompt visibly renders deterministic assistant text,
- dummy model tool-call fixture visibly renders tool/final text,
- interrupt gesture clears generating state or returns to prompt,
- logs/screenshots are saved for debugging.

Avoid exact full-screen snapshot comparisons in default tests. Assert stable strings and keep full snapshots as artifacts.

### Real model canaries

Canaries should be few, explicit, and named by the behavior they prove.

Recommended canaries:

1. `prompt-workbench-codex-structured-output`
   - Runs `scripts/prompt-workbench-pilotty-e2e.sh` or equivalent.
   - Requires real Codex model/auth.
   - Asserts adapter selection, payload `tool_choice`, provider tool call, structured extraction metadata, and unsupported-model failure.

2. `hunkdiff-real-model-tool-choice`
   - Uses real model to verify a prompt can induce `hunk_session_list` tool use.
   - Skipped by default because dummy-model already covers deterministic tool execution.

3. `real-provider-interrupt`
   - Uses real provider streaming to verify network/provider abort behavior.
   - Skipped by default because dummy-model already covers Pi UI/agent abort mechanics.

## Rollout plan

### Stage 1 — Document and stabilize contract

- Land this RFC.
- Do not change code yet.
- Confirm default dummy-model typecheck/tests/CLI smoke pass.
- Acceptance: team agrees dummy-model is the default deterministic model for extension E2E.

### Stage 2 — Add shared helpers and one vertical slice

- Add test-only helper for explicit dummy Pi invocation.
- Add Hunkdiff fixture and SDK test.
- Add one JSON/RPC test using the same fixture.
- Acceptance: one extension has deterministic model/tool coverage without real model.

### Stage 3 — Update generalized Pilotty script

- Add dummy model sessions for Hunkdiff tool-call and interrupt coverage.
- Keep existing no-model command coverage.
- Keep real model checks skipped by default.
- Acceptance: `scripts/pi-extensions-pilotty-e2e.sh` exercises model-dependent coverage without `RUN_MODEL_TESTS=1`.

### Stage 4 — Split real canaries

- Rename or split real model checks into `RUN_REAL_MODEL_CANARIES=1` or separate script.
- Keep Prompt Workbench Codex canary opt-in.
- Acceptance: deterministic CI and real canaries are clearly separate.

### Stage 5 — Broaden extension adoption

- Add dummy fixtures/tests only where model/tool behavior is meaningful.
- Prefer no-model command tests for pure command surfaces.
- Acceptance: each extension has an explicit default/canary test policy.

### Stage 6 — Optional dummy-model hardening

- Apply usage defaults, regex prevalidation, stable timestamp option, or broader tool ids only if tests need them.
- Acceptance: enhancements are covered by dummy-model unit tests and do not break existing fixtures.

## Migration plan

### From real-model E2E to deterministic default

1. Identify real-model checks that only prove Pi tool execution or TUI interrupt UI.
2. Replace them with dummy fixtures.
3. Move the original real-model checks behind explicit canary flags if they prove provider behavior.
4. Update script names/help text so users know which tests are cheap/default and which are expensive/opt-in.

### From broad Pilotty assertions to layered assertions

1. Move exact event assertions to SDK/JSON/RPC tests.
2. Keep Pilotty checks for visible, terminal-specific outcomes.
3. Normalize or avoid volatile fields in script-generated evidence.
4. Use screenshots/logs for failure diagnosis, not brittle golden snapshots.

### Root package behavior

No migration is recommended for root `pi.extensions`. Keep dummy-model explicit-load only.

## Observability and diagnostics

### Default deterministic logs

Each script/test should record:

- root directory,
- selected rule fixture,
- explicit extension list,
- provider/model (`dummy/rulebot`),
- log directory,
- command being run,
- semantic pass/fail result JSONL where scripts are used.

### Dummy trace

`PI_DUMMY_TRACE=1` can log selected rule and context summary to stderr. Use it for failed fixture debugging, but avoid enabling it in stable snapshot tests unless normalized.

### Pilotty artifacts

Keep:

- `events.log`,
- `screenshots.txt`,
- per-step text snapshots,
- per-step full JSON snapshots where useful,
- `results.jsonl` for machine-readable status.

Do not commit generated logs.

## Rollback plan

Because this plan keeps dummy-model explicit-load and test-focused, rollback is straightforward:

- Remove new test helper imports.
- Disable new root scripts.
- Remove dummy `PI_DUMMY_RULES` fixtures for extension E2E tests.
- Restore real-model checks behind existing `RUN_MODEL_TESTS=1` if needed.
- Do not modify root `pi.extensions`, so no provider deregistration is needed.

## Risks and mitigations

### Risk: dummy provider diverges from real provider behavior

Mitigation: treat dummy as default for extension and agent-loop behavior, not provider compatibility. Keep real provider canaries for payload/tool-choice/auth/network quirks.

### Risk: tests overfit to dummy internals

Mitigation: assert Pi-visible events and final extension behavior, not private dummy implementation details. Keep dummy internals tested in `packages/dummy-model/test` only.

### Risk: Pilotty tests remain flaky

Mitigation: use SDK/JSON/RPC for detailed assertions, keep Pilotty string assertions coarse, add generous wait-for patterns, and save artifacts for debugging.

### Risk: timestamps/session ids make snapshots unstable

Mitigation: normalize JSON/RPC outputs and avoid timestamp assertions. Consider a stable clock option only if normalization is insufficient.

### Risk: repeated tool-call ids across turns

Mitigation: require explicit ids in multi-turn fixtures now. Consider provider default-id hardening later.

### Risk: invalid regex patterns fail late

Mitigation: document current behavior. Add parse-time regex validation as an optional hardening task if fixture authors hit it.

### Risk: `defaults.usage` exists but is not applied

Mitigation: do not rely on non-zero usage in tests until implemented. Assert zero usage or ignore usage fields.

### Risk: dummy-model gets auto-loaded accidentally

Mitigation: keep root `pi.extensions` unchanged; tests should pass `--no-extensions` plus explicit `-e`/`--extension` paths.

### Risk: real canaries are deleted because dummy tests pass

Mitigation: document canary boundaries in script help, package docs, and decision log. Name canaries by the provider behavior they prove.

## Acceptance criteria

- `bun run typecheck:dummy-model` passes.
- `bun run test:dummy-model` passes.
- `bun run test:dummy-model:cli` passes where `pi` is on `PATH`.
- Deterministic SDK/JSON/RPC tests can load dummy-model explicitly and select `dummy/rulebot`.
- At least one extension tool-call loop is tested with dummy-model by default.
- At least one cancellation/abort path is tested with dummy-model by default.
- Pilotty model-dependent coverage uses dummy-model by default and remains screenshot-oriented.
- Real-model canaries are opt-in and limited to provider-specific behavior.
- Root `pi.extensions` does not include dummy-model unless a later decision explicitly changes that.
- E2E scripts do not mutate tracked source files.

## Implementation readiness checklist

- [ ] All required files and scripts have been inspected before implementation.
- [ ] Harness helpers are test-only.
- [ ] Extension fixtures live near the extension tests they support.
- [ ] Rule fixtures are deterministic and use first-match semantics intentionally.
- [ ] Default test commands are cheap and repeatable.
- [ ] Canary commands are clearly named, skipped by default, and documented.
- [ ] Rollback only requires removing test helpers/scripts/fixtures, not changing production extension behavior.
