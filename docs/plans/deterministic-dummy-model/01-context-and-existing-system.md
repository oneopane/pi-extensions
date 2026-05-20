# 01 — Context and Existing System

## Confirmed facts

### Pi is designed to be extended rather than forked

Pi’s README frames it as “a minimal terminal coding harness” that users adapt with TypeScript extensions, skills, prompt templates, themes, and packages. It explicitly says Pi “ships with powerful defaults but skips features like sub agents and plan mode” and expects users/packages to add workflow-specific features. This supports an extension-first dummy model.

### Extensions can register providers and models

`docs/extensions.md` documents `pi.registerProvider(name, config)` and `pi.unregisterProvider(name)`. `dist/core/extensions/types.d.ts` defines `ExtensionAPI.registerProvider(name: string, config: ProviderConfig): void` and `ProviderConfig` with `streamSimple`, `models`, `api`, `baseUrl`, `apiKey`, headers, OAuth, and model metadata.

Extension factories may be synchronous or asynchronous, and Pi waits for async factories before startup. Provider registrations during extension loading are queued and applied once the runner binds context, making provider/model availability compatible with normal startup and `--list-models`.

### Custom providers can implement a streaming API

`docs/custom-provider.md` describes `streamSimple(model, context, options)` and the `createAssistantMessageEventStream()` pattern from `@earendil-works/pi-ai`. A stream must push:

1. `start`
2. content events such as `text_start`, `text_delta`, `text_end`, `thinking_*`, `toolcall_*`
3. `done` or `error`

The concrete example at `examples/extensions/custom-provider-anthropic/index.ts` builds an `AssistantMessage`, pushes text/thinking/tool call events, updates usage, maps stop reasons, and registers the provider with `streamSimple`.

### Provider-level dummy behavior can exercise Pi’s normal agent/tool loop

A dummy provider implemented as `streamSimple` sits at the model-provider boundary. It receives Pi’s already-built `Context` with messages, system prompt, tools, and options, then returns the same assistant event stream shape as a real provider. If it emits a `toolCall` block and ends with `reason: "toolUse"`, Pi’s normal agent flow should execute tools and feed `toolResult` messages into the next provider turn.

This is a design inference supported by the provider event contract and custom-provider tool call examples; it should be verified by tests during implementation.

### Pi supports multiple automation-friendly modes

Pi supports interactive mode, print mode (`-p`/`--print`), JSON event-stream mode (`--mode json`), RPC mode (`--mode rpc`), and SDK embedding. Relevant docs:

- `README.md` “Modes” table: interactive, print, JSON, RPC.
- `docs/json.md`: JSON mode outputs session events as JSON lines.
- `docs/rpc.md`: RPC mode accepts JSONL commands and streams responses/events.
- `docs/sdk.md`: SDK exposes `createAgentSession()`, `DefaultResourceLoader`, in-memory sessions/settings, event subscriptions, and run-mode utilities.

### JSON/RPC events are suitable for automated tests

`docs/json.md` defines events including `agent_start`, `turn_start`, `message_start`, `message_update`, `message_end`, `tool_execution_start`, `tool_execution_update`, `tool_execution_end`, `turn_end`, and `agent_end`.

`docs/rpc.md` defines command/response framing and streams the same message/tool/agent events. It also documents an extension UI sub-protocol for RPC mode (`extension_ui_request` and `extension_ui_response`), which is useful for testing UI-requiring extensions without a terminal.

### SDK tests can load extensions programmatically

`docs/sdk.md` shows `DefaultResourceLoader({ additionalExtensionPaths, extensionFactories })`, `SessionManager.inMemory()`, `SettingsManager.inMemory()`, direct `session.subscribe(...)`, and custom model/tool/session setup. This enables fast, typed tests for dummy-model behavior without spawning the full CLI, while still reserving CLI/TUI tests for full integration coverage.

### `models.json` can configure local OpenAI-compatible fakes, but it is not the best primary path

`docs/models.md` supports custom providers/models through `~/.pi/agent/models.json`, including local OpenAI-compatible servers such as Ollama/LM Studio/vLLM. This could test provider compatibility, but a rule-based dummy model would need to run an HTTP server and emulate streaming/tool-call protocols. An extension can instead implement `streamSimple` directly in-process.

### Input interception is insufficient as the primary dummy model

`docs/extensions.md` documents `input` events as raw user-input interception before agent processing. They can transform or handle input, but a handled input bypasses the agent/provider loop. A dummy model should verify provider-driven message streaming, tool calls, tool results, sessions, and event streams, so it should live at the provider boundary.

## Local repository context

The current repository is a Pi package workspace:

- root `package.json` is private, has `keywords: ["pi-package"]`, and declares `workspaces: ["packages/*"]`.
- root `pi.extensions` points at existing packages such as `packages/improvement-kit/index.ts`, `packages/pam/index.ts`, `packages/prompt-workbench/index.ts`, and `packages/hunkdiff/pi-extension/index.ts`.
- package directories currently include `hunkdiff`, `improvement-kit`, `pam`, `prompt-workbench`, and `shared`.

This suggests an extension-first implementation can be added as a new workspace package, for example `packages/dummy-model/`, with docs and tests following existing package conventions.

## Constraints

- This RFC is documentation-only.
- The first implementation should not require Pi core changes.
- Rules must be deterministic and fixture-friendly.
- Test runs should avoid external network/API key dependencies.
- Interactive/TUI tests should launch real Pi where practical so behavior is not SDK-only.
- `pilotty` is assumed relevant for terminal tests, but exact APIs are not verified here and remain an open research item.
