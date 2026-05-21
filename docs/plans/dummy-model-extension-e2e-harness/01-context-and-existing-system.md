# 01 — Context and Existing System

## Objective

Design an implementation-ready harness plan that uses `packages/dummy-model/` as the clean deterministic model path for Pi extension E2E tests, while preserving a small opt-in real-model canary suite for provider-specific behavior.

## Confirmed facts

### Repository and documentation placement

- Repository root: `/Users/oneopane/Documents/code/pi-extensions`.
- `docs/plans/` exists.
- `docs/plans/dummy-model-extension-e2e-harness/` did not exist before this RFC and is safe to create.
- `docs/plans/deterministic-dummy-model/` already exists and documents the original dummy-model package design. It is related but not the best canonical home for this follow-on extension E2E harness design.

### Dummy-model is a real Pi provider/model extension

Verified in `packages/dummy-model/index.ts`:

- `pi.registerProvider("dummy", ...)` registers provider `dummy`.
- Model id is `rulebot`.
- API id is imported as `DUMMY_API` and defined as `"dummy-rule-stream"`.
- `streamSimple` is `createDummyStream(config)`.

Verified documentation in `packages/dummy-model/README.md` says the package registers:

```text
provider: dummy
model: rulebot
API id: dummy-rule-stream
```

It also states the provider runs through Pi's normal provider/agent/tool loop via `pi.registerProvider(..., { streamSimple })`.

### Dummy-model is intentionally explicit-load only

`packages/dummy-model/README.md` states the package is intentionally not auto-loaded from the repository root and should be loaded explicitly in tests:

```bash
pi --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy \
  --model rulebot \
  --no-session
```

Root `package.json` confirms this policy in practice:

- `pi.extensions` includes Improvement Kit, PAM, Prompt Workbench, and Hunkdiff.
- `packages/dummy-model/index.ts` is absent from root `pi.extensions`.
- Root scripts include `typecheck:dummy-model`, `test:dummy-model`, and `test:dummy-model:cli`.

### Rule loading is deterministic and fixture-friendly

Verified in `packages/dummy-model/src/config.ts`:

- `loadDummyModelConfig(cwd, env)` calls `resolveRuleFilePath`.
- `resolveRuleFilePath` first checks `PI_DUMMY_RULES`.
- If unset, it checks `.pi/dummy-model/rules.json` under the current working directory.
- If neither exists, it returns `undefined`.
- If a configured rule file cannot be read or parsed, the config carries `loadError` for provider-time reporting.

Verified in `packages/dummy-model/src/provider.ts`:

- If `config.ruleFile` exists, `selectRule(config.ruleFile, context)` chooses the response.
- If no rule file is configured, the provider emits fallback text: `Dummy model response.`
- If a configured rule file has no match, the provider emits a deterministic provider error containing a formatted context summary.

### Rule matching is first-match-wins

Verified in `packages/dummy-model/src/matcher.ts`:

- `summarizeContext(context)` produces a stable `ContextSummary` containing `messageCount`, `callIndex`, latest user text, latest assistant text, latest tool result, and tool names.
- `selectRule(ruleFile, context)` uses `ruleFile.rules.findIndex(...)` and returns the first matching rule.
- `matchesRule` supports predicates for `callIndex`, `messageCount`, latest user substring/regex, latest assistant substring, and latest tool-result name/text/regex.
- `formatContextSummary` JSON-encodes the match view and truncates long fields for diagnostics.

Verified tests:

- `packages/dummy-model/test/matcher.test.ts` asserts context summary shape.
- It asserts first matching rule selection.
- It asserts deterministic no-match reasons.

### Supported response actions cover the needed E2E primitives

Verified in `packages/dummy-model/src/schema.ts` and `packages/dummy-model/src/provider.ts`:

