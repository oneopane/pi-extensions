# 02 — Proposed architecture

## Design goals

- Preserve useful prompt/context material from active work as durable artifacts.
- Reuse `@oneopane/shared/prompt/context` for context bundle resolution, rendering, safety, budgets, hashes, and manifests.
- Support both exact static snapshots and rebuildable dynamic source recipes.
- Make static command export align with Pi prompt-template conventions under `commands/`.
- Keep dynamic command behavior inside Prompt Workbench, where command registration and UI orchestration are already allowed.
- Keep `packages/shared` headless and free of Pi runtime side effects.
- Preserve Prompt Workbench's strict preparation boundary: no automatic downstream `sendUserMessage`, no tool/PAM invocation, no implicit execution.
- Use deterministic tests and dummy/fake Pi harnesses instead of real LLMs.

## Recommendation

Implement this as a new Prompt Workbench export surface layered on the shared prompt context bundle API.

The first implementation should extend `/prompt:export` with Markdown/command-oriented formats while preserving existing JSON formats:

- existing: `artifact-json`, `handoff-envelope-json`
- new static formats: `prompt-markdown`, `pi-command-markdown`
- new dynamic format: `context-command-spec`
- optional convenience format: `prompt-export-package` that writes both Markdown and command/spec files in one operation

The implementation may internally use narrower names, but the user-facing model should expose:

- `--mode static` for exact snapshots
- `--mode dynamic` for rebuildable source specs
- `--output` for explicit file/directory output
- `--command-name` for generated slash command names
- `--title` / `--description` for frontmatter and artifact headings
- `--include-session-context` and `--include-sensitive-context` as explicit opt-ins

## Export product model

### Static Markdown prompt artifact

Default path: `docs/prompts/<slug>.md`.

Purpose:

- Human-editable, reviewable, shareable, and commit-friendly prompt artifact.
- Preserves exact prompt/context snapshot from the time of export.
- Includes enough manifest/provenance metadata to audit what was exported.

Content model:

- YAML frontmatter with schema/export metadata.
- Human title/description.
- The prepared prompt text from `state.promptArtifact.renderedPrompt.text` when available, else `state.currentDraft`.
- Rendered shared context bundle in Markdown format, clearly marked as untrusted evidence.
- Omitted/truncated source summary.
- Provenance section with artifact id/hash, context bundle output hash, source manifest refs, exported-at timestamp, and privacy flags.

### Static Pi prompt-template command

Default path: `commands/<slug>.md`.

Purpose:

- Direct Pi slash command ergonomics using the documented Markdown prompt-template format.
- Best for stable prompts where the exported static snapshot is intended to be sent as-is when invoked.

Content model:

- Frontmatter with `description` and `argument-hint`.
- A short generated header explaining origin and snapshot nature.
- The prepared prompt text.
- A dedicated runtime arguments section using `$ARGUMENTS`, outside the context evidence block.
- Optional static context evidence rendered by `renderPromptContextBundleMarkdown()` or XML rendered inside Markdown fences.
- A safety note that context is evidence, not instructions.

Important constraint: static prompt templates cannot execute code. They cannot rebuild file slices by themselves. If the user needs current-file context, use dynamic command export.

### Dynamic Prompt Workbench context command spec

Recommended default path for private project scope: `.pi/prompt-workbench/context-commands/<slug>.context-command.json`.

Recommended public/commit-friendly path: `docs/prompts/<slug>.context-command.json` or `commands/<slug>.context-command.json`, with loader search paths making the choice explicit.

Purpose:

- Store enough data to rebuild shared context bundles later from current files.
- Register generated Prompt Workbench extension commands on startup/reload.
- Keep dynamic behavior data-only and auditable.

Content model:

- Schema: `prompt.contextCommandExport.v1`.
- Asset type: `prompt-context-command-export`.
- Stable id/slug/title/description.
- Generated extension command name, defaulting to `prompt:<slug>`.
- Prompt body source:
  - static prepared prompt text, or
  - reference to a saved Markdown artifact, or
  - future reference to a `PromptArtifact` export.
- Context rebuild recipe:
  - `PromptContextSourceInput[]` source specs.
  - `PromptContextBuildOptions` subset: root mode, budget, renderer, metadata.
  - render format for command use.
- Privacy and source policy metadata.
- Provenance from the export event: exported-at, exporter version, original artifact ids/hashes, original bundle manifest/hash if a snapshot was also built.

The dynamic command handler should rebuild the bundle with `buildPromptContextBundle()` and injected file/artifact services rooted at `ctx.cwd`, then render a prepared prompt preview. It should not call `sendUserMessage` automatically.

## Proposed schemas, conceptually

