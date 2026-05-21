# 06 — Prompt Workbench decomposition report

## Executive summary

Current Prompt Workbench is already partly decomposed: the durable prompt schemas, recipe validation/rendering, target profiles, and context-bundle machinery in `packages/shared/src/prompt/**` are headless and close to daemon-ready. The `packages/prompt-workbench` package, however, is still an extension-shaped vertical slice: command registration, Pi command context access, Pi-TUI overlays, direct model streaming, process/env path discovery, file exports, and Pi JSONL custom-entry persistence are all coordinated through `index.ts` and a module-global `WorkbenchState`.

Recommended split:

```text
prompt-workbench-core
  Shared schemas, recipes, artifacts, target profiles, context-source plans,
  validation, deterministic rendering, compiler prompt builders.

prompt-workbench-service
  Daemon-side workspace service: recipe/spec discovery, preparation jobs,
  generation jobs, artifact persistence, export writers, dynamic command registry,
  graph links to workspaces/sessions/runs.

prompt-workbench-session-adapter
  Thin optional per-session commands/tools backed by daemon APIs. No durable state.
  Human slash-command compatibility only at first; LLM-visible tools should be read-only
  or explicitly inert.

OpenTUI/Solid workbench frontend
  Native client UI for capture, recipes, context, preview, artifact inspector,
  exports, command palette, and explicit insert/copy/link actions.
```

The most important architectural change is to stop treating a selected Pi session as the owner of Prompt Workbench state. The daemon/workbench should own artifacts and generation jobs as workspace resources. Pi sessions can be context sources, targets for explicit insertion, or linked consumers of artifacts, but should not be the persistence substrate.

## 1. Module decomposition map

### Already headless / mostly ready for `prompt-workbench-core`

| Current module | Proposed home | Notes |
|---|---|---|
| `packages/shared/src/prompt/artifacts.ts` | `prompt-workbench-core` or shared `prompt-core` | Core artifact draft/artifact schemas, lint, rendering. Already headless. |
| `packages/shared/src/prompt/target-profiles.ts` | core | Inert target-profile metadata and compatibility checks. Keep inert; do not add adapters. |
| `packages/shared/src/prompt/recipe-types.ts`, `recipe-parser.ts`, `recipe-renderer.ts` | core | Recipe contracts, validation, primitive rendering. Already the strongest extraction point. |
| `packages/shared/src/prompt/context/**` | core | Context source/bundle schemas, file-slice resolution, rendering, manifests. Good daemon primitive. |
| `packages/shared/src/prompt/hash.ts`, `manifest.ts`, `diagnostics.ts`, `assets.ts`, `materializer.ts`, primitives | core | Reusable deterministic substrate. |
| `packages/prompt-workbench/options.ts`, `validation.ts`, `parser.ts`, `manifest.ts`, `prompt-builder.ts`, `artifact-flow.ts`, `refinement-patch.ts`, `recipe-adapter.ts`, `state.ts` | core after cleanup | These are mostly pure. Remove module-global latest state from `state.ts`; represent state as explicit records. |
| `packages/prompt-workbench/conversation.ts` | core or service helper | Pure extraction from session entries, but daemon should define canonical event/message snapshots. |
| `packages/prompt-workbench/core-recipes.ts` | core seed data or recipe pack | Keep as data, not extension built-in behavior. |

### Service-oriented modules

| Current module | Proposed home | Notes |
|---|---|---|
| `recipe-loader.ts`, `recipe-paths.ts`, `recipe-file-parser.ts` | `prompt-workbench-service` with core parser dependency | Discovery is workspace/user config behavior, not core schema. |
| `context-command-loader.ts`, `context-command-paths.ts`, `context-command-commands.ts`, `context-command-runner.ts` | service + adapter | Specs are service data; running a context command should be a daemon preview operation. Per-session registration becomes adapter compatibility. |
| `context-export-*` modules | service | Export path resolution, source adaptation, Markdown/Pi-command/spec writing are daemon workspace APIs. Core can keep schemas/renderers. |
| `persistence.ts` | service rewrite | Keep envelope/manifest types, but replace Pi JSONL custom entries as primary storage with daemon artifact store + graph links. Pi custom entry can remain a compatibility mirror. |
| `feedback.ts` | service | Outcome events should attach to artifacts and downstream session links. |
| `model.ts` | service generation engine | Direct `@earendil-works/pi-ai` streaming belongs in daemon-managed job execution, not extension command handler. |
| `target-snapshot.ts` | service/session adapter boundary | Snapshot selected session capabilities through daemon runtime metadata. |

### Session/extension adapter modules

| Current module | Proposed home | Notes |
|---|---|---|
| `index.ts` | replace with thin adapter package | Today it mixes registration, orchestration, generation, export, UI, and state. Rebuild as command/tool shim over daemon API. |
| `capture.ts`, `context.ts` | split | Capture from editor/session is adapter/frontend behavior; context bundle construction is service/core. |
| `editor-actions.ts` | frontend/session controller | `setEditorText`/clipboard are UI/controller actions, not service logic. |
| `recipe-commands.ts`, `recipes-command.ts` | adapter + service | Service owns command specs and diagnostics. Adapter registers slash commands if needed. |