- `text` with optional `chunks`.
- `thinking` with optional `chunks`.
- `toolCall` with `name`, optional `arguments`, optional `id`.
- `error` with deterministic message.
- `delayMs` for deterministic sleeps.

Provider behavior:

- `emitText` pushes `text_start`, one or more `text_delta`, and `text_end`.
- `emitThinking` pushes `thinking_start`, one or more `thinking_delta`, and `thinking_end`.
- `emitToolCall` pushes `toolcall_start`, `toolcall_delta`, and `toolcall_end`.
- `emitActions` returns `toolUse` if any tool call is emitted and no explicit `stopReason` is set.
- `delay` respects `AbortSignal` and rejects with `Request was aborted`.
- Provider catches errors and emits `error` with `stopReason` `error` or `aborted`.

Verified tests:

- `packages/dummy-model/test/stream.test.ts` covers chunked text, thinking, tool calls, `toolUse`, provider errors, and abort during delay.

### Existing fixtures show the desired authoring pattern

`packages/dummy-model/test/fixtures/basic-text.rules.json` is the minimal deterministic text fixture.

`packages/dummy-model/test/fixtures/tool-read.rules.json` demonstrates a multi-turn tool loop:

1. Rule `read-package` matches `callIndex: 0` plus user text and emits a `read` tool call.
2. Rule `after-read-package` matches `callIndex: 1` plus latest tool result from `read` and emits thinking plus final text.

The use of `callIndex` prevents the first user-matching rule from re-matching after the tool result.

### Dummy-model already exercises SDK, JSON/RPC, and Pilotty paths

Verified SDK coverage in `packages/dummy-model/test/sdk-integration.test.ts`:

- Loads the extension with `DefaultResourceLoader({ additionalExtensionPaths: [extensionPath] })`.
- Creates a session through `createAgentSession`.
- Uses `SessionManager.inMemory` and `SettingsManager.inMemory({ compaction: { enabled: false } })`.
- Selects `modelRegistry.find("dummy", "rulebot")`.
- Tests deterministic text through the normal agent loop.
- Tests a deterministic read tool-call loop and observes `tool_execution_start` / `tool_execution_end`.

Verified CLI smoke coverage in `packages/dummy-model/test/cli-smoke.test.ts`:

- Gated by `PI_DUMMY_MODEL_CLI_SMOKE=1`.
- JSON mode spawns `pi --mode json --no-session --no-extensions -e ./index.ts --provider dummy --model rulebot`.
- RPC mode spawns `pi --mode rpc ...`, sends a JSONL prompt, and waits for `agent_end`.

Verified Pilotty script in `scripts/dummy-model-pilotty-smoke.sh`:

- Requires `pilotty` and `pi`.
- Spawns real Pi TUI with `PI_DUMMY_RULES=...basic-text.rules.json` and explicit `-e ./packages/dummy-model/index.ts`.
- Sends `hello` and asserts the deterministic response appears on screen.
- Writes screenshots/logs under `.pi/dummy-model/pilotty-logs/<timestamp>`.
- Cleans up the Pilotty session unless `KEEP_SESSIONS=1`.

### General extension Pilotty E2E currently has model gaps suitable for dummy-model

Verified in `scripts/pi-extensions-pilotty-e2e.sh`:

- It runs command-oriented tests for Improvement Kit (`/fb`, `/form`), PAM (`/pam:*`), and Hunkdiff extension/tool registration.
- It isolates state with temporary `PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`, `IMPROVEMENT_KIT_STORE_DIR`, `PAM_STORE_DIR`, and `PAM_LOG_DIR` under the log directory.
- It records text and JSON snapshots plus `results.jsonl`.
- It has a no-model baseline and asserts the shell remains bounded when no models are available.
- Model-dependent Hunkdiff tool-call and interrupt checks are currently optional behind `RUN_MODEL_TESTS=1` and use a real model (`MODEL`, default `openai-codex/gpt-5.5`).

