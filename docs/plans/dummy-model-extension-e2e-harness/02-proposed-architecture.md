# 02 — Proposed Architecture

## Design goals

- Make dummy-model the default model path for Pi extension E2E automation.
- Exercise Pi's real provider/agent/tool/session/event loop rather than shallow mocks.
- Keep the default loop deterministic, cheap, repeatable, and CI-friendly.
- Keep detailed assertions in SDK and JSON/RPC tests.
- Keep Pilotty/Pi TUI tests small and focused on real terminal/UI smoke coverage.
- Preserve opt-in real-model canaries for provider-specific behavior.

## Non-goals

- Do not replace all real-provider checks.
- Do not auto-load dummy-model globally from root package configuration by default.
- Do not turn Pilotty into the only E2E assertion layer.
- Do not expand the dummy rule DSL unless a concrete extension test requires it.
- Do not add fake HTTP servers or provider-specific protocol emulators as the primary strategy.

## Recommended default test stack

```mermaid
flowchart TD
  Unit[Unit tests\nrule parsing/matching/stream events] --> SDK[SDK integration\ncreateAgentSession + tools]
  SDK --> CLI[JSON/RPC CLI tests\nsemantic event assertions]
  CLI --> TUI[Pilotty/Pi TUI smokes\nterminal screenshots]
  TUI --> Canary[Opt-in real-model canaries\nprovider-specific behavior]

  Dummy[packages/dummy-model\ndummy/rulebot] --> SDK
  Dummy --> CLI
  Dummy --> TUI
  Real[Codex / other real providers] --> Canary
```

### Layer 1 — dummy-model unit tests

Keep `packages/dummy-model/` as the contract owner for:

- rule schema parsing and validation,
- context summarization,
- first-match selection,
- assistant stream event ordering,
- scripted provider errors,
- deterministic delays,
- abort behavior,
- stable tool-call fixture behavior.

These tests should remain the fastest default feedback loop.

### Layer 2 — SDK integration tests

Use the existing `createDummySession` pattern from `packages/dummy-model/test/sdk-integration.test.ts` as the model for reusable extension SDK tests:

- `DefaultResourceLoader` loads dummy-model and the extension under test.
- `SessionManager.inMemory` and `SettingsManager.inMemory` avoid persistent state.
- `modelRegistry.find("dummy", "rulebot")` selects the dummy model after `createAgentSession` registers providers.
- Tests subscribe to `message_update`, `tool_execution_*`, and final session messages.

SDK tests should cover detailed extension behavior that depends on model/tool loops but does not need a terminal.

### Layer 3 — JSON/RPC CLI tests

Add CLI tests that spawn real `pi` processes with dummy-model loaded explicitly:

```bash
PI_DUMMY_RULES=packages/<extension>/test/e2e-rules/<case>.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  "<prompt>"
```

RPC tests should similarly run `pi --mode rpc ...`, send JSONL prompt/abort/state commands, and assert line-delimited events. JSON/RPC tests are the preferred place to assert exact event sequences, tool-call loops, cancellation/abort events, and command responses.

### Layer 4 — Pilotty/Pi TUI smoke tests

Use Pilotty only for behaviors that require a real terminal:

- startup and extension discovery,
- visible command completions,
- command forms/modals and cancel/Escape handling,
- model output rendering,
- tool-call row visibility,
- scroll/large-output snapshots,
- bounded no-model and unsupported-model UI states.

Pilotty tests should not duplicate every semantic JSON/RPC assertion. They should rely on deterministic dummy fixtures and record screenshots/text snapshots for review.

### Layer 5 — opt-in real-model canaries

Keep a small canary suite for behaviors dummy-model cannot prove:

- Prompt Workbench Codex structured-output adapter selection and payload mutation.
- Real provider tool-choice quirks, such as named tool choice support.
- Real provider stream/abort behavior across network and SDK boundaries.
- Auth/model registry behavior with real user provider config.
- Provider-specific response shapes, rate-limit errors, and API regressions.

