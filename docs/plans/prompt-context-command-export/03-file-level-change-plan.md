# 03 — File-level change plan

This is a future implementation plan only. The RFC package does not modify source files.

## Summary

Most implementation work should be in `packages/prompt-workbench`. `packages/shared` should be consumed through its existing `@oneopane/shared/prompt/context` API and should not receive Pi runtime behavior.

## Existing files to reuse

| Path | Current role | Planned use |
|---|---|---|
| `packages/shared/src/prompt/context/index.ts` | Shared context barrel | Import shared context APIs from Prompt Workbench. |
| `packages/shared/src/prompt/context/types.ts` | Bundle/source/build/render contracts | Use `PromptContextSourceInput`, `PromptContextBuildOptions`, render options, manifests. |
| `packages/shared/src/prompt/context/builder.ts` | Bundle builder/resolver | Use `buildPromptContextBundle()` or `createPromptContextBundle()`. |
| `packages/shared/src/prompt/context/renderer.ts` | XML/Markdown rendering and artifact composition | Use `renderPromptContextBundleMarkdown()`, `renderPromptContextBundleXml()`, `contextBundleToArtifactRef()`. |
| `packages/shared/src/prompt/context/manifests.ts` | Manifest helper | Use `contextBundleManifest()` in export metadata. |
| `packages/shared/src/prompt/context/validation.ts` | Source validation/sanitization | Validate dynamic command specs before persisting/loading. |
| `packages/shared/src/prompt/context/pi-adapters.ts` | Pure Pi-shaped helpers | Use only if helpful for message/status shapes; do not treat as runtime orchestration. |
| `packages/prompt-workbench/index.ts` | Command registration and core command handlers | Extend `/prompt:export`; load/register dynamic context command specs. |
| `packages/prompt-workbench/persistence.ts` | Existing export and compact manifest helpers | Reuse write helpers; add Markdown/command export helpers or delegate to new module. |
| `packages/prompt-workbench/types.ts` | Workbench state/types | Add references to new export metadata if needed; avoid disruptive local context migration in first pass. |
| `packages/prompt-workbench/context.ts` | Local session-tail/manual context builder | Adapt existing context sources to shared export sources; do not duplicate new renderer logic. |
| `packages/prompt-workbench/state.ts` | Latest workbench state | Continue using `getLatestWorkbenchState()` for export source. |
| `packages/prompt-workbench/recipe-paths.ts` | Search path model | Mirror pattern for context command specs. |
| `packages/prompt-workbench/recipe-loader.ts` | Data file loading/diagnostics pattern | Mirror loader structure for context command specs. |
| `packages/prompt-workbench/recipe-commands.ts` | Generated command map/collision pattern | Mirror or share helper concepts for dynamic command registration. |
| `packages/prompt-workbench/recipes-command.ts` | Doctor/reload/import/completions pattern | Extend or parallel for context command doctor/reload. |
| `commands/rfc-handoff.md` | Existing static prompt-template example | Use as command Markdown format precedent. |
| `package.json` | Root Pi manifest | No change required for static `commands/*.md` because `pi.prompts` already includes `./commands`. |

## New Prompt Workbench files

Recommended additions:

| New path | Purpose |
|---|---|
| `packages/prompt-workbench/context-export-types.ts` | Prompt Workbench-owned `prompt.contextCommandExport.v1` schema, export options, diagnostics, privacy modes. |
| `packages/prompt-workbench/context-export-sources.ts` | Convert latest `WorkbenchState` and Workbench `ContextSource` values to shared `PromptContextSourceInput[]`; create injected file/artifact services. |
| `packages/prompt-workbench/context-export-renderer.ts` | Render standalone Markdown prompt artifacts and `commands/<slug>.md` prompt-template files. |
| `packages/prompt-workbench/context-export-paths.ts` | Resolve default paths, safe slugs, overwrite/collision policies, public/private scope destinations. |
| `packages/prompt-workbench/context-command-loader.ts` | Load dynamic `*.context-command.json` specs from search dirs with diagnostics and provenance. |
| `packages/prompt-workbench/context-command-paths.ts` | Search path resolver for dynamic command specs, modeled after `recipe-paths.ts`. |
| `packages/prompt-workbench/context-command-commands.ts` | Build/register generated dynamic command map; detect reserved/duplicate/invalid names. |
| `packages/prompt-workbench/context-command-runner.ts` | Handler for generated dynamic commands: rebuild context, render preview/insert/copy output, no auto-submit. |
| `packages/prompt-workbench/context-export-command.ts` | Parse `/prompt:export` flags for new formats and orchestrate export operations. |

Implementation may combine small modules if review prefers fewer files, but keep loader/renderer/source-adapter responsibilities separate enough for focused tests.

## Existing Prompt Workbench files to update

### `packages/prompt-workbench/index.ts`

Expected changes:

- Import new export parser/orchestrator.
- Extend `PromptWorkbenchExportFormat` handling without breaking existing `artifact-json` and `handoff-envelope-json` behavior.
- Load dynamic context command specs during extension startup, similar to `loadPromptRecipes(process.cwd())`.
- Register dynamic context commands after core commands and recipe commands, or in a clearly documented order.
- Extend `/prompt:export` argument completions with new formats/flags.
- Optionally extend `/prompt:recipes doctor` or add `/prompt:exports doctor` style diagnostics. Prefer a dedicated subcommand only if `/prompt:export` becomes too overloaded.