Those optional checks are the clearest first migration target: dummy-model can deterministically exercise tool-call execution and cancellation/abort behavior without using a real model.

### Real model canaries remain necessary for provider-specific behavior

Verified Prompt Workbench evidence:

- `packages/prompt-workbench/model.ts` restricts structured-output adapter IDs to `openai-codex-responses` and throws `Prompt Workbench structured output currently supports OpenAI Codex Responses only.` for unsupported models.
- Prompt Workbench generation builds provider options through the structured-output adapter, records `payload_before` / `payload_after` when debug is enabled, and extracts provider tool calls from the final message.
- `scripts/prompt-workbench-pilotty-e2e.sh` intentionally calls real Codex and asserts debug JSONL facts such as adapter `openai-codex-responses`, strategy `payload_hook_named_tool_choice`, payload `tool_choice`, final provider tool call, and structured extraction metadata.

Dummy-model cannot prove those provider payload mutations or real API quirks. It can test Prompt Workbench command/UI flows and parser behavior only where the code path can accept a dummy stream; the Codex structured-output behavior must remain a real-model canary.

## External dependencies and documentation

Runtime/test dependencies verified or referenced by the current codebase:

- `bun` for TypeScript/package tests and root scripts.
- `pi` for JSON/RPC/interactive CLI automation.
- `pilotty` for real terminal/TUI automation.
- `jq` for shell-script JSON assertions in Pilotty scripts.
- `@earendil-works/pi-coding-agent` SDK APIs used by `packages/dummy-model/test/sdk-integration.test.ts`, including `DefaultResourceLoader`, `createAgentSession`, `SessionManager.inMemory`, `SettingsManager.inMemory`, and `ModelRegistry`.
- `@earendil-works/pi-ai` provider stream APIs used by `packages/dummy-model/src/provider.ts`, including `createAssistantMessageEventStream` and `AssistantMessageEventStream` events.

Pi API documentation to consult during implementation if exact contracts are needed:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/custom-provider.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`

This RFC did not require new Pi core exploration beyond the verified local package/tests and the existing `docs/plans/deterministic-dummy-model/` evidence. Future implementation agents should re-check upstream docs when changing SDK, provider, RPC, or TUI contracts.

## Constraints

- This RFC is documentation-only; no code implementation in this session.
- Future default tests should avoid external network/API key dependencies.
- Dummy-model should remain explicit-load only unless a separate decision changes root package loading.
- Detailed semantic assertions should prefer SDK/JSON/RPC over Pilotty.
- Pilotty tests should be small, screenshot-oriented, and tolerant of terminal timing.
- Generated E2E logs should remain outside tracked source or be explicitly ignored by the implementation PR.

## Confirmed risks in current dummy-model implementation

These are not blockers for using dummy-model as the default harness, but implementation agents should account for them:

- `packages/dummy-model/src/provider.ts` uses `Date.now()` for assistant timestamps. Tests should normalize timestamps or a future enhancement should inject a stable clock.
- `packages/dummy-model/src/schema.ts` defines `defaults.usage`, but `packages/dummy-model/src/provider.ts` currently always uses zero usage from `createEmptyUsage()` and does not apply rule-file usage defaults.
- `emitToolCall` defaults ids from action index, e.g. `dummy_call_0001`; ids can repeat across provider turns if each turn has a first tool-call action. Fixture authors can set explicit ids today; a future enhancement can include turn/call context.
- `matchesRegex` constructs `new RegExp(pattern)` during matching, so invalid regexes fail at provider-match time rather than parse time.

## Assumptions

- The desired work is a follow-on testing-harness integration around the existing dummy-model package, not a reimplementation of dummy-model.
- Existing real-model Pilotty scripts should be preserved as canaries, not removed.
- New scripts/fixtures/helpers may be proposed later, but this session must only create documentation.
- Implementation work should be split into atomic, independently reviewable tasks for autonomous or semi-autonomous coding agents.
