# 05 — Testing, Rollout, and Risks

## Testing strategy

### Unit tests

- Rule schema validation:
  - valid minimal fixture
  - duplicate ids
  - invalid stop reason
  - invalid action shape
  - unknown matcher/action handling
- Matcher behavior:
  - last user text
  - last tool result by name
  - text includes/regex
  - first-match wins
  - no-match error
- Stream construction:
  - exact event ordering
  - text chunks
  - thinking chunks
  - tool-call JSON deltas
  - provider error
  - abort path

### SDK integration tests

Use `createAgentSession()` with:

- `DefaultResourceLoader({ additionalExtensionPaths: [...] })`
- `SessionManager.inMemory()`
- `SettingsManager.inMemory()`
- explicit dummy model/provider after extension registration

Scenarios:

1. Single text response.
2. Tool-call then tool-result then follow-up response.
3. No-match fixture error.
4. Scripted provider error.
5. Abort during delayed streaming.

SDK tests should be the fastest feedback loop, but they do not replace real CLI/TUI coverage.

### JSON mode tests

Spawn the Pi CLI with `--mode json`, `--no-session`, `--no-extensions`, explicit dummy extension, provider, and model. Assert JSONL events:

- session header
- `agent_start`
- `turn_start`
- `message_update` text/toolcall deltas
- `tool_execution_*` for tool-call scenarios
- `agent_end`

JSON mode is ideal for CI assertions because the event stream is line-delimited and documented.

### RPC mode tests

Spawn `pi --mode rpc --no-session` with the dummy extension. Send JSONL commands:

- `prompt`
- `get_state`
- `get_messages`
- optional `abort`

Assert command responses and streamed events. If testing UI-requiring extensions, handle `extension_ui_request` / `extension_ui_response` according to `docs/rpc.md`.

### Interactive/TUI tests

Use a terminal automation tool such as `pilotty` after verifying exact APIs. Target behavior:

- Pi starts with `dummy/rulebot` selected.
- User types prompt.
- TUI shows deterministic assistant output.
- Tool rows render for scripted tool calls.
- Extension dialogs/commands can be exercised in a real terminal.

Because terminal tests are slower and more fragile, keep them small and run them as smoke tests.

### Black-box provider compatibility tests

Optionally run a local OpenAI-compatible fake server via `models.json` for provider-stack compatibility, but keep this separate from the rule-based dummy provider. This validates Pi’s built-in OpenAI-compatible path, not the dummy extension itself.

## Rollout plan

1. Internal package prototype.
   - Keep package explicit-load only.
   - Use a small fixture set.
2. Use in one or two extension packages’ tests.
   - Prefer `prompt-workbench` and/or `hunkdiff` only if they have natural command/TUI flows to test.
3. Stabilize rule schema v1.
   - Add migration/version notes before expanding schema.
4. Publish or expose as package.
   - If intended for external users, add package metadata and README examples.
5. Evaluate Pi core friction.
   - File a separate upstream proposal only if repeated pain is demonstrated.

## Observability and diagnostics

Minimum diagnostics:

- selected rule id
- rule file path
- context summary used for matching
- response actions emitted
- no-match/ambiguous-match explanations

Diagnostics should be disabled by default. When enabled, they must be deterministic enough for snapshot tests, with timestamps omitted or normalized.

## Rollback plan

Because the recommended implementation is an extension/package:

- Remove explicit `-e ./packages/dummy-model/index.ts` from tests/commands.
- Disable package loading via Pi config if installed.
- Remove workspace package without changing Pi core.
- If root `pi.extensions` was modified, revert that one manifest entry.

No user sessions should require migration because the dummy provider is test-focused and should generally run with `--no-session` or temporary sessions.

## Risks and mitigations

### Risk: rule DSL grows too quickly

Mitigation: keep v1 intentionally small; add TypeScript fixture adapter for complex logic instead of making JSON Turing-complete.

### Risk: dummy provider diverges from real provider behavior

Mitigation: implement against Pi’s `AssistantMessageEventStream` contract, test text/thinking/toolcall/done/error ordering, and keep black-box real-provider tests separate.

### Risk: tests become coupled to timestamps/session ids

Mitigation: assert semantic events and normalize volatile fields. Prefer `--no-session` or temp session dirs.

### Risk: interactive TUI tests are flaky

Mitigation: use JSON/RPC/SDK for most coverage; keep TUI smoke tests minimal; deterministic chunks/delays should be explicit and generous enough for terminal automation.

### Risk: no-match behavior hides fixture mistakes

Mitigation: default to strict no-match error. Fallback responses should be opt-in.

### Risk: fixture path configuration is awkward

Mitigation: start with `PI_DUMMY_RULES`; evaluate extension flags and conventions after prototype.

### Risk: API key/model availability checks reject dummy provider

Mitigation: register a model with literal dummy `apiKey` and zero cost. Verify through `--list-models`, `--provider dummy`, and `--model rulebot` tests.

### Risk: Pi core changes before implementation

Mitigation: pin tested Pi version in implementation notes and rely on documented APIs. Keep `streamSimple` wrapper small.

## Acceptance criteria

- The extension registers `dummy/rulebot` and can be selected from CLI/SDK.
- No external network/API key is required.
- A JSON rule fixture can deterministically emit text.
- A JSON rule fixture can deterministically emit a tool call.
- The next provider turn can match on the resulting tool result and emit final text.
- Provider errors and aborts are deterministic and observable.
- JSON/RPC tests can assert event streams.
- At least one real interactive/TUI smoke path is documented, and ideally tested.
- Documentation clearly compares extension-first and core-PR paths.