Constraints:

- Keep `ctx.waitForIdle()` for command handlers that inspect current state or session context.
- Keep export status messages inert: `triggerTurn: false`.
- Do not call `pi.sendUserMessage()` with generated prompts.

### `packages/prompt-workbench/persistence.ts`

Expected changes:

- Either add new export format names to `PromptWorkbenchExportFormat` or define a separate context-export format type in a new module to avoid overloading existing JSON-only helpers.
- Reuse `writePromptWorkbenchExport()` where possible.
- Add default filename helpers for Markdown/command/spec exports if not placed in a new path module.
- Optionally add compact export event manifests as `custom` entries.

Do not store full raw prompt/context in compact session entries by default.

### `packages/prompt-workbench/types.ts`

Expected changes:

- Prefer minimal changes.
- If useful, add optional fields to `WorkbenchState` for shared export bundle refs/manifests, but do not replace the local `ContextBundle` in the first implementation.
- Longer-term migration from `prompt-workbench.contextBundle.v1` to shared `prompt.contextBundle.v1` can be a separate plan.

### `packages/prompt-workbench/context.ts`

Expected changes:

- No required v1 source changes if adaptation happens in `context-export-sources.ts`.
- Optional later change: add helper to expose session tail/last assistant/manual snippet as shared source inputs.

### `packages/prompt-workbench/README.md`

Expected changes:

- Document new `/prompt:export` formats and examples.
- Explain static vs dynamic export modes.
- Explain generated command locations and reload requirements.
- Reaffirm the preparation boundary and privacy defaults.

## Tests to add/update

| Test file | Purpose |
|---|---|
| `packages/prompt-workbench/test/context-export-sources.test.ts` | Workbench source to shared source adaptation; privacy defaults; session sources are snapshot-only. |
| `packages/prompt-workbench/test/context-export-renderer.test.ts` | Standalone Markdown and command Markdown rendering; frontmatter; `$ARGUMENTS` placement; evidence marker. |
| `packages/prompt-workbench/test/context-export-paths.test.ts` | Slug safety, default paths, overwrite/collision behavior. |
| `packages/prompt-workbench/test/context-command-loader.test.ts` | Load valid/invalid dynamic specs; diagnostics; provenance; search precedence. |
| `packages/prompt-workbench/test/context-command-commands.test.ts` | Generated command map; reserved/duplicate/namespace diagnostics; registration. |
| `packages/prompt-workbench/test/context-command-runner.test.ts` | Rebuilds shared bundle from injected fake files; no `sendUserMessage`; non-UI output is inert. |
| `packages/prompt-workbench/test/extension-registration.test.ts` | Update core/generated command expectations when dynamic specs are present. |
| `packages/prompt-workbench/test/wave3-product.test.ts` | Extend export tests for Markdown/command/spec outputs if this remains the product-surface test file. |

Shared tests should not need modification unless implementation uncovers a shared API gap.

## Documentation files to update during implementation

| Path | Planned update |
|---|---|
| `packages/prompt-workbench/README.md` | User-facing command/export docs. |
| `packages/shared/README.md` | Only if new shared helper behavior is added; otherwise no change. |
| `docs/plans/prompt-context-command-export/*` | Mark decisions/status as implementation proceeds, if desired. |

## Future generated output paths

These paths are not created by this RFC but should be supported by the future feature:

| Path pattern | Kind | Notes |
|---|---|---|
| `docs/prompts/<slug>.md` | Static Markdown prompt artifact | Commit-friendly default. |
| `commands/<slug>.md` | Static Pi prompt-template command | Already discovered by root `package.json`. |
| `.pi/prompt-workbench/context-commands/<slug>.context-command.json` | Private dynamic spec | Good default for local/private commands; likely not committed. |
| `docs/prompts/<slug>.context-command.json` | Public dynamic spec | Commit-friendly if loader is configured to include it. |
| `commands/<slug>.context-command.json` | Public dynamic spec near static commands | Only if loader explicitly supports non-template companion files. |

## Files that should not be changed for v1

| Path/area | Reason |
|---|---|
| `packages/shared/src/prompt/context/*` | Already provides required headless primitives; avoid expanding scope unless a concrete missing primitive appears. |
| `packages/pam/` | PAM owns durable orchestration/execution; this feature is prompt preparation/export only. |
| `packages/improvement-kit/` | Generic feedback/proposals are not needed for prompt command export v1. |
| `packages/hunkdiff/` | Hunk live-review context capture is a possible future source, not v1. |
| `packages/dummy-model/` | Testing support only; no runtime feature changes. |
| root `package.json` | Static command export uses existing `pi.prompts: ["./commands"]`; no manifest change expected. |

## Dependency implications

- No new runtime dependency should be required for core export logic.
- Existing `@oneopane/shared` workspace dependency in `packages/prompt-workbench/package.json` is sufficient.
- YAML parsing is already used for recipes, but the recommended dynamic context command spec can be JSON-only in v1 to minimize parsing complexity.

## Review boundaries

Each implementation slice should be independently reviewable:

1. Types/schema and validation only.
2. Source adaptation and shared bundle building only.
3. Static Markdown rendering only.
4. Static command file rendering only.
5. Dynamic spec loader only.
6. Dynamic command registration only.
7. Dynamic command runtime preview/insert behavior only.
8. `/prompt:export` integration and docs.
