# 01 — Context and existing system

## Objective context

Users sometimes create or curate high-value prompt/context material during an active Pi session. After the material is useful, they want to preserve it, edit it, share it, commit it, and later reuse it as either:

- a standalone Markdown prompt artifact, or
- a Pi slash command they can run separately.

This RFC designs that workflow layer. It intentionally builds on the shared prompt context bundle API added under `packages/shared/src/prompt/context/` and does not revisit that implementation broadly.

## Repository constraints and package boundaries

Confirmed package responsibilities:

- `AGENTS.md` defines `packages/shared` as headless cross-extension utilities and says it must not register commands/tools or depend on extension packages.
- `packages/shared/AGENTS.md` repeats that shared APIs must stay generic and avoid Pi runtime side effects at import time.
- `packages/prompt-workbench/AGENTS.md` defines Prompt Workbench as prompt preparation, refinement, artifact generation, preview/export, and says it must not submit prompts or invoke downstream tools/PAM.
- Root `package.json` loads `packages/prompt-workbench/index.ts` as an extension and configures Pi prompt templates from `./commands` through `pi.prompts`.

Implication: command/export orchestration belongs in Prompt Workbench or a new extension, not in shared. The lowest-risk semantic home is Prompt Workbench because it already prepares prompt artifacts, exports inert envelopes, generates recipe commands, and has UI preview/export surfaces.

## Shared prompt context bundle API

The new shared API is exported from `packages/shared/src/prompt/context/index.ts` and through the `@oneopane/shared/prompt/context` package subpath in `packages/shared/package.json`.

Relevant public symbols include:

- `createPromptContextBundle`
- `PromptContextBundleBuilder`
- `buildPromptContextBundle`
- `resolvePromptContextSources`
- `renderPromptContextBundle`
- `renderPromptContextBundleXml`
- `renderPromptContextBundleMarkdown`
- `contextBundleToArtifactRef`
- `contextBundleToPromptFragment`
- `contextBundleManifest`
- `renderBundleForSessionPrompt`
- `toPiCustomMessage`
- `toPiUserMessageContent`
- `toAgentsFilesOverrideEntry`
- `validatePromptContextSources`
- `sanitizePromptContextSources`
- `PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION`

Core contracts from `packages/shared/src/prompt/context/types.ts`:

- Schema version is `prompt.contextBundle.v1`.
- Source inputs include `file-slice`, `inline-text`, `session-snippet`, and `artifact-ref` via `PromptContextSourceInput`.
- File slices use one-based inclusive `PromptLineRange` values.
- Build options include root, budget, render options, metadata, and generated timestamp.
- File/artifact I/O is injected through `PromptContextFileServices`, especially `readTextFile`, `statFile`, `resolvePath`, and `readArtifact`.
- Resolved bundles carry source records, omitted source records, budget results, diagnostics, provenance, render view, and manifest.

Important behavior from implementation:

- `packages/shared/src/prompt/context/file-slices.ts` validates ranges, expands context lines, merges ranges, renders line-numbered excerpts, computes excerpt hashes, and enforces root/path safety through `normalizeAllowedPath()`.
- `packages/shared/src/prompt/context/builder.ts` sorts sources by priority/insertion order, applies per-source/global byte budgets, records omissions/truncations, computes stable input/options hashes, and resolves file/artifact sources only through injected services.
- `packages/shared/src/prompt/context/renderer.ts` renders XML-like and Markdown evidence. Both mark content as untrusted evidence; XML includes `semantics="evidence_not_instruction"`, and Markdown includes the same marker in a comment.
- `packages/shared/src/prompt/context/pi-adapters.ts` only returns plain data shapes. It does not call `session.prompt()`, `pi.sendMessage()`, `pi.sendUserMessage()`, or mutate Pi state.

## Existing Prompt Workbench flows

Prompt Workbench is already the closest workflow surface.

### Commands

`packages/prompt-workbench/index.ts` registers these core extension commands:

- `/prompt:improve`
- `/prompt:workbench`
- `/prompt:refine`
- `/prompt:recipes`
- `/prompt:export`
- `/prompt:feedback`

It also registers generated recipe commands through `registerRecipeCommands()` from `packages/prompt-workbench/recipe-commands.ts`.

### State and artifacts

`packages/prompt-workbench/types.ts` defines `WorkbenchState` with:

- `rawCapture`
- `contextSources`
- `currentDraft`
- `parsedOutput`
- `promptArtifact`
- `targetProfileId`
- `contextBundle`
- `generationManifest`
- `correctionNotes`

`packages/prompt-workbench/state.ts` keeps an in-memory latest state through `getLatestWorkbenchState()` and `setLatestWorkbenchState()`.

A successful generation in `packages/prompt-workbench/index.ts` normalizes a shared `PromptArtifact`, stores it as `state.promptArtifact`, persists a compact manifest, and shows a preview. Existing code intentionally avoids automatic downstream execution.

### Current export behavior

`packages/prompt-workbench/persistence.ts` defines:

