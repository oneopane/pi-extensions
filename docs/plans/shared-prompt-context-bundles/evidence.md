# Evidence

## Repository constraints

- `AGENTS.md`: `shared` is a headless cross-extension utility package; no command/tool registration; no dependency on extension packages.
- `packages/shared/AGENTS.md`: keep APIs generic and avoid Pi runtime side effects at import time.
- `TESTING.md`: shared utility minimum validation is targeted/shared tests plus `typecheck:shared`.

## Pi docs

- `docs/pi-docs/sdk.md`: `AgentSession.prompt(text, options?)` and `PromptOptions` with `images?: ImageContent[]`.
- `docs/pi-docs/sdk.md`: `DefaultResourceLoader.agentsFilesOverride` can add virtual context files.
- `docs/pi-docs/extensions.md`: `before_agent_start` can inject a persistent message or modify system prompt.
- `docs/pi-docs/extensions.md`: `context` can modify messages before each LLM call.
- `docs/pi-docs/extensions.md`: `pi.sendMessage()` injects custom messages; `pi.sendUserMessage()` sends actual user messages.
- `docs/pi-docs/extensions.md`: `ctx.getContextUsage()` exposes context usage.
- `docs/pi-docs/session-format.md`: `CustomMessageEntry` participates in LLM context; `CustomEntry` does not.
- `docs/pi-docs/session-format.md`: `buildSessionContext()` walks the active branch and handles compaction/branch/custom-message entries.
- `docs/pi-docs/compaction.md`: Pi uses structured summaries, file tracking, token thresholds, truncation, and details metadata as precedent for budgeted context.
- `docs/pi-docs/usage.md`: CLI `@files` and editor `@` references include files in messages; exact line range behavior was not documented in reviewed text.

## Shared prompt code

- `packages/shared/src/prompt/artifacts.ts`: `PromptArtifactRefType` includes `"context"`; `PromptArtifactRef` supports content, hashes, sizes, path/URI/title, trust, and maxBytes.
- `packages/shared/src/prompt/fragments.ts`: `PromptArtifactFragment` supports artifact refs with `include?: "metadata" | "content"`.
- `packages/shared/src/prompt/materializer.ts`: `materializePrompt()` renders fragments, resolves artifact content through `PromptRenderServices.readArtifact`, applies byte budgets, records diagnostics, and returns a `PromptRenderManifest`.
- `packages/shared/src/prompt/manifest.ts`: `PromptRenderManifest` records artifact refs, truncations, diagnostics, output bytes, and output hash.
- `packages/shared/src/prompt/hash.ts`: `byteTruncate()` preserves UTF-8 boundaries; `sha256Hex()` and `stableHash()` support deterministic hashes.
- `packages/shared/src/prompt/index.ts`: barrel export pattern.

## Prompt Workbench precedent

- `packages/prompt-workbench/context.ts`: local context bundle builder with budgeted sources, omitted records, trust labels, and XML-like rendering.
- `packages/prompt-workbench/types.ts`: `ContextBundle` schema `prompt-workbench.contextBundle.v1` with source records, omitted sources, trust, total budget, rendered chars.

## Confidence levels

- High: shared must remain headless.
- High: existing materializer can support context via artifact refs.
- High: Pi custom messages participate in LLM context.
- Medium: per-task research evidence should default to custom/user message context rather than system/startup context; this is an architectural inference from docs and safety boundaries.
- Medium: CLI `@files` is insufficient for exact line-range bundles; reviewed usage docs do not show line-range support.
