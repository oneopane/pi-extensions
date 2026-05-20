# Evidence

## Repository and output directory

- Current working directory and git root verified by `pwd` and `git rev-parse --show-toplevel`:
  - `/Users/oneopane/Documents/code/pi-extensions`
- `docs/plans/` exists.
- `docs/plans/deterministic-dummy-model/` did not exist in the initial directory listing and was created for this RFC.

## Pi extension support

### Extensions and loading

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`

Key evidence:

- Extensions are TypeScript modules.
- Extensions can register tools, commands, shortcuts, flags, event handlers, UI, renderers, and custom providers.
- Extension locations include `~/.pi/agent/extensions/`, `.pi/extensions/`, settings, and explicit `pi -e ./my-extension.ts`.
- Extension factories may be async and Pi waits for them before startup continues.
- CLI resource flags include `-e, --extension <source>` and `--no-extensions`.

Type evidence: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`

Important symbols:

- `export interface ExtensionAPI`
- `registerProvider(name: string, config: ProviderConfig): void`
- `unregisterProvider(name: string): void`
- `registerFlag(...)`, `getFlag(...)`
- `getAllTools(): ToolInfo[]`
- `setActiveTools(toolNames: string[]): void`

## Custom provider and stream support

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/custom-provider.md`

Key evidence:

- “Extensions can register custom model providers via `pi.registerProvider()`.”
- `ProviderConfig` includes `streamSimple?: (model, context, options) => AssistantMessageEventStream`.
- Stream pattern imports `createAssistantMessageEventStream` from `@earendil-works/pi-ai`.
- Stream event order is documented: `start`, content events, then `done` or `error`.
- Content events include `text_start`, `text_delta`, `text_end`, `thinking_start`, `thinking_delta`, `thinking_end`, `toolcall_start`, `toolcall_delta`, `toolcall_end`.
- Registration example includes `pi.registerProvider("my-provider", { ..., streamSimple: streamMyProvider })`.
- Context overflow behavior depends on assistant message `stopReason === "error"` and recognized `errorMessage` patterns.

Type evidence: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`

Important symbols:

- `export interface ProviderConfig`
- `streamSimple?: (model: Model<Api>, context: Context, options?: SimpleStreamOptions) => AssistantMessageEventStream`
- `export interface ProviderModelConfig`
- required model fields: `id`, `name`, `reasoning`, `input`, `cost`, `contextWindow`, `maxTokens`

Concrete example: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/custom-provider-anthropic/index.ts`

Key evidence:

- Imports `createAssistantMessageEventStream`, `AssistantMessage`, `AssistantMessageEventStream`, `Context`, `Model`, `SimpleStreamOptions`.
- Defines `streamCustomAnthropic(model, context, options)`.
- Initializes an `AssistantMessage` with `role: "assistant"`, `content: []`, `api`, `provider`, `model`, `usage`, `stopReason`, and `timestamp`.
- Pushes stream events for text, thinking, tool calls, done, and error.
- Registers provider with `pi.registerProvider("custom-anthropic", { ..., streamSimple: streamCustomAnthropic })`.

## Agent/tool/session events

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`

Key evidence:

- Lifecycle diagram shows prompt → input → before_agent_start → agent_start → message events → repeated turn loop → context → before_provider_request → provider response → tool execution events → turn_end → agent_end.
- Tool events include `tool_call` and `tool_result`.
- `tool_call` can block and mutate input.
- `tool_result` can modify result.
- `message_update` contains `assistantMessageEvent`.

Type evidence: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`

Important event interfaces:

- `ContextEvent`
- `BeforeProviderRequestEvent`
- `AgentStartEvent`, `AgentEndEvent`
- `TurnStartEvent`, `TurnEndEvent`
- `MessageStartEvent`, `MessageUpdateEvent`, `MessageEndEvent`
- `ToolExecutionStartEvent`, `ToolExecutionUpdateEvent`, `ToolExecutionEndEvent`
- `ToolCallEvent`, `ToolResultEvent`

## Mode support and automation

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/README.md`

Key evidence:

- Pi runs in “interactive, print or JSON, RPC for process integration, and an SDK for embedding.”
- CLI modes table includes default interactive, `-p/--print`, `--mode json`, `--mode rpc`.
- Resource options include `-e, --extension <source>` and `--no-extensions`.
- Model options include `--provider <name>` and `--model <pattern>`.
- Session option includes `--no-session`.

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/json.md`

Key evidence:

- JSON mode command: `pi --mode json "Your prompt"`.
- Outputs all session events as JSON lines.
- Events include agent lifecycle, turn lifecycle, message lifecycle, and tool execution.
- `message_update` includes `assistantMessageEvent`.

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`

Key evidence:

- RPC starts with `pi --mode rpc [options]`.
- Common options include `--provider`, `--model`, `--no-session`, `--session-dir`.
- Protocol is LF-delimited JSONL commands, responses, and events.
- `prompt` command accepts prompts and emits response after acceptance.
- Events include `agent_start`, `message_update`, `tool_execution_start`, etc.
- Extension UI protocol emits `extension_ui_request` and accepts `extension_ui_response`.

## SDK support

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`

Key evidence:

- `createAgentSession()` creates an `AgentSession`.
- `session.subscribe(listener)` receives events.
- `SessionManager.inMemory()` avoids persistence.
- `SettingsManager.inMemory(settings?)` supports in-memory settings.
- `DefaultResourceLoader` can load extensions with `additionalExtensionPaths` and `extensionFactories`.
- SDK run modes include `InteractiveMode`, `runPrintMode`, and `runRpcMode`.

Important symbols:

- `createAgentSession`
- `DefaultResourceLoader`
- `SessionManager.inMemory`
- `SettingsManager.inMemory`
- `AgentSession.prompt`
- `AgentSession.subscribe`

## models.json alternative

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/models.md`

Key evidence:

- Custom providers/models are configured through `~/.pi/agent/models.json`.
- Minimal local model example uses `baseUrl: "http://localhost:11434/v1"`, `api: "openai-completions"`, `apiKey: "ollama"`, and `models` entries.
- Supported APIs include `openai-completions`, `openai-responses`, `anthropic-messages`, and `google-generative-ai`.

Inference:

- A local fake OpenAI-compatible server is possible but heavier than an in-process `streamSimple` extension because it requires HTTP/process orchestration and protocol emulation.

## Relevant extension examples

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/provider-payload.ts`
  - Uses `before_provider_request` and `after_provider_response` to log payloads/responses.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/structured-output.ts`
  - Demonstrates a tool returning `terminate: true`, useful for deterministic structured-output flows.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/rpc-demo.ts`
  - Demonstrates RPC-compatible extension UI methods: select, confirm, input, editor, notify, setStatus, setWidget, setTitle, setEditorText.

## Local package evidence

Source: `/Users/oneopane/Documents/code/pi-extensions/package.json`

Key evidence:

- Root package name: `@oneopane/pi-extensions`.
- Private workspace with `workspaces: ["packages/*"]`.
- `keywords: ["pi-package"]`.
- `pi.extensions` currently references package extension entrypoints.
- Scripts are organized per package for typecheck and tests.

Directory evidence:

- Existing packages include `packages/hunkdiff`, `packages/improvement-kit`, `packages/pam`, `packages/prompt-workbench`, and `packages/shared`.
