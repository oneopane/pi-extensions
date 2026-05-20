# 03 — File-Level Change Plan

This is an implementation plan, not an implementation. Paths under `packages/` are proposed for the extension-first path and should not be created until implementation is explicitly requested.

## Existing relevant files

### Pi documentation and examples

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
  - Documents extension lifecycle, `pi.registerProvider`, event hooks, tools, commands, flags, UI, `getAllTools`, `setActiveTools`, mode behavior, and examples.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/custom-provider.md`
  - Documents `streamSimple`, event stream shapes, `createAssistantMessageEventStream`, provider/model config, context overflow behavior, and provider testing guidance.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
  - Documents `createAgentSession`, `DefaultResourceLoader`, in-memory session/settings, extension loading, event subscriptions, and run modes.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/models.md`
  - Documents `models.json`, custom providers/models, supported APIs, and local OpenAI-compatible models.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/json.md`
  - Documents JSON event stream mode.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`
  - Documents RPC command protocol, streamed events, and extension UI sub-protocol.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/custom-provider-anthropic/index.ts`
  - Concrete `streamSimple` provider extension example.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/provider-payload.ts`
  - Example for inspecting provider payloads via events.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/structured-output.ts`
  - Example of terminating tool results, useful for deterministic structured test flows.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/rpc-demo.ts`
  - Example extension intentionally exercising RPC extension UI methods.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`
  - Type contracts for `ExtensionAPI`, `ProviderConfig`, `ProviderModelConfig`, events, commands, tools, and contexts.

### Local repository files

- `package.json`
  - Workspace root, private Pi package, `workspaces: ["packages/*"]`, current `pi.extensions`, and test/typecheck scripts.
- `packages/shared/`
  - Shared local utilities. Use only if dummy-model needs cross-package helpers; avoid coupling initially.
- `packages/*/package.json`, `packages/*/index.ts`, `packages/*/README.md`
  - Existing package layout examples.
- `test/` and package `test/` directories
  - Existing test convention reference.

## Extension-first proposed files

### New package

```text
packages/dummy-model/
  package.json
  index.ts
  README.md
  tsconfig.json
  src/
    provider.ts
    rules.ts
    schema.ts
    matcher.ts
    stream.ts
    config.ts
    diagnostics.ts
  test/
    matcher.test.ts
    stream.test.ts
    sdk-integration.test.ts
    rpc-json-smoke.test.ts
    fixtures/
      basic-text.rules.json
      tool-read.rules.json
      errors.rules.json
```

### Root changes likely required

- `package.json`
  - Add workspace scripts:
    - `typecheck:dummy-model`
    - `typecheck:test:dummy-model`
    - `test:dummy-model`
  - Add `./packages/dummy-model/index.ts` to `pi.extensions` only if the package should be loaded by default from this repository. For test-only use, prefer explicit `-e ./packages/dummy-model/index.ts` and do not auto-load globally.

### Documentation additions likely required

- `packages/dummy-model/README.md`
  - Usage examples for CLI, JSON, RPC, SDK, and TUI/pilotty.
  - Rule schema documentation.
  - Debugging/tracing guidance.
- Optional future docs under `docs/` only after implementation stabilizes.

## Suggested module responsibilities

- `index.ts`
  - Extension entrypoint.
  - Reads configuration.
  - Registers provider/model.
  - Optionally registers diagnostic command(s), e.g. `/dummy-status`.

- `src/config.ts`
  - Resolve rule file path from environment/flags/conventions.
  - Load text from disk.
  - Decide strict/no-match behavior.

- `src/schema.ts`
  - Runtime validation for rule files.
  - Export TypeScript types derived from schema where possible.

- `src/rules.ts`
  - Parse and normalize rule fixtures.
  - Validate ids, unique ids, action constraints, stop reasons.

- `src/matcher.ts`
  - Convert Pi `Context` into a small deterministic matching view.
  - Apply match predicates.
  - Return first match or structured no-match/ambiguous-match errors.

- `src/stream.ts`
  - Convert selected response actions into `AssistantMessageEventStream` events.
  - Handle text/thinking/toolcall/error/done events.
  - Apply deterministic chunks/delays.
  - Respect `SimpleStreamOptions.signal`.

- `src/provider.ts`
  - `streamDummyRules(model, context, options)`.
  - Builds output `AssistantMessage` and delegates to matcher/streamer.

- `src/diagnostics.ts`
  - Trace logging and redacted context summaries.

## Possible Pi core PR files

Exact paths depend on Pi source layout in `pi-mono`; do not modify from this repository. Based on docs references, likely areas would include:

- provider/model registry code for built-in provider registration.
- CLI option parsing if adding `--dummy-rules` or dedicated test-model flags.
- docs under Pi core:
  - `docs/custom-provider.md`
  - `docs/extensions.md`
  - `docs/sdk.md`
  - possibly new `docs/testing.md`.
- provider tests under Pi’s `packages/ai/test/` or coding-agent integration tests.

Recommended core PR scope after extension validation:

1. Documentation: “Testing Pi extensions with a dummy provider.”
2. Tiny ergonomic hooks if repeatedly needed.
3. Avoid shipping the full rule DSL in core unless Pi maintainers explicitly want it.

## File-level constraints

- Do not change non-documentation files until implementation is requested.
- Keep rule DSL and provider implementation in a dedicated package to avoid coupling to existing extension packages.
- Avoid adding `packages/shared` dependencies unless there is a clear reuse benefit.
- Keep fixtures small and deterministic.
