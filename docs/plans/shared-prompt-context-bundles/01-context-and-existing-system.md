# 01 — Context and existing system

## Confirmed facts

### Repository and package constraints

- `AGENTS.md` says `packages/shared` is for headless reusable utilities, must not register commands/tools, and must not depend on extension packages.
- `packages/shared/AGENTS.md` reiterates: no extension registration, generic APIs, no Pi runtime side effects at import time.
- `TESTING.md` recommends cheapest deterministic proof first, package-local iteration, `bun run test:shared`, and `bun run typecheck:shared` for shared utilities.

### Pi prompt and context integration points

- `docs/pi-docs/sdk.md` defines `AgentSession.prompt(text, options?)`; `PromptOptions` includes `images?: ImageContent[]`, but no arbitrary structured file-range context parameter.
- `docs/pi-docs/sdk.md` documents `DefaultResourceLoader.agentsFilesOverride`, which can add virtual context files such as `{ path, content }` before session creation.
- `docs/pi-docs/extensions.md` documents `before_agent_start`, where extensions can inject a persistent custom message or modify the system prompt.
- `docs/pi-docs/extensions.md` documents `context`, fired before each LLM call with a deep copy of messages that handlers can modify.
- `docs/pi-docs/extensions.md` documents `pi.sendMessage()` for custom messages and `pi.sendUserMessage()` for actual user messages.
- `docs/pi-docs/extensions.md` documents `ctx.getContextUsage()` for current/estimated context usage.
- `docs/pi-docs/session-format.md` states `CustomMessageEntry` participates in LLM context, while `CustomEntry` does not.
- `docs/pi-docs/session-format.md` states `SessionManager.buildSessionContext()` walks the current branch and converts `CustomMessageEntry`, branch summaries, and compactions into LLM context.
- `docs/pi-docs/usage.md` documents CLI `@files` and interactive `@` references, but only as whole-file prompt inclusion in observed docs.

### Existing shared prompt substrate

Relevant files:

- `packages/shared/src/prompt/artifacts.ts`
- `packages/shared/src/prompt/fragments.ts`
- `packages/shared/src/prompt/materializer.ts`
- `packages/shared/src/prompt/manifest.ts`
- `packages/shared/src/prompt/types.ts`
- `packages/shared/src/prompt/diagnostics.ts`
- `packages/shared/src/prompt/hash.ts`
- `packages/shared/src/prompt/index.ts`

Important existing symbols/contracts:

- `PromptArtifactRef` has `type`, `id`, `path`, `uri`, `title`, `mimeType`, `sha256`, `sizeBytes`, `trust`, `content`, and `maxBytes`.
- `PromptArtifactRefType` already includes `"inline" | "file" | "session" | "artifact" | "context"`.
- `PromptArtifactTrust` already models `"trusted" | "untrusted"`.
- `PromptArtifactFragment` renders `PromptArtifactRef` as metadata or content.
- `PromptRenderServices.readArtifact(ref, maxBytes?)` lets the materializer resolve external artifacts without hard-coding I/O.
- `materializePrompt()` returns `{ text, diagnostics, manifest }` and already records artifact refs, truncations, byte budgets, and output hashes.
- `PromptRenderManifest` records `schemaVersion`, `rendererVersion`, `inputHash`, `optionsHash`, `outputSha256`, `outputBytes`, `artifactRefs`, `truncations`, and diagnostics.
- `sha256Hex`, `stableHash`, `byteLength`, and `byteTruncate` provide deterministic hashing and UTF-8-safe truncation.
- `packages/shared/src/prompt/index.ts` uses simple barrel exports.

### Existing local context bundle in Prompt Workbench

`packages/prompt-workbench/context.ts` and `packages/prompt-workbench/types.ts` define a local, workbench-specific bundle:

- `ContextSource` includes `session-tail`, `last-assistant-message`, and `manual-snippet`.
- `ContextBundle` has schema version `prompt-workbench.contextBundle.v1`, `trust: "untrusted"`, total/rendered char budgets, source records, and omitted source records.
- `renderContextBundleXml()` renders XML-like `<context_sources trust="untrusted" semantics="evidence_not_instruction">` blocks.
- The implementation uses character budgets and Prompt Workbench-specific `ExtensionCommandContext`, session-tail builders, and option semantics.

This is evidence of a useful pattern, but should not be copied wholesale into shared. The shared design should extract generic source-record, trust, budget, and rendering ideas while leaving workbench policies in `packages/prompt-workbench/`.

## Inferred conclusions

- Per-task research evidence should usually be added as user/custom-message context, not startup/system context files. Reason: file-range evidence is task-local and untrusted, while context files/system prompts are longer-lived and instruction-like.
- `agentsFilesOverride` remains useful for SDK callers that intentionally want startup/project context, but it should be an adapter option, not the default.
- CLI `@files` is insufficient as the primary solution because it is whole-file oriented and lacks reusable provenance, exact ranges, budgets, omissions, and structured manifests.

## Existing-system gaps

1. No first-class shared object for a bundle of exact file ranges and artifacts.
2. No reusable range normalization or line-slice extraction helper in shared prompt APIs.
3. No standardized bundle manifest for omitted/truncated context sources.
4. No adapter that maps a rendered bundle to `session.prompt()`, `pi.sendMessage()`, or `agentsFilesOverride` safely.
5. Prompt Workbench has a local context bundle, but other extensions cannot reuse it without importing package-specific semantics.

## Constraints for this RFC

- Do not implement commands/tools in shared.
- Do not create authoritative session state.
- Avoid extension-package dependencies.
- Avoid import-time runtime side effects.
- Prefer deterministic pure functions and injectable services.
- Design for SDK callers and extensions, not only the Pi TUI.
