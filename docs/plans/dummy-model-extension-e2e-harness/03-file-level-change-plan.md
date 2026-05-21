# 03 — File-Level Change Plan

This file is a future implementation plan. No code changes are made by this RFC session.

## Relevant file inventory

### Dummy-model package

| Path | Current role | Verified evidence | Future change recommendation |
| --- | --- | --- | --- |
| `packages/dummy-model/README.md` | Main package docs. | Documents provider `dummy`, model `rulebot`, API `dummy-rule-stream`, explicit loading, rule format, JSON/RPC/SDK/Pilotty usage, and diagnostics. | Add a short "Extension E2E harness" section after this RFC is accepted. Link to fixture conventions and canary boundaries. |
| `packages/dummy-model/index.ts` | Extension entrypoint. | Registers provider via `pi.registerProvider("dummy", ...)`, model id `rulebot`, `streamSimple: createDummyStream(config)`. | No harness-required change. Keep explicit-load behavior. |
| `packages/dummy-model/src/config.ts` | Rule file resolution. | Uses `PI_DUMMY_RULES`, then `.pi/dummy-model/rules.json`, otherwise no rule file. | Optional: add trace clarity for rule source; no blocking change. |
| `packages/dummy-model/src/provider.ts` | Deterministic stream implementation. | Emits text/thinking/tool-call/error/delay actions; uses `Date.now()`; uses zero usage; tool-call ids default from action index. | Optional hardening: apply `defaults.usage`, support injected/stable timestamp, and broaden default tool-call ids to include turn context. |
| `packages/dummy-model/src/matcher.ts` | Context summarization and first-match rule selection. | Uses `findIndex`; supports call/message/user/assistant/tool-result predicates; constructs regex at match time. | Optional hardening: prevalidate regexes in parser or wrap invalid regex diagnostics with rule id/path. |
| `packages/dummy-model/src/schema.ts` | Rule file contract and validation. | Defines `DummyRuleFile`, `DummyRule`, `DummyRuleMatcher`, `DummyResponseAction`, `DummyRuleValidationError`. | Optional: add schema validation for regex syntax and future metadata/tags only if needed. |
| `packages/dummy-model/src/rules.ts` | JSON parsing and rule id validation. | Parses JSON, validates schema, rejects duplicate rule ids. | Optional: normalize defaults and compiled regex validation. |
| `packages/dummy-model/test/fixtures/basic-text.rules.json` | Minimal text fixture. | Used by SDK/CLI/Pilotty smoke. | Keep as canonical hello fixture. |
| `packages/dummy-model/test/fixtures/tool-read.rules.json` | Tool-call loop fixture. | Uses `callIndex` to avoid repeated first-rule matching. | Keep as canonical tool-loop fixture. |
| `packages/dummy-model/test/*.test.ts` | Existing package tests. | Unit, SDK, stream, matcher, schema, and opt-in CLI coverage. | Add tests only if dummy-model itself changes; harness tests should live near extension packages or shared test helpers. |

### Existing automation scripts

| Path | Current role | Future change recommendation |
| --- | --- | --- |
| `scripts/dummy-model-pilotty-smoke.sh` | Minimal real Pi TUI smoke for dummy-model. | Keep minimal. Optional: accept `RULES`, `PROMPT`, and `EXPECTED` env overrides so extension scripts can reuse it. |
| `scripts/pi-extensions-pilotty-e2e.sh` | General Pilotty/Pi E2E for Improvement Kit, PAM, Hunkdiff, plus optional real-model checks. | Add dummy-driven model sessions for default tool-call and interrupt coverage. Rename/split `RUN_MODEL_TESTS` into dummy default vs real canary flags. Preserve no-model checks. |
| `scripts/prompt-workbench-pilotty-e2e.sh` | Real Codex Prompt Workbench structured-output canary. | Preserve as opt-in real canary. Optionally add a separate dummy Prompt Workbench smoke only for non-provider-specific UI/command behavior. |

### Extension surfaces under test

| Path | Current role | Harness relevance |
| --- | --- | --- |
| `packages/hunkdiff/pi-extension/index.ts` | Registers Hunk tools such as `hunk_session_list`, `hunk_session_review`, `hunk_session_comment_add`, etc. | Prime target for dummy tool-call fixtures because dummy can deterministically call these real tools. |
| `packages/improvement-kit/src/commands/feedbackCommands.ts` | Registers `/fb` command family. | Already covered by command-oriented Pilotty tests; SDK/CLI tests can assert command output/state without model. |
| `packages/improvement-kit/src/commands/formCommands.ts` | Registers `/form` skeleton/collect/validate commands. | Use no-model tests for skeleton/validate and Pilotty for form cancel UI. Dummy only needed if a future flow invokes a model. |
| `packages/pam/src/registerUi.ts` | Registers `/pam` and many `/pam:*` commands. | Use command/Pilotty coverage for UI and state. Use dummy for any PAM SDK/backend flow that prompts an agent/model. |
| `packages/prompt-workbench/model.ts` | Model generation and structured-output integration. | Keep Codex structured output as real canary. Use dummy only for seams that can bypass provider-specific adapter requirements or for lower-level parser/manifest tests. |

### Root package and scripts

