# Evidence

| Claim | Evidence | Confidence |
|---|---|---|
| Repository uses a Bun/TypeScript monorepo for Pi extensions and support packages. | `AGENTS.md` repository purpose. | High |
| `packages/shared` must remain headless and generic. | `AGENTS.md` says shared has no command/tool registration and no dependency on extension packages; `packages/shared/AGENTS.md` says no extension registration and avoid Pi runtime side effects. | High |
| Prompt Workbench is the semantic home for prompt preparation/export. | `AGENTS.md` package map: Prompt Workbench prepares prompts/artifacts; `packages/prompt-workbench/AGENTS.md` says prompt preparation, refinement, artifact generation, preview/export. | High |
| Prompt Workbench must not submit generated prompts or invoke downstream tools/PAM. | `packages/prompt-workbench/AGENTS.md` hard boundary; `packages/prompt-workbench/README.md` strict preparation boundary. | High |
| Shared prompt context API exists under `packages/shared/src/prompt/context/`. | `packages/shared/src/prompt/context/index.ts` exports `types`, `file-slices`, `builder`, `renderer`, `manifests`, `pi-adapters`, `validation`. | High |
| Shared package exposes `@oneopane/shared/prompt/context`. | `packages/shared/package.json` export `"./prompt/context": "./src/prompt/context/index.ts"`. | High |
| Shared context schema is `prompt.contextBundle.v1`. | `PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION` in `packages/shared/src/prompt/context/types.ts`. | High |
| Shared source inputs support file slices, inline text, session snippets, and artifact refs. | `PromptContextSourceInput` in `packages/shared/src/prompt/context/types.ts`. | High |
| File slices use one-based inclusive ranges with validation/expansion/merge support. | `PromptLineRange` in `types.ts`; `validateLineRanges()`, `expandLineRanges()`, `mergeLineRanges()` in `packages/shared/src/prompt/context/file-slices.ts`. | High |
| Shared context bundle I/O is injected, not ambient. | `PromptContextFileServices` in `types.ts`; `buildPromptContextBundle()` in `builder.ts` accepts services and uses `readTextFile`, `statFile`, `resolvePath`, `readArtifact`. | High |
| Shared builder records budgets, omitted sources, truncations, stable hashes, and manifests. | `buildPromptContextBundle()` and `makeBundle()` in `packages/shared/src/prompt/context/builder.ts`. | High |
| Rendered context is marked as untrusted evidence. | `renderPromptContextBundleXml()` includes `trust="untrusted" semantics="evidence_not_instruction"`; `renderPromptContextBundleMarkdown()` emits a context comment with `semantics=evidence_not_instruction`; both in `packages/shared/src/prompt/context/renderer.ts`. | High |
| Shared context bundles compose with existing prompt materializer as artifact refs of type `context`. | `contextBundleToArtifactRef()` and `contextBundleToPromptFragment()` in `renderer.ts`; `PromptArtifactRefType` includes `"context"` in `packages/shared/src/prompt/artifacts.ts`. | High |
| Shared Pi adapter helpers are pure shape helpers. | `renderBundleForSessionPrompt()`, `toPiCustomMessage()`, `toPiUserMessageContent()`, `toAgentsFilesOverrideEntry()` in `packages/shared/src/prompt/context/pi-adapters.ts` only return strings/objects. | High |
| Prompt Workbench has existing core commands including `/prompt:export`. | Command registrations in `packages/prompt-workbench/index.ts`; listed in `packages/prompt-workbench/README.md`. | High |
| Prompt Workbench existing `/prompt:export` supports JSON artifact and handoff envelope exports. | `parseExportArgs()` and `runExport()` in `packages/prompt-workbench/index.ts`; `PromptWorkbenchExportFormat` in `packages/prompt-workbench/persistence.ts`. | High |
| Prompt Workbench persists compact artifact metadata as `custom` entries, not context-bearing messages. | `persistCompactPromptArtifactEntry()` in `packages/prompt-workbench/persistence.ts`; README explains `custom` entries are not LLM context. | High |
| Prompt Workbench currently has local context bundle logic. | `packages/prompt-workbench/context.ts`; `ContextSource` and `ContextBundle` in `packages/prompt-workbench/types.ts`. | High |
| Prompt Workbench recipes are data-driven and generated commands are already supported. | `packages/prompt-workbench/recipe-loader.ts`, `recipe-paths.ts`, `recipe-commands.ts`, `recipes-command.ts`; README recipe section. | High |
| Recipe generated commands require `prompt:` namespace by default and protect reserved commands. | `buildRecipeCommandMap()` in `packages/prompt-workbench/recipe-commands.ts`; `CORE_PROMPT_COMMANDS`. | High |
| Root package manifest loads Prompt Workbench and prompt templates from `./commands`. | `package.json` `pi.extensions` and `pi.prompts`. | High |
| Pi prompt templates are Markdown files whose filename becomes the slash command. | `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/prompt-templates.md`. | High |
| Pi prompt templates support frontmatter `description`, `argument-hint`, and `$ARGUMENTS`. | Pi docs `docs/prompt-templates.md`; repository example `commands/rfc-handoff.md`. | High |
| Pi extension commands are checked before prompt templates and can be registered with `pi.registerCommand()`. | Pi docs `docs/extensions.md`, Input Events and ExtensionAPI `pi.registerCommand()`. | High |
| `pi.sendUserMessage()` triggers a turn and should not be used by Prompt Workbench for generated prompts. | Pi docs `docs/extensions.md` `pi.sendUserMessage()`; Prompt Workbench hard boundary in `packages/prompt-workbench/AGENTS.md`. | High |
| Pi `custom` entries do not participate in LLM context, while `custom_message` entries do. | Pi docs `docs/session-format.md` `CustomEntry` and `CustomMessageEntry`. | High |
| Static Markdown and dynamic slash-command export are desired user-facing modes. | User request and confirmed decisions in this RFC prompt. | Medium-high |
| Dynamic rebuildable commands require extension behavior rather than plain Markdown prompt templates. | Pi prompt-template docs show static Markdown expansion only; no execution/rebuild hook in template format. | High |
| A new dedicated extension/package is possible but not recommended for v1. | Root `AGENTS.md` package roles and Prompt Workbench existing export/command infrastructure. | Medium |