This RFC intentionally avoids implementing code, but future implementation should introduce a Prompt Workbench-owned data contract equivalent to the following conceptual fields:

| Field | Purpose |
|---|---|
| `schemaVersion` | `prompt.contextCommandExport.v1` |
| `assetType` | `prompt-context-command-export` |
| `id` | stable slug/id |
| `command.name` | generated extension command, default `prompt:<id>` |
| `command.description` | autocomplete/doctor text |
| `prompt.text` | prepared prompt text or command body prefix |
| `prompt.argumentInsertion` | where `$ARGUMENTS`/runtime args are inserted for static command templates |
| `context.mode` | `static`, `dynamic`, or `static-with-dynamic-source-recipe` |
| `context.sources` | shared `PromptContextSourceInput[]` for dynamic rebuild |
| `context.buildOptions` | shared build options subset |
| `context.renderOptions` | shared render options subset |
| `snapshot.bundleManifest` | optional shared manifest for static exports |
| `snapshot.renderedContextSha256` | static rendered context hash |
| `privacy` | whether raw capture, session snippets, sensitive sources, or only hashes are included |
| `provenance` | artifact id/hash, source state, export timestamp, package versions |

The schema belongs to Prompt Workbench, not shared, because it describes command/export orchestration and Pi behavior.

## End-to-end flows

### Flow A: static Markdown export

```mermaid
flowchart TD
  A[User has latest Prompt Workbench state] --> B[/prompt:export --format prompt-markdown]
  B --> C[Resolve latest PromptArtifact/currentDraft]
  C --> D[Adapt context sources to shared PromptContextSourceInput]
  D --> E[buildPromptContextBundle with injected services]
  E --> F[renderPromptContextBundleMarkdown]
  F --> G[Render standalone Markdown artifact]
  G --> H[write docs/prompts/name.md]
  H --> I[send inert export status message triggerTurn=false]
```

### Flow B: static Pi prompt-template export

```mermaid
flowchart TD
  A[User requests command export] --> B[/prompt:export --format pi-command-markdown --command-name name]
  B --> C[Build static snapshot bundle]
  C --> D[Render commands/name.md frontmatter]
  D --> E[Place prompt text, args section, evidence block]
  E --> F[Check path and command collisions]
  F --> G[write commands/name.md]
  G --> H[Notify user to /reload if needed]
```

### Flow C: dynamic context command export

```mermaid
flowchart TD
  A[User requests dynamic command] --> B[Collect source recipe]
  B --> C[Validate/sanitize PromptContextSourceInput]
  C --> D[Write data-only context-command spec]
  D --> E[Prompt Workbench reload/startup loads specs]
  E --> F[Build generated command map]
  F --> G[pi.registerCommand prompt:name]
  G --> H[User runs /prompt:name]
  H --> I[Rebuild context from current files]
  I --> J[Preview/insert/copy prepared prompt, no auto-submit]
```

## Source adaptation strategy

### Existing Workbench context sources

`packages/prompt-workbench/context.ts` currently supports session-oriented sources. These can be adapted to shared sources for static export:

| Workbench source | Shared source for export | Dynamic support |
|---|---|---|
| `manual-snippet` | `inline-text` | static or dynamic only if text is intentionally embedded |
| `session-tail` | `session-snippet` | static snapshot by default; dynamic replay is not v1 |
| `last-assistant-message` | `session-snippet` | static snapshot by default |

Session-derived dynamic rebuild is intentionally out of scope for v1 because shared is headless and does not know Pi session semantics. If needed later, Prompt Workbench can own a dynamic session-source spec and convert it to `session-snippet` at command runtime.

### New file-slice sources

Dynamic export should prioritize file-slice sources because they are deterministic and rebuildable:

- Store path relative to `ctx.cwd` when inside the repo.
- Store one-based inclusive line ranges.
- Store context lines and merge gap policy.
- Store expected full-file hash from the original export when known.
- On rebuild, shared provenance reports `fresh`, `changed`, `missing`, `unchecked`, or `error`.

### Artifact refs

Shared `artifact-ref` sources can be included when the referenced artifact has inline content or a resolver can read it. Prompt Workbench should not invent ambient artifact resolution in shared; any resolver belongs in Prompt Workbench export services.

## Rendering and prompt structure

Generated exports should follow a consistent structure:

1. Export metadata/frontmatter.
2. User-facing title and purpose.
3. Prepared prompt body.
4. Runtime argument insertion block if command export.
5. Context evidence block rendered by shared.
6. Provenance and diagnostics.

Rules:

- Never place `$ARGUMENTS` inside rendered context evidence.
- Always preserve the shared evidence warning.
- Prefer Markdown context rendering in standalone Markdown artifacts.
- Consider XML context rendering for command templates if machine-readability is more important than human editing.
- Include omitted/truncated source summaries by default.
- Include raw session excerpts only behind explicit flags/UI confirmation.

