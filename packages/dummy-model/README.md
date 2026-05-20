# Pi Dummy Model

Deterministic rule-based provider/model for Pi extension and command tests.

This package registers a Pi provider/model pair:

- provider: `dummy`
- model: `rulebot`
- API id: `dummy-rule-stream`

It runs through Pi's normal provider/agent/tool loop via `pi.registerProvider(..., { streamSimple })`, so tests can exercise model streaming, tool calls, tool results, sessions, JSON/RPC event streams, and the interactive TUI without external LLM APIs.

## Load the extension

The package is intentionally **not** auto-loaded from the repository root. Load it explicitly in tests:

```bash
pi --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy \
  --model rulebot \
  --no-session
```

Use `PI_DUMMY_RULES` to select a rule fixture:

```bash
PI_DUMMY_RULES=packages/dummy-model/test/fixtures/basic-text.rules.json \
pi --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy \
  --model rulebot \
  --no-session \
  --mode json \
  "hello"
```

If `PI_DUMMY_RULES` is unset, the extension looks for `.pi/dummy-model/rules.json` in the current working directory. If no rule file exists, it emits a fixed fallback response: `Dummy model response.`

## Rule file format

```json
{
  "version": 1,
  "rules": [
    {
      "id": "basic-text",
      "when": { "lastUserIncludes": "hello" },
      "respond": [
        { "text": "Hello from the deterministic dummy model." }
      ],
      "stopReason": "stop"
    }
  ]
}
```

Rules use first-match-wins semantics. If a rule file is configured and no rule matches, the provider emits a deterministic provider error with a context summary.

### Match predicates

Supported `when` fields:

- `callIndex`: number of prior assistant messages in context.
- `messageCount`: total number of context messages.
- `lastUserIncludes`: substring match against the latest user text.
- `lastUserRegex`: regular expression match against the latest user text.
- `lastAssistantIncludes`: substring match against latest assistant text/thinking.
- `lastToolResult.toolName`: exact latest tool-result tool name.
- `lastToolResult.textIncludes`: substring match against latest tool-result text.
- `lastToolResult.textRegex`: regular expression match against latest tool-result text.

For multi-turn tool loops, use `callIndex` or another state-like predicate to prevent an earlier user-matching rule from matching again after tool results.

### Response actions

Supported `respond` actions:

```json
{ "text": "final assistant text" }
```

```json
{ "text": "chunked text", "chunks": ["chunked", " ", "text"] }
```

```json
{ "thinking": "deterministic thinking" }
```

```json
{ "toolCall": { "name": "read", "arguments": { "path": "package.json" } } }
```

```json
{ "error": { "message": "scripted provider failure" } }
```

```json
{ "delayMs": 50 }
```

Tool-call ids default to stable ids such as `dummy_call_0001`. If any tool call is emitted and no explicit `stopReason` is set, the provider uses `toolUse`.

## Multi-turn tool example

```json
{
  "version": 1,
  "rules": [
    {
      "id": "read-package",
      "when": { "callIndex": 0, "lastUserIncludes": "read package" },
      "respond": [
        { "toolCall": { "name": "read", "arguments": { "path": "package.json" } } }
      ]
    },
    {
      "id": "after-read-package",
      "when": { "callIndex": 1, "lastToolResult": { "toolName": "read", "textIncludes": "name" } },
      "respond": [
        { "thinking": "Observed the read result." },
        { "text": "I read package.json deterministically." }
      ],
      "stopReason": "stop"
    }
  ]
}
```

## JSON mode smoke

```bash
PI_DUMMY_RULES=packages/dummy-model/test/fixtures/basic-text.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy --model rulebot \
  "hello"
```

## RPC mode smoke

```bash
PI_DUMMY_RULES=packages/dummy-model/test/fixtures/basic-text.rules.json \
pi --mode rpc --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy --model rulebot
```

Then send a JSONL prompt on stdin:

```json
{"id":"prompt-1","type":"prompt","message":"hello"}
```

## SDK usage pattern

Load the extension through `DefaultResourceLoader`, create a session, then select `dummy/rulebot` from the supplied `ModelRegistry` after `createAgentSession()` registers extension providers:

```ts
const loader = new DefaultResourceLoader({
  cwd,
  agentDir,
  additionalExtensionPaths: ["/path/to/packages/dummy-model/index.ts"],
});
await loader.reload();

const { session } = await createAgentSession({
  cwd,
  agentDir,
  resourceLoader: loader,
  sessionManager: SessionManager.inMemory(cwd),
  settingsManager: SettingsManager.inMemory({ compaction: { enabled: false } }),
  authStorage,
  modelRegistry,
});

await session.setModel(modelRegistry.find("dummy", "rulebot")!);
await session.prompt("hello");
```

See `test/sdk-integration.test.ts` for complete examples.

## Tests

Default package tests do not require a global `pi` binary:

```bash
bun run test:dummy-model
bun run typecheck:dummy-model
```

CLI smoke tests require `pi` on `PATH` and are opt-in:

```bash
bun run test:dummy-model:cli
```

Pilotty TUI smoke requires `pilotty` and `pi` on `PATH`:

```bash
bash scripts/dummy-model-pilotty-smoke.sh
```

## Diagnostics

Set `PI_DUMMY_TRACE=1` or `PI_DUMMY_TRACE=true` to log selected rules and context summaries to stderr.
