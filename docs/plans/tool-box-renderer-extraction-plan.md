# Tool-box renderer extraction inventory

Baseline inventory for implementing `docs/plans/improvement-kit-shared-toolbox-renderer-migration-plan.md`.

## Scope inspected

- `agent/extensions/pam/src/ui/renderers.ts`
- `agent/extensions/pam/src/ui/components.ts`
- `agent/extensions/pam/test/renderers.test.ts`
- `agent/extensions/pam/src/registerUi.ts`
- `agent/extensions/pam/src/ui/commandMetadata.ts`
- `agent/extensions/improvement-kit/package.json`
- `agent/extensions/improvement-kit/src/**`
- Pi docs:
  - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`
  - `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`

## Current PAM renderer responsibilities

`agent/extensions/pam/src/ui/renderers.ts` currently combines several layers:

1. Message renderers
   - `projectionMessageRenderer()` for `pam-object-projection` custom messages.
   - `pamStatusMessageRenderer()` for `pam-status-snapshot` custom messages.
2. Generic display helpers
   - text component wrappers: `pamTextBlock()`.
   - ANSI-unaware value formatting: `safeJson()`, `oneLine()`, `compactValue()`, `valueSize()`, `previewLines()`, `compactArgValue()`, `expandedArgLines()`, `tableCell()`.
   - generic shape traversal: `asRecord()`, `firstContentText()`, `findScalar()`, `findObject()`, `findArray()`.
   - priority ordering and duration formatting: `entriesByPriority()`, `formatDuration()`.
   - status normalization/glyph/theme defaults: `normalizedResultStatus()`, `statusGlyph()`, `statusThemeToken()`.
   - display mode singleton state: `get/set/cycle/listPamToolDisplayMode()`.
   - generic debug diagnostics: `appendDebugSections()`.
3. PAM styling and narrow-line behavior
   - `style()`, `bold()` are generic theme adapters.
   - `pamStyledLine()` is partly generic line styling, but currently has PAM command/ref regexes.
   - `pamNarrowLines()` is generic narrow splitting for middot/table-like lines.
4. PAM adapter/profile logic
   - tool family/profile selection: `PamToolFamily`, `toolFamilyFor()`, `pamToolProfile()`, `familyBadge()`.
   - PAM field collection: `collectPamFields()`.
   - PAM refs and command suggestions: `manifestInfo()`, `sessionInfo()`, `expandedRefLines()`, `expandedInspectLines()`.
   - PAM outcome/usage/budget/timing/activity sections.
   - PAM profile-specific sections for background invocations, agent lists, typed runs, parallel runs, record insight, status, audit, copy-friendly summaries.
5. Renderer factory/public API
   - `pamToolCallRenderer()` and `pamToolResultRenderer()` implement the full render pipeline.
   - `pamToolRenderers()` exposes Pi `renderCall`/`renderResult` slots.
   - Public exports must remain stable for `registerUi.ts` and tests.

## Current PAM component responsibilities

`agent/extensions/pam/src/ui/components.ts` currently includes:

- Duplicate `PiComponent` shape.
- ANSI-unaware `truncateLine()`.
- Basic `textBlock()`.
- Keyboard helpers (`isEscape`, `isEnter`, `isTab`, `isUp`, `isDown`).
- `SimpleMenu` used by inspector/menu tests and UI surfaces.

Only the component shape, truncation, and simple text block are part of the tool-box extraction. Keyboard helpers and `SimpleMenu` should stay in PAM unless a separate shared-menu extraction is requested.

## Tests and integration points

`agent/extensions/pam/test/renderers.test.ts` covers:

- message renderers;
- compact/expanded calls and results;
- curated PAM sections;
- status normalization/glyphs;
- background lifecycle command suggestions;
- governance/record insight rendering;
- agent list tables;
- narrow width and semantic styling;
- typed runs, parallel runs, previews, activity filters;
- display modes (`compact`, `expanded`, `debug`, `audit`, `copy-friendly`, `answer-only`);
- tool family badges;
- `SimpleMenu` keyboard behavior.

`agent/extensions/pam/src/registerUi.ts` imports and uses renderer exports for message renderers and `/pam ui` mode/activity commands. It must keep working after internals move.

`agent/extensions/pam/src/ui/commandMetadata.ts` documents `/pam ui mode <normal|compact|expanded|debug|audit|copy-friendly|answer-only>` and activity filters; command behavior should remain unchanged.

## Improvement Kit baseline

`agent/extensions/improvement-kit` currently has no shared `src/ui/toolBox` module. Its `src/ui` directory contains proposal/schema form UI helpers, and `src/tools/renderers.ts` only contains `feedbackRecordSummary()`.

`agent/extensions/improvement-kit/package.json` currently depends on:

- `@earendil-works/pi-coding-agent`: `0.74.1`
- `typebox`: `^1.1.24`

It does not yet declare `@earendil-works/pi-tui` directly, so the migration should add `@earendil-works/pi-tui`: `0.74.1` to match PAM/Pi.

## Generic helpers to extract to Improvement Kit

- Pi-compatible component type references via `@earendil-works/pi-tui` `Component`.
- ANSI/display-width-safe line block:
  - replacement for `pamTextBlock()`/`textBlock()` using `truncateToWidth()`, `visibleWidth()`, and `wrapTextWithAnsi()`.
  - configurable `styleLine` and `splitNarrowLine` hooks.
- Generic narrow splitting (` · ` and table-cell splitting), without PAM naming.
- Theme adapters: `style()` and `bold()` as optional helper functions.
- Value formatting and bounded previews:
  - `safeJson`, `oneLine`, `compactValue`, `valueSize`, `previewLines`, `compactArgValue`, `expandedArgLines`, `tableCell`, `entriesByPriority`, `formatDuration`.
- Shape extraction:
  - `asRecord`, `firstContentText`, `findScalar`, `findObject`, `findArray`, configurable `collectFields()`.
- Per-extension mode store:
  - `createModeStore({ modes, defaultMode })` and `standardModes` convenience list.
- Section abstraction:
  - `ToolBoxSection`, providers, builder, appender adapter, rendering helpers.
- Generic status defaults:
  - `normalizeToolBoxStatus()`, `defaultStatusGlyph()`, `defaultStatusThemeToken()`.
- Generic call/result renderer factory:
  - compact and expanded call rendering;
  - mode-driven result rendering;
  - profile hooks for summary/status/sections/debug/audit/copy/answer-only;
  - no hardcoded PAM field names.
- Generic debug provider:
  - render context flags, result/details keys, optional activity counts via caller-supplied classifier.
- Interactive roadmap types only:
  - `ToolBoxAction`, `ToolBoxInteractiveOptions`, etc.

## PAM-specific helpers to keep in PAM adapter modules

- Tool family mapping and badges for PAM tools.
- PAM profile creation from tool name/label.
- PAM field key lists (`runId`, `invocationId`, `manifestId`, etc.).
- Manifest/session/ref extraction and formatting.
- PAM command suggestions (`pam_run_show`, `/pam manifest`, `pam_artifact`, etc.).
- PAM activity classification/filtering.
- PAM-specific section providers:
  - background spawn/status;
  - `pam_record_insight`;
  - `pam_status`;
  - `pam_agents`/`pam_list_agents`;
  - `pam_run_typed`;
  - `pam_run_parallel`;
  - default outcome/refs/timing/usage/budget/activity/inspect sections;
  - audit sections and copy-friendly invocation summaries.
- Public PAM display mode/activity filter exports and `/pam ui` command wiring.
- `SimpleMenu` and keyboard helpers in `src/ui/components.ts`.

## Pi-provided replacements and API constraints

From Pi TUI docs:

- Use `Component` from `@earendil-works/pi-tui` rather than maintaining a duplicate type for tool-box rendering.
- Every `Component.render(width)` line must not exceed `width`.
- Use `visibleWidth()`, `truncateToWidth()`, and `wrapTextWithAnsi()` for ANSI/display-width-safe rendering.
- TUI resets styles at the end of each line, so multi-line styled content must reapply styles per line or use `wrapTextWithAnsi()`.
- Components must implement `invalidate()`; cache by width only when safe.
- Custom renderers return `Component` from `renderCall(args, theme, context)` and `renderResult(result, options, theme, context)`.
- Render context can include `toolCallId`, `executionStarted`, `argsComplete`, `isPartial`, `expanded`, `isError`, `state`, and `lastComponent`.
- Keep default tool views compact; support expansion for details.

From Pi extension docs:

- Custom tools can define `renderCall`/`renderResult`; if omitted or thrown, Pi falls back to default rendering.
- `renderShell: "self"` is optional and should only be used when a tool owns the full shell.
- For this migration, the shared renderer should continue returning normal boxed-slot components, not a self-shell.

## Migration notes

- Preserve PAM public exports while delegating internals to `toolBox.createRenderers()`.
- Prefer semantic assertions in tests where ANSI-safe width changes alter exact truncation.
- Keep the shared package generic: providers and profiles should model extension hooks, not PAM concepts.
- Update `../improvement-kit` exports as namespace-only: `export * as toolBox from "./src/ui/toolBox"`.