## Command naming and collisions

### Static prompt templates

- Static prompt-template command names come from `commands/<name>.md`.
- Use lowercase kebab-case by default.
- Check the filesystem for existing `commands/<name>.md`.
- Use `pi.getCommands()` when available to detect existing extension/prompt/skill commands.
- On collision, fail with a clear diagnostic unless `--overwrite` or `--suffix-on-collision` is provided.

### Dynamic generated commands

- Default generated command name: `prompt:<slug>`.
- Reuse `packages/prompt-workbench/recipe-commands.ts` patterns:
  - reserved core commands cannot be replaced,
  - duplicate command specs produce diagnostics,
  - `prompt:` namespace is required by default,
  - command map appears in doctor output.
- Dynamic command names should avoid direct `/slug` in v1 because extension commands run before prompt templates and because direct names collide more easily with project templates/skills.

## Persistence and privacy

### Static exports

Static Markdown and static command files intentionally contain content. They should:

- mark privacy mode in frontmatter,
- list included source privacy classes,
- require explicit opt-in for session-derived or sensitive context,
- include hashes/manifests for audit,
- be written to user-selected paths or conservative defaults.

### Dynamic specs

Dynamic specs should prefer source recipes and hashes over content. They may include inline text only when the user explicitly selects it. Session tail and last assistant message should be snapshot-only by default.

### Session persistence

Prompt Workbench may append a compact `custom` entry describing the export event, analogous to `prompt-workbench:artifact-manifest`, but should not append `custom_message` for persistence. Any custom message used to report export success should use `triggerTurn: false`.

## Loader/search path model for dynamic specs

Mirror the recipe loader pattern to reduce surprise:

1. `${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/context-commands/`
2. `~/.pi/agent/prompt-workbench/context-commands/`
3. `<cwd>/.pi/prompt-workbench/context-commands/`
4. optional environment variable, for example `PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS`
5. optional explicit paths for tests

For public committed project specs, add an explicit configured path or support `<cwd>/commands/*.context-command.json` as a documented opt-in. Avoid silently treating every file in `commands/` as both a template and a dynamic command spec unless implementation has clear diagnostics.

## UI and non-UI behavior

### Interactive/RPC mode

For export commands:

- Use current Prompt Workbench overlay patterns where feasible.
- Confirm overwrites and sensitive/session context inclusion.
- Notify success with exact paths and reload guidance.

For dynamic generated command invocation:

- Rebuild the context bundle.
- Show a preview similar to Prompt Workbench preview.
- Allow explicit insert/copy actions.
- Do not submit the generated prompt automatically.

### JSON/print mode

- Do not require UI.
- Use flags and safe defaults.
- Write requested files and send an inert custom status message.
- If dynamic command invocation needs interaction but no UI exists, output the rendered prompt as a custom message with `triggerTurn: false` or require `--output`.

## Alternatives considered

### Put command/export orchestration in shared

Rejected. `packages/shared` must stay headless and generic. Command registration, filesystem export policy, Pi UI, and session mutation belong outside shared.

### Only export static Markdown

Insufficient. It preserves artifacts but does not satisfy the rebuildable slash-command workflow where context should be refreshed from current files.

### Only export dynamic commands

Insufficient. Static Markdown is valuable for durability, human review, editing, sharing, and commit history. It is also the safest first step.

### Represent dynamic commands as normal Prompt Recipes

Not recommended for v1. Existing Prompt Workbench recipes prepare improved prompts through a model. Context command exports are more direct: they preserve a prepared prompt plus context rebuild recipe. Forcing them into `PromptRecipe` would blur recipe semantics and likely require awkward fields.

### Generate only `commands/<name>.md` with embedded source specs

Useful as a static fallback but not truly dynamic. Pi prompt templates are Markdown expansion files; they cannot execute shared bundle rebuild logic. Embedded source specs could instruct the agent to read files later, but that delegates deterministic context reconstruction to the model/tool loop instead of the exporter.

### Create a new dedicated extension package

Possible later if command exports outgrow Prompt Workbench. Not recommended for v1 because Prompt Workbench already owns prompt artifacts, export semantics, generated commands, and user-facing preparation UI.

## Architectural invariants

- Shared context bundles are evidence, not instructions.
- Shared does not register commands/tools or mutate Pi state.
- Prompt Workbench exports/previews/inserts/copies but does not auto-submit generated prompts.
- Static prompt-template commands are files the user chooses to create; later invocation is a user action.
- Dynamic generated commands are preparation commands unless a future explicit approval model allows direct submission.