### Frontend-only modules

| Current module | Proposed home | Notes |
|---|---|---|
| `ui/overlay-components.ts` | rewrite in OpenTUI/Solid | Pi-TUI component model should not be carried forward. Preserve interaction semantics, not implementation. |
| `ui/preview-overlay.ts`, `ui/workbench-overlay.ts`, `ui/context-picker.ts`, `ui/options-panel.ts`, `ui/section-picker.ts`, `ui/template-picker.ts`, `ui/common.ts`, `ui/context-presets.ts` | OpenTUI/Solid frontend | Convert to view-models and Solid components. Keep pure helpers where useful. |

## 2. Proposed service API

Use daemon HTTP for request/response and WebSocket/SSE for job updates. Names are illustrative.

### Recipes and command specs

```text
GET  /workspaces/:workspaceId/prompt-workbench/recipes
POST /workspaces/:workspaceId/prompt-workbench/recipes/import
POST /workspaces/:workspaceId/prompt-workbench/recipes/reload
GET  /workspaces/:workspaceId/prompt-workbench/context-commands
POST /workspaces/:workspaceId/prompt-workbench/context-commands/export
POST /workspaces/:workspaceId/prompt-workbench/context-commands/:id/run-preview
```

Returns should include provenance, diagnostics, command collisions, target defaults, and generated command specs.

### Workbench preparations

```text
POST /workspaces/:workspaceId/prompt-workbench/preparations
GET  /workspaces/:workspaceId/prompt-workbench/preparations/:prepId
PATCH /workspaces/:workspaceId/prompt-workbench/preparations/:prepId
POST /workspaces/:workspaceId/prompt-workbench/preparations/:prepId/context/resolve
```

A preparation contains raw capture refs, selected recipe, options, context-source plan, correction notes, target profile, and linked session/source metadata. It should not require an active selected Pi session.

### Generation jobs

```text
POST /workspaces/:workspaceId/prompt-workbench/preparations/:prepId/generate
POST /workspaces/:workspaceId/prompt-workbench/artifacts/:artifactId/refine
GET  /workspaces/:workspaceId/prompt-workbench/jobs/:jobId
WS   /workspaces/:workspaceId/prompt-workbench/jobs/:jobId/events
POST /workspaces/:workspaceId/prompt-workbench/jobs/:jobId/cancel
```

Events should include `status`, streaming preview, structured-output diagnostics, manifest updates, final artifact ID, and errors.

### Artifacts and exports

```text
GET  /workspaces/:workspaceId/prompt-workbench/artifacts
GET  /workspaces/:workspaceId/prompt-workbench/artifacts/:artifactId
POST /workspaces/:workspaceId/prompt-workbench/artifacts/:artifactId/approve
POST /workspaces/:workspaceId/prompt-workbench/artifacts/:artifactId/export
POST /workspaces/:workspaceId/prompt-workbench/artifacts/:artifactId/feedback
POST /sessions/:sessionId/prompt-workbench/insert-artifact
```

`insert-artifact` is explicitly a controller action against a session/editor buffer. It must not submit a user turn.

## 3. Proposed frontend UI surfaces

OpenTUI/Solid should replace Pi extension overlays with first-class workbench panels:

- **Preparation panel:** raw capture editor, source selector, recipe selector, option groups, revision notes.
- **Context panel:** session tail/last assistant/manual snippets/file slices/artifact refs; budget and trust/privacy indicators.
- **Generation panel:** active job status, streaming preview, abort/regenerate/refine controls.
- **Preview panel:** final rendered prompt first, with explicit `Insert`, `Copy`, `Export`, and `Link to session` actions.
- **Artifact inspector:** objective, deliverable, acceptance criteria, verification, assumptions, ambiguities, open questions, lint, target compatibility, provenance, context claims.
- **Export flow:** artifact JSON, handoff envelope, prompt Markdown, static Pi command Markdown, dynamic context command spec.
- **Command palette integration:** daemon-discovered Prompt Workbench commands/specs without requiring `/reload` inside every Pi runtime.

Frontend-only responsibilities include keyboard layout, multi-panel responsive behavior, copy-to-clipboard, editor insertion UX, and artifact detail presentation.

## 4. Session adapter/tool needs

Keep the adapter deliberately thin:

- Register compatibility slash commands such as `/prompt:workbench`, `/prompt:improve`, `/prompt:refine`, `/prompt:export`, `/prompt:recipes`, plus generated recipe/context commands if the selected session supports slash commands.
- Commands call daemon APIs and open workbench UI or emit inert preview messages.
- Adapter state is limited to request IDs and session links; no durable artifact state.
- Avoid LLM-visible tools for generation in v0. If tools are added later, make them read-only/inert by default, e.g. `prompt_workbench_list_artifacts` and `prompt_workbench_get_artifact`. Any tool that creates or exports artifacts must require explicit user/controller approval.

