# 02 — Proposed Architecture

## Goals

- Let Pi run normally while model replies are deterministic and rule-driven.
- Exercise the real provider/agent/tool/session/event loop.
- Support extension and command tests, including TUI/interactive tests.
- Avoid external model APIs, API keys, local fake servers, or nondeterministic LLM behavior.
- Keep the rule format small, inspectable, and stable enough for fixtures.

## Non-goals

- Not a general-purpose LLM simulator.
- Not a replacement for provider protocol compatibility tests.
- Not a mocking layer that bypasses Pi’s provider boundary.
- Not a Pi core feature until extension ergonomics prove the API shape.

## Recommended productization path: extension/package first

Create a Pi extension package, tentatively `pi-dummy-model`, that registers:

```text
provider: dummy
model:    rulebot
api:      dummy-rule-stream
```

The extension calls:

```ts
pi.registerProvider("dummy", {
  name: "Dummy Model",
  api: "dummy-rule-stream",
  apiKey: "dummy",
  baseUrl: "memory://dummy",
  models: [{ id: "rulebot", ... }],
  streamSimple: streamDummyRules,
});
```

The dummy provider’s `streamSimple` reads the `Context`, selects a rule deterministically, and emits assistant stream events via `createAssistantMessageEventStream()`.

### Architecture diagram

```mermaid
flowchart TD
  Test[Test harness / user / pilotty] --> Pi[Pi CLI/TUI/RPC/SDK]
  Pi --> Agent[Normal Pi agent loop]
  Agent --> ProviderRegistry[Model registry/provider dispatch]
  ProviderRegistry --> Dummy[pi-dummy-model streamSimple]
  Dummy --> Rules[Rule fixture + matcher]
  Rules --> Stream[AssistantMessageEventStream]
  Stream --> Agent
  Agent --> Tools[Normal Pi tools/extensions]
  Tools --> Agent
  Agent --> Events[JSON/RPC/TUI/session events]
  Events --> Test
```

## Rule engine design

### Rule file formats

Recommended MVP:

1. JSON fixture format for stable, serializable CI fixtures.
2. TypeScript fixture format as an advanced adapter after JSON is stable.

Do not begin with YAML unless this repository already standardizes on YAML for fixtures. JSON avoids dependency and parser ambiguity.

### Rule source selection

MVP should support at least one explicit source:

- environment variable: `PI_DUMMY_RULES=/absolute/path/to/rules.json`

Recommended next ergonomic layer:

- extension flag: `--dummy-rules <path>` if Pi’s extension flag registration works early enough for provider setup.
- conventional project file: `.pi/dummy-model/rules.json`.

The environment variable is CI-friendly and avoids depending on final CLI flag semantics for explicit extension paths.

### Minimal rule schema

Conceptual JSON schema:

```json
{
  "version": 1,
  "defaults": {
    "streaming": { "chunk": "full" },
    "usage": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0 }
  },
  "rules": [
    {
      "id": "read-package",
      "when": { "lastUserIncludes": "read package" },
      "respond": [
        { "toolCall": { "name": "read", "arguments": { "path": "package.json" } } }
      ],
      "stopReason": "toolUse"
    },
    {
      "id": "after-read-package",
      "when": { "lastToolResult": { "toolName": "read", "textIncludes": "name" } },
      "respond": [
        { "text": "I read package.json deterministically." }
      ],
      "stopReason": "stop"
    }
  ]
}
```

### Match conditions

MVP matchers should be simple and deterministic:

- `turnIndex` or `callIndex` equals number.
- `lastUserIncludes` / `lastUserRegex`.
- `lastAssistantIncludes`.
- `lastToolResult.toolName`.
- `lastToolResult.textIncludes` / `textRegex`.
- `messageCount`.
- optional `all` / `any` / `not` composition only if needed by first consumers.

Avoid embedding arbitrary JavaScript in JSON fixtures. If custom logic is needed, use a separate TypeScript fixture adapter later.

### Response actions

MVP response actions:

- `text`: assistant text block.
- `thinking`: deterministic thinking block, only if model declares reasoning support or tests explicitly request it.
- `toolCall`: tool-call block with deterministic call id generation.
- `error`: provider error with `stopReason: "error"` and `errorMessage`.
- `delayMs` / `chunk`: optional streaming controls.

Future actions:

- malformed/incomplete tool-call JSON for robustness tests.
- abort-aware sleeps.
- rate-limit/transient error shapes.
- context overflow error text (`context_length_exceeded`) to exercise compaction.
- final structured tool calls for terminating tool-result flows.

### Determinism model

- First matching rule wins unless the rule file opts into stricter duplicate-match failure.
- Tool call ids are derived from a stable prefix and per-message content index, e.g. `dummy_call_0001`.
- Current time should be injected or set consistently in tests where possible; Pi’s assistant message timestamp will normally use `Date.now()` unless the extension adds a clock abstraction.
- Usage defaults to zero unless fixture specifies values.
- Streaming chunks are deterministic: either full block by default or explicit `chunks: [...]`.
- Rule matching must not depend on object key order or runtime randomness.

### Debuggability

The extension should provide at least:

- Optional trace logging to stderr or a file via `PI_DUMMY_TRACE=1` / `PI_DUMMY_TRACE_FILE`.
- A visible provider/model name (`dummy/rulebot`).
- Clear error messages for no-match, ambiguous-match, invalid schema, unsupported action, and malformed tool call.
- Optional `details` in assistant error messages for test assertions.

## Product path comparison

### Path 1: Pi extension/package

Benefits:

- Uses documented `pi.registerProvider` and `streamSimple` APIs.
- Does not require Pi core changes or release cadence.
- Can live in this repository as a normal package.
- Easier iteration on rule DSL and test harness ergonomics.
- Aligns with Pi’s extension-first philosophy.

Costs:

- Users must load the extension explicitly or install/configure the package.
- Some ergonomics may be awkward if rule path/model selection cannot be expressed cleanly.
- If many extensions need it, duplicated setup commands may emerge.

### Path 2: Pi core PR

Potential forms:

1. Built-in `dummy` provider and `rulebot` model.
2. Core test-provider plugin contract.
3. CLI conveniences such as `--dummy-rules` or `--test-model <fixture>`.
4. Documentation and examples only.

Benefits:

- Easier out-of-the-box test invocation.
- Stable upstream contract for provider-level testing.
- Potentially useful for Pi’s own test suite.

Costs:

- Prematurely freezes a rule DSL.
- Adds core maintenance for a testing feature not needed by most users.
- Conflicts with Pi’s philosophy of keeping workflow features in extensions.

Recommended later core PR scope, if justified:

- Add a small, generic provider-test fixture runner or documentation.
- Improve provider selection/extension loading ergonomics for tests.
- Avoid embedding a broad rule DSL in core until it is mature.

## Rejected alternatives

### `models.json` plus local fake OpenAI-compatible server

Rejected as the primary path because it adds a server process and must emulate streaming/tool-call protocol details. Keep it as a compatibility test strategy for Pi’s OpenAI-compatible provider stack.

### SDK-only harness

Rejected as a full replacement because it does not test real CLI/TUI interaction. Keep it for fast unit/integration tests.

### Input/event interception extension

Rejected as primary because it can transform or handle prompts before the agent, bypassing provider-driven behavior. It can still support narrow command stubs.

### Immediate Pi core implementation

Rejected initially because the extension path is supported and lower-risk. Revisit only after fixture ergonomics are proven.