- `PromptWorkbenchExportFormat = "artifact-json" | "handoff-envelope-json"`
- `createPreparedPromptHandoffEnvelope()`
- `exportPromptArtifactJson()`
- `writePromptWorkbenchExport()`
- compact artifact manifest persistence through Pi `custom` entries

`/prompt:export` currently exports only JSON formats. It can include raw capture and context excerpts when explicitly requested. It uses `pi.sendMessage(..., { triggerTurn: false })` to display export information without triggering a turn.

This is a strong precedent: new Markdown/command exports should remain explicit, non-executing export actions.

### Current local context bundle precedent

Prompt Workbench has a local context implementation in `packages/prompt-workbench/context.ts` and local types in `packages/prompt-workbench/types.ts`:

- `ContextSource` supports `session-tail`, `last-assistant-message`, and `manual-snippet`.
- `ContextBundle` uses schema `prompt-workbench.contextBundle.v1`.
- `buildContextBundle()` reads current session entries from `ExtensionCommandContext` and applies a character budget.
- `renderContextBundleXml()` renders XML-like evidence with `semantics="evidence_not_instruction"`.

This should be treated as an existing compatibility path. New export code should use the shared context bundle API for new durable exports and should adapt old Workbench context data rather than duplicating renderer/range/budget logic.

## Existing recipe/generated command model

Prompt Workbench already has a data-driven command registration model:

- `packages/shared/src/prompt/recipe-types.ts` defines `PromptRecipe` and `RecipeCommandSpec`.
- `packages/prompt-workbench/recipe-loader.ts` loads JSON/YAML recipe files from configurable search directories.
- `packages/prompt-workbench/recipe-paths.ts` defines recipe search order and environment overrides.
- `packages/prompt-workbench/recipe-commands.ts` builds a generated command map, rejects reserved core command names, requires the `prompt:` namespace by default, and registers generated commands.
- `packages/prompt-workbench/recipes-command.ts` exposes doctor/reload/import behavior and command completions.

This architecture is directly reusable for dynamic prompt/context command exports: use data-only spec files, loader diagnostics, command collision checks, generated command maps, and explicit reload behavior.

## Pi prompt template format and slash-command behavior

Pi documentation in `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/prompt-templates.md` confirms:

- Prompt templates are Markdown snippets invoked as slash commands.
- The filename without `.md` becomes the command name.
- Frontmatter supports `description` and `argument-hint`.
- Templates support `$1`, `$2`, `$@`, `$ARGUMENTS`, and slicing forms.
- Template discovery in prompt directories is non-recursive.

The root package manifest in `package.json` configures:

```text
pi.prompts = ["./commands"]
```

The repository currently has `commands/rfc-handoff.md`, which uses frontmatter plus `$ARGUMENTS`. This confirms `commands/` is the project-level static slash-command location.

## Pi extension command/runtime behavior

Pi documentation in `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` confirms:

- Extensions register slash commands with `pi.registerCommand()`.
- Extension commands are checked before prompt templates.
- `ExtensionCommandContext.waitForIdle()` is available to command handlers.
- `ctx.ui` supports editor/preview-style interactions in interactive/RPC mode.
- `pi.sendMessage()` can display custom messages with `triggerTurn: false`.
- `pi.sendUserMessage()` sends an actual user message and triggers a turn; Prompt Workbench should not use it for generated prompts.
- `pi.getCommands()` reports extension, prompt-template, and skill commands with canonical `sourceInfo` provenance.

Pi session-format documentation confirms:

- `custom` entries are extension state and do not participate in LLM context.
- `custom_message` entries do participate in LLM context.

Prompt Workbench already follows this by persisting compact artifact manifests as `custom` entries.

## Current command directory format

`commands/rfc-handoff.md` demonstrates the static command file format used in this repo:

- YAML frontmatter with `description` and `argument-hint`.
- Markdown body that becomes the expanded prompt.
- `$ARGUMENTS` placeholder for user-supplied invocation text.

This should be the template for generated static prompt commands.

## Confirmed facts vs assumptions

### Confirmed facts

- Shared context bundles are implemented under `packages/shared/src/prompt/context/`.
- Shared context bundles render untrusted evidence and use `semantics="evidence_not_instruction"`.
- Shared context bundle I/O is service-injected.
- Prompt Workbench currently owns prompt preparation/export and must not submit generated prompts.
- Static Pi prompt templates can live under `commands/` because root `package.json` lists `./commands` in `pi.prompts`.
- Prompt Workbench already has data-driven generated recipe commands and command collision diagnostics.

### Assumptions

- Users want exported Markdown in committed, human-editable project paths by default, not only hidden `.pi` state.
- Static command files are acceptable for direct `/name` command ergonomics.
- Dynamic rebuildable commands should be Prompt Workbench-managed extension commands because plain Pi Markdown templates cannot execute code to rebuild file slices.
- Session-derived context is often sensitive and should default to static snapshot opt-in or hashes-only metadata rather than dynamic replay.

### Gaps to resolve during implementation

- Whether dynamic generated command names should default to `/prompt:<slug>` or allow direct `/slug` with stronger collision controls.
- Whether the first implementation should include UI selection/collision forms or only flags plus safe defaults.
- Whether exported command specs should be public project files by default or private `.pi` project files by default.