| Path | Current role | Future change recommendation |
| --- | --- | --- |
| `package.json` | Workspace scripts and root Pi manifest. | Add scripts for deterministic extension E2E and real canaries after implementation. Do not add dummy-model to root `pi.extensions` by default. |
| `bun.lock` | Dependency lockfile. | Should not change unless a future implementation adds dependencies. Prefer no new dependencies. |

## Proposed new files/directories for implementation

### Shared test helpers

Preferred location depends on reuse scope:

```text
packages/dummy-model/test/harness/
```

or, if multiple packages import it:

```text
packages/shared/test/dummy-model-harness.ts
```

Expected helpers:

- build explicit Pi CLI args for dummy-model plus extensions,
- apply isolated Pi/session/store env,
- parse JSONL event streams,
- spawn RPC mode and send prompt/abort commands,
- normalize volatile fields such as timestamps/session ids,
- assert semantic event subsequences.

Acceptance: helpers are test-only, typed, and do not add production dependencies.

### Extension fixture directories

Recommended per-extension convention:

```text
packages/hunkdiff/test/e2e-rules/hunk-session-list-tool.rules.json
packages/pam/test/e2e-rules/<flow>.rules.json
packages/improvement-kit/test/e2e-rules/<flow>.rules.json
packages/prompt-workbench/test/e2e-rules/<flow>.rules.json
```

Only create fixtures where a test actually needs a model/tool loop. Pure command tests should not use a model unnecessarily.

### CLI/RPC tests

Recommended files, subject to existing package conventions:

```text
packages/hunkdiff/test/dummy-model-cli-e2e.test.ts
packages/pam/test/dummy-model-sdk-e2e.test.ts
packages/improvement-kit/test/pi-command-cli-e2e.test.ts
packages/prompt-workbench/test/dummy-model-command-e2e.test.ts
```

Do not over-centralize all tests in a single package. Put assertions near the extension code they protect; centralize only the dummy Pi invocation helpers.

### Script evolution

Recommended future scripts:

```text
scripts/pi-extensions-dummy-cli-e2e.sh
scripts/pi-extensions-pilotty-e2e.sh
scripts/pi-extensions-real-canaries.sh
```

Alternative: keep one script but expose clear flags:

```bash
RUN_DUMMY_MODEL_TESTS=1        # default 1
RUN_REAL_MODEL_CANARIES=0      # default 0
RUN_PROMPT_WORKBENCH_CANARY=0  # default 0
MODEL=openai-codex/gpt-5.5
```

The split-script approach is cleaner for CI because default deterministic tests and real canaries have different requirements.

## Expected changes by test area

### SDK integration tests

Add shared SDK session builder:

- inputs: `cwd`, `agentDir`, extension paths, rule fixture, active tools,
- loads dummy-model and extension under test,
- creates in-memory session/settings,
- selects `dummy/rulebot`,
- returns session plus event recorder.

Tests to add first:

1. Hunkdiff tool-call loop invokes `hunk_session_list` and returns deterministic final text.
2. Cancellation/abort with a delayed dummy rule yields aborted stop reason.
3. Any extension-specific model flow that can be asserted without a terminal.

### JSON mode tests

Add process-level tests for:

- deterministic text output,
- deterministic tool-call loop event subsequence,
- provider error/no-match diagnostics,
- extension command output where supported by CLI mode.

Assertions should avoid exact full-output snapshots. Assert event types and stable fields.

### RPC mode tests

Add process-level tests for:

- prompt/response lifecycle,
- abort command against delayed dummy fixture,
- `get_state` / `get_messages` if useful,
- extension UI protocol only where a command requires interactive UI and can be driven in RPC.

### Pilotty tests

Modify `scripts/pi-extensions-pilotty-e2e.sh` to add a deterministic model session:

1. Spawn Pi with dummy-model plus Hunkdiff.
2. Use a rule fixture that emits `hunk_session_list`.
3. Type a prompt matched by the fixture.
4. Assert the terminal shows either tool row text or deterministic final text.
5. Spawn a dummy delayed model session.
6. Type a long/interrupt prompt, send Escape/Ctrl+C, and assert the terminal returns to usable prompt state.

Keep the existing no-model extension command coverage as separate startup evidence.

### Real canaries

Move/keep the following under explicit canary flags:

- Prompt Workbench Codex structured-output Pilotty E2E.
- Hunkdiff real-model tool-call behavior if the goal is to prove model-initiated tool choice.
- Real provider interrupt/cancel behavior if the goal is to prove provider/client abort semantics.

## Dependency-aware implementation order

1. Add shared harness helpers and fixtures.
2. Add SDK tests using helpers.
3. Add JSON/RPC tests using helpers.
4. Update Pilotty script to use dummy fixtures for model-dependent flows.
5. Split or rename real-model flags and scripts.
6. Update docs and root scripts.
7. Only then consider dummy-model hardening changes such as regex prevalidation or stable clock injection if tests prove they are needed.

## Review boundaries

Each future PR should be independently reviewable:

- PR 1: harness helpers + one dummy-driven SDK test.
- PR 2: Hunkdiff dummy tool-call CLI/RPC test.
- PR 3: Pilotty script dummy model migration.
- PR 4: real canary flag/script split.
- PR 5: optional dummy-model hardening.

Avoid mixing provider DSL changes with E2E script migration unless a test cannot be implemented safely without the DSL change.