The current hard boundary — never call `sendUserMessage` with generated prompts — should remain. In the daemon design this becomes an API invariant: artifact insertion can populate an editor buffer or create a preview message, but cannot start a model turn.

## 5. Artifact/storage graph links

Store Prompt Workbench data in daemon metadata, not primarily in Pi JSONL. Suggested nodes:

```text
Workspace
Recipe / RecipePack / ContextCommandSpec
Capture
ContextSourcePlan
ContextBundle
Preparation
GenerationJob
PromptArtifact
Export
FeedbackEvent
Session
SessionEntry / SessionSnapshot
```

Suggested edges:

- `Preparation uses Recipe`
- `Preparation captures Capture`
- `Preparation resolves ContextBundle`
- `ContextBundle includes ContextSourceRecord`
- `GenerationJob produces PromptArtifact`
- `PromptArtifact renderedFor TargetProfile`
- `PromptArtifact exportedAs Export`
- `PromptArtifact insertedInto Session` or `previewedIn Session`
- `PromptArtifact derivedFrom PromptArtifact` for refinement
- `FeedbackEvent about PromptArtifact`, optionally linked to a downstream session/run

Keep content-addressed hashes already used today (`rawCaptureSha256`, `contextBundleSha256`, `generationManifestSha256`, `finalPromptSha256`), but make graph IDs first-class. Pi custom entries can be written as compact backlink manifests for compatibility, not as the source of truth.

## 6. Risks from current extension architecture

1. **`index.ts` is the wrong boundary.** It orchestrates command registration, UI, model calls, exports, persistence, and dynamic commands in one extension entry point.
2. **Module-global state is not daemon-safe.** `getLatestWorkbenchState()`/`setLatestWorkbenchState()` cannot model multiple frontends, sessions, jobs, or workspaces.
3. **Pi command context coupling is pervasive at the edges.** `ExtensionCommandContext`, `ctx.ui`, `ctx.sessionManager`, `ctx.modelRegistry`, and `pi.sendMessage` shape current flows.
4. **Current UI is Pi-TUI-specific.** `ctx.ui.custom()` and `@earendil-works/pi-tui` components should be rewritten, not wrapped, for the new Solid workbench.
5. **Dynamic commands depend on extension reload semantics.** Daemon command specs should update the command palette/adapter registry without forcing every session to `/reload`.
6. **Direct model streaming bypasses daemon job accounting.** `model.ts` should become a daemon job runner with cancellation, auth, event logs, and capability profiles.
7. **File export code assumes local process authority.** Daemon service must enforce workspace roots, collision policy, privacy policy, and audit logs.
8. **Session-tail context extraction assumes Pi JSONL shape.** In a daemon, session events and snapshots need a canonical adapter layer.

## 7. Recommended extraction/rewrite plan

1. **Promote core contracts first.** Move or re-export artifact flow, parser, prompt builder, options, validation, recipe adapter, and refinement patch behind `prompt-workbench-core`. Remove global state.
2. **Create service state model.** Define `Preparation`, `GenerationJob`, `ArtifactRecord`, `ExportRecord`, and graph link schemas. Back them with daemon metadata storage.
3. **Port generation to service job runner.** Reuse compiler prompt and structured-output extraction, but run as daemon jobs with WS events and cancellation.
4. **Port recipe/context discovery.** Make recipe packs and context command specs daemon workspace resources with diagnostics and hot reload.
5. **Port exports.** Keep existing renderers/path policies where possible; run through service APIs.
6. **Build OpenTUI/Solid frontend view-models.** Do not reuse Pi-TUI overlays except as behavioral references and test fixtures.
7. **Add a compatibility session adapter.** Implement current slash commands as API shims. Preserve inert preview/export semantics.
8. **Deprecate extension-owned persistence.** Continue writing compact Pi custom entries only as optional breadcrumbs.

## 8. Critique of assumptions

- **A daemon does not automatically simplify Prompt Workbench.** It exposes hidden product decisions: artifact lifecycle, approval semantics, multi-client races, and privacy controls must become explicit.
- **“Prompt Workbench service” should not become PAM-lite.** It prepares prompts and artifacts; it should not schedule downstream execution or manage task runs.
- **Generation inside the main chat session is a bad fit.** It pollutes the transcript and ties artifact creation to session lifecycle. Prefer a separate daemon generation job using daemon model/auth services. A scratch daemon-owned compiler session is acceptable only if uniform event logging is required, and it must be linked as a job, not as user chat context.
- **Dynamic slash commands are not the best primary UX in a workbench.** They are useful compatibility shims, but the native frontend should expose recipes/specs in panels and palettes.
- **Third-party extension compatibility should remain a non-goal here.** Prompt Workbench should be redesigned as daemon-native rather than preserving `ctx.ui.custom()` internals.
- **Privacy is under-specified.** Current defaults avoid raw capture persistence, but daemon storage makes retention, redaction, export inclusion, and session-derived context policy more visible and more important.