Canaries should require explicit environment variables and never run as part of the cheap default E2E loop.

## Harness invocation standard

### Base deterministic invocation

Use this shape for SDK-spawned CLI, JSON/RPC, and Pilotty sessions:

```bash
PI_SKIP_VERSION_CHECK=1 \
PI_DUMMY_RULES="$ROOT_DIR/packages/<extension>/test/e2e-rules/<case>.rules.json" \
PI_CODING_AGENT_DIR="$LOG_DIR/pi-home" \
PI_CODING_AGENT_SESSION_DIR="$LOG_DIR/pi-sessions" \
pi --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  --no-context-files --no-skills --no-prompt-templates --no-themes \
  --no-session
```

Notes:

- Always use `--no-extensions` plus explicit extension paths for isolation.
- Use temp log/session/store directories for E2E runs.
- Keep `--no-session` for prompt tests unless the test explicitly covers session persistence/resume.
- Keep `PI_SKIP_VERSION_CHECK=1` in Pilotty scripts to avoid startup/update races.
- Use `NO_COLOR=1` for JSON/RPC process tests when snapshotting stderr/stdout.

### Extension-specific environment isolation

Follow the isolation pattern in `scripts/pi-extensions-pilotty-e2e.sh`:

- `PI_CODING_AGENT_DIR="$LOG_DIR/pi-home"`
- `PI_CODING_AGENT_SESSION_DIR="$LOG_DIR/pi-sessions"`
- `IMPROVEMENT_KIT_STORE_DIR="$LOG_DIR/improvement-kit-store"`
- `PAM_STORE_DIR="$LOG_DIR/pam-store"`
- `PAM_LOG_DIR="$LOG_DIR/pam-log"`

Add extension-specific stores as needed rather than using user state.

## Rule fixture strategy

### Preferred fixture locations

Recommended convention:

```text
packages/<extension>/test/e2e-rules/*.rules.json
```

For shared cross-extension fixtures:

```text
packages/dummy-model/test/fixtures/*.rules.json
```

Rationale:

- Extension-specific fixtures live next to the tests they support.
- Shared fixtures remain in dummy-model for examples and contract tests.
- JSON fixtures are versionable, reviewable, and easy for coding agents to edit.

### Fixture naming

Use descriptive names that encode the behavior under test:

```text
basic-text.rules.json
hunk-session-list-tool.rules.json
abort-delay.rules.json
provider-error.rules.json
form-collection-cancel.rules.json
prompt-workbench-text-preview.rules.json
```

### Fixture authoring rules

- Add `callIndex` to any first-turn rule that should not match after a tool result.
- Match tool-loop follow-up rules with `lastToolResult.toolName` and `lastToolResult.textIncludes` or `textRegex`.
- Prefer explicit `toolCall.id` when a fixture has multiple turns or repeated tool calls.
- Use explicit `chunks` only when testing streaming rendering.
- Use small deterministic `delayMs` for abort tests; avoid long sleeps in default CI.
- Do not depend on timestamps in assertions; normalize them or assert only semantic event fields.
- Treat no-match as a fixture bug unless the test intentionally asserts no-match diagnostics.

### Example Hunkdiff tool-call fixture

A future Hunkdiff dummy fixture should make the model call the real extension tool, then summarize the tool result deterministically:

```json
{
  "version": 1,
  "rules": [
    {
      "id": "call-hunk-session-list",
      "when": { "callIndex": 0, "lastUserIncludes": "hunk_session_list" },
      "respond": [
        { "toolCall": { "id": "hunk_list_0001", "name": "hunk_session_list", "arguments": {} } }
      ]
    },
    {
      "id": "summarize-hunk-session-list",
      "when": { "callIndex": 1, "lastToolResult": { "toolName": "hunk_session_list" } },
      "respond": [
        { "text": "Deterministic hunk_session_list completed." }
      ],
      "stopReason": "stop"
    }
  ]
}
```

This tests Pi's tool execution and Hunkdiff's tool registration/execution path without relying on a real model to decide to call the tool.

### Example cancellation fixture

```json
{
  "version": 1,
  "rules": [
    {
      "id": "slow-response",
      "when": { "lastUserIncludes": "interrupt me" },
      "respond": [
        { "delayMs": 15000 },
        { "text": "This should not usually appear if the abort is delivered." }
      ]
    }
  ]
}
```

Use this with SDK/RPC abort tests first. Pilotty can then verify the UI interrupt gesture leaves the terminal usable.

## Where dummy-model should be used by default

| Test area | Default model | Why |
| --- | --- | --- |
| Dummy rule parser/matcher/stream tests | dummy-model internals | Owns deterministic contract. |
| SDK extension integration | `dummy/rulebot` | Fast typed assertions with real agent/tool loop. |
| JSON mode CLI tests | `dummy/rulebot` | Stable JSONL event assertions. |
| RPC CLI tests | `dummy/rulebot` | Prompt/abort/state protocol without real LLM flake. |
| Tool-call loops | `dummy/rulebot` | Forces exact tool call and follow-up rule. |
| Cancellation/abort tests | `dummy/rulebot` | Uses deterministic `delayMs` and `AbortSignal`. |
| Extension command tests | no model or `dummy/rulebot` | Use no model for pure commands; dummy when commands invoke model/tool loop. |
| Pilotty/Pi TUI smokes | `dummy/rulebot` | Real terminal coverage with deterministic output. |
| Provider payload/tool-choice behavior | real model canary | Dummy cannot prove provider payload/API behavior. |

## Real-model canary boundaries

### Keep as real canaries

1. **Prompt Workbench Codex structured output**
   - Must prove adapter `openai-codex-responses` and provider payload `tool_choice` behavior.
   - Current script asserts `payload_after`, final provider tool call, and structured extraction metadata.

2. **Provider-specific tool-choice behavior**
   - Whether a provider honors required/named tool choice is provider behavior, not dummy behavior.

3. **Real provider abort/network behavior**
   - Dummy can prove Pi sends abort and provider honors `AbortSignal` in deterministic code.
   - Real canaries prove actual provider/client/network cancellation semantics.

4. **Auth and real model registry behavior**
   - Dummy uses literal dummy auth and cannot validate real credentials, headers, OAuth, or provider config.

5. **Provider-specific response/error quirks**
   - Rate limits, partial streams, API shape changes, and provider error messages require real or provider-fake tests.

### Move to dummy by default

- Hunkdiff `hunk_session_list` tool-call loop in the generalized Pilotty E2E script.
- Generic model interrupt/cancel TUI smoke.
- Extension tool execution loops that only need Pi to execute a registered tool.
- Prompt/response rendering and JSON/RPC event assertions.

## Alternatives and tradeoffs

### Alternative: real models for all E2E tests

Rejected. Real models are nondeterministic, slower, cost money, require credentials, and create CI flake. Keep them as opt-in canaries only.

### Alternative: broad Pilotty-only testing

Rejected as the only strategy. Pilotty is valuable for terminal/UI coverage but slower and more fragile than SDK/JSON/RPC tests. Use Pilotty as smoke coverage after semantic assertions are handled elsewhere.

### Alternative: fake HTTP servers or shallow provider mocks

Deprioritized. They either require emulating provider streaming protocols or bypass Pi's real provider/agent/tool/session loop. Dummy-model is a real Pi provider extension and therefore exercises the right seam.

### Alternative: auto-load dummy-model globally

Rejected for now. Current README explicitly says dummy-model is not auto-loaded. Explicit loading makes tests isolated and prevents test-only provider registration from affecting normal Pi extension usage.

### Alternative: dummy-model replaces all canaries

Rejected. Dummy-model cannot prove provider-specific API behavior, real payload mutation, auth, network behavior, or model-specific tool-choice quirks.
