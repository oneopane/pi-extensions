# Prompt Workbench

Prompt Workbench turns rough chronological notes into a stronger prompt without automatically submitting it.

## Core commands

These commands are always registered:

- `/prompt:improve` — generic prompt improvement
- `/prompt:workbench` — configure options and context before generation
- `/prompt:refine` — add a latest-wins correction note and regenerate; add `--patch` to ask for a data-only artifact patch first and fall back to whole regeneration if invalid
- `/prompt:recipes doctor|reload|import <file>` — inspect recipe search paths, provenance, diagnostics, generated commands, target profiles, or import a data-only recipe file into `<cwd>/.pi/prompt-workbench/recipes/`
- `/prompt:export [--format artifact-json|handoff-envelope-json|prompt-markdown|pi-command-markdown|context-command-spec] [--output <file-or-dir>]` — export the latest prepared prompt/artifact as inert JSON, Markdown, a static Pi command, or a dynamic context command spec
- `/prompt:feedback <accepted|rejected|manual-edited|downstream-success|downstream-failure> [--include-notes]` — record optional compact outcome metadata

Domain commands such as `/prompt:prd`, `/prompt:dictation`, and `/prompt:investigate` are generated from external recipes. Dynamic context commands such as `/prompt:<slug>` are generated from data-only context command specs. Install the current preset recipe pack if you want the historical preset commands.

Input priority is command args, future selected-text hook, active editor contents, then a modal editor fallback.

## Strict preparation boundary

Prompt Workbench prepares prompts and artifacts only. It may render, preview, copy, insert after explicit user action, export JSON, persist compact metadata, and emit inert metadata events. It must not submit generated prompts, call `sendUserMessage` with generated prompts, invoke downstream tools, invoke PAM, or add execution adapters to target profiles.

Session persistence uses Pi `custom` entries for compact artifact manifests. Pi's session format treats `custom` entries as extension state that does not participate in LLM context; `custom_message` is the context-including mechanism and Prompt Workbench avoids it for artifact persistence.

## Structured output policy

Prompt Workbench prefers the provider-level `prompt_workbench_output` structured output channel. The channel is side-effect-free and is used only to capture the final prepared prompt/artifact; fallback-parsed text is never executed as a tool.

Structured generation is currently Codex-first: Prompt Workbench enables structured output only for the `openai-codex-responses` API through a small shared adapter that forces Codex Responses payloads to use `tool_choice: { type: "function", name: "prompt_workbench_output" }`. Other APIs fail before the model call with a clear Codex-only support error instead of silently falling back.

If the model returns `improvedPrompt` without `artifactDraft`, or supplies a root-unusable draft, Workbench synthesizes a minimal draft from that prompt and records an `artifact-draft-synthesized` diagnostic/manifest flag. Malformed optional nested artifact fields are sanitized more permissively: invalid optional fields/items such as `artifactDraft.contextUsageClaims: string[]` are dropped while valid siblings like objective, deliverable, acceptance criteria, verification, assumptions, ambiguities, open questions, and final prompt candidate are preserved. Sanitized paths are recorded in debug/manifest metadata without noisy UI warnings. Assistant-text JSON fallback remains disabled on the strict structured path; legacy XML/text fallback is retained only when structured output is not used.

## Artifact, target profiles, and export semantics

Each successful generation normalizes a `PromptArtifact`, runs lint and target compatibility checks, then deterministically renders the final prompt text from the artifact. Target profiles such as `generic.prompt.v1`, `pi.prompt.v1`, `coding-agent.generic.v1`, `chatgpt.prompt.v1`, and `pam.placeholder.v1` are inert render/compatibility metadata. Profile IDs are shown in preview and export; profiles may include render hints but no commands, tools, adapters, or automatic handoff behavior.

`/prompt:export` supports:

- `artifact-json` — full artifact JSON plus export privacy metadata.
- `handoff-envelope-json` — an inert prepared-prompt envelope with `executionAllowed: false` and no execution adapter.
- `prompt-markdown` — a static, human-editable Markdown prompt artifact. Default path: `docs/prompts/<slug>.md`.
- `pi-command-markdown` — a static Pi prompt-template command file with a snapshot of the prepared prompt/context. Default path: `commands/<slug>.md`.
- `context-command-spec` — a data-only dynamic context command spec. Default path: `.pi/prompt-workbench/context-commands/<slug>.context-command.json`.

Raw capture and context excerpts are excluded by default. Add `--include-raw-capture` or `--include-context-excerpts` only when you explicitly want those fields in the exported artifact JSON. Static Markdown/command exports include manual inline context by default, but session-derived context requires `--include-session-context` and sensitive context requires `--include-sensitive-context`. Dynamic command specs do not embed manual inline/session context by default; pass rebuildable file slices with `--file-slice path:start-end[,start-end]`.

Common export flags:

```text
--format <artifact-json|handoff-envelope-json|prompt-markdown|pi-command-markdown|context-command-spec>
--output <file-or-dir>
--title <title>
--description <description>
--command-name <name>        # static command slug or dynamic prompt:<slug>
--argument-hint <hint>       # static/dynamic command autocomplete hint
--file-slice <path:ranges>   # dynamic context source, e.g. src/app.ts:10-40,55-70
--overwrite                  # overwrite existing output files
--suffix-on-collision        # choose <slug>-2, <slug>-3, ... instead of failing
```

Examples:

```bash
/prompt:export --format prompt-markdown --title "Review plan"
/prompt:export --format pi-command-markdown --command-name review-plan --description "Review the saved plan"
/prompt:export --format context-command-spec --title "Review app" --command-name prompt:review-app --file-slice src/app.ts:1-80
```

All export status messages are inert (`triggerTurn: false`). Exporting files never submits the prepared prompt. A static `commands/<slug>.md` file becomes a normal Pi prompt-template command only when you invoke it later. A dynamic `context-command-spec` becomes a Prompt Workbench generated command after `/reload`; invoking it rebuilds context and previews/sends an inert custom message, but does not call `sendUserMessage`.

## Current preset recipe pack

The historical built-in presets have moved to a recipe-pack source:

```text
packages/prompt-workbench/recipe-packs/current-presets/
```

This directory is not loaded automatically as runtime built-in data. Install it by copying recipes into the user recipe directory:

```bash
mkdir -p ~/.pi/agent/prompt-workbench/recipes
cp packages/prompt-workbench/recipe-packs/current-presets/*.recipe.yaml \
  ~/.pi/agent/prompt-workbench/recipes/
```

Or test it without installing:

```bash
PROMPT_WORKBENCH_RECIPE_PATHS="$PWD/packages/prompt-workbench/recipe-packs/current-presets" pi
```

The pack provides:

- `/prompt:agent`
- `/prompt:prd`
- `/prompt:dictation`
- `/prompt:concise`
- `/prompt:criteria`
- `/prompt:questions`
- `/prompt:analyze`
- `/prompt:design`
- `/prompt:investigate`

## Dynamic context command specs

Dynamic context command specs are JSON files ending with:

```text
*.context-command.json
```

Default search order, low to high precedence:

1. `${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/context-commands/`
2. `~/.pi/agent/prompt-workbench/context-commands/`
3. `<cwd>/.pi/prompt-workbench/context-commands/`
4. `PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS` entries

Specs use schema `prompt.contextCommandExport.v1` and asset type `prompt-context-command-export`. They are data-only: prompt text, a generated command name (default `prompt:<slug>`), shared `PromptContextSourceInput[]` source recipes, render/build options, privacy metadata, and export provenance. Specs cannot contain callbacks or arbitrary code.

The private project default (`<cwd>/.pi/prompt-workbench/context-commands/`) is intentionally not commit-oriented. If you want to share specs, write them to a committed directory and load it with `PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS`.

Generated dynamic commands are registered after core commands and recipe commands. Core command names are reserved, recipe command names are treated as occupied, and direct non-`prompt:` command names are skipped by default. Run `/reload` after adding or exporting specs.

When you run a generated dynamic command, Prompt Workbench:

1. waits for the current turn to be idle,
2. rebuilds the shared prompt context bundle from current files,
3. renders the prepared prompt plus runtime arguments outside the evidence block,
4. emits an inert `prompt-workbench:context-command` preview with `triggerTurn: false`,
5. never submits the generated prompt or invokes downstream tools.

## Recipe files

Recipes are YAML or JSON files ending with:

```text
*.recipe.yaml
*.recipe.yml
*.recipe.json
```

Default recipe search order, low to high precedence:

1. `${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/`
2. `~/.pi/agent/prompt-workbench/recipes/`
3. `<cwd>/.pi/prompt-workbench/recipes/`
4. `PROMPT_WORKBENCH_RECIPE_PATHS` entries

Example:

```yaml
schemaVersion: prompt.recipe.v1
assetType: recipe
id: my-recipe
label: My recipe
description: Improve rough notes for my task.
command:
  enabled: true
  name: prompt:my-recipe
defaults:
  verbosity: balanced
selectionHints:
  - example
improvementGuidance: |
  Transform the raw capture into a clear downstream prompt for my task.
```

## Interactive UI

`/prompt:improve` opens a review overlay with the final prompt as the primary content. Artifact status, lint/target compatibility, context counts, and other diagnostics appear in an inspector; press `d` to toggle the full artifact/details view. The primary Enter action is labeled for its actual effect: `Insert` for editor insertion or `Copy` when final behavior is copy-only. Other keys: `e` edits, `r` regenerates, `a` adds a revision note, `p` changes prompt shape when legacy templates are available, `o` edits output settings, `c` copies, `s` edits/refines sections, and Esc cancels or backs out of details. Arrow keys, Page Up/Down, Home/End, and mouse wheel input scroll long prompts.

`/prompt:workbench` opens a responsive multi-panel prepare overlay before generation. Wide terminals show Source, Output settings, Context, and Revision notes panels together; narrower terminals collapse to two-column or single-panel focus. Keys: `Tab`/`Shift+Tab` changes panels, arrows/Home/End move the active row, Enter edits/selects the row, and `g` generates. Power shortcuts remain: `r` edits raw capture, `p`/`t` changes prompt shape when legacy templates are available, `o` opens output settings, `c`/`x` opens context, `a`/`n` edits revision notes, and Esc cancels.

Enum settings in the custom overlay open a direct picker instead of cycling blindly; use arrows/Home/End, Enter to select, and Esc to cancel. Boolean settings toggle directly. Context starts with intent presets (`Raw notes only`, `Raw notes + recent conversation`, `Raw notes + last assistant response`, `Custom`) and keeps the advanced source controls below them. Manual snippets and advanced limits are preserved when switching presets.

## Legacy templates

The extension no longer ships built-in domain templates. The old Markdown template parser/loader remains only as a compatibility path for user/project templates while recipes become the primary architecture.

Legacy template search order:

1. `~/.pi/agent/prompt-workbench/templates/`
2. `<cwd>/.pi/prompt-workbench/templates/`

Later templates override earlier templates by `id`.

## Shortcuts

If `../life-improvements.ts` maps leader keys to recipe-generated domain commands, those shortcuts require the corresponding recipe commands to be installed.

## Breaking change

The old voice clarify extension and `/clarify:*` commands are intentionally removed. There are no aliases or stubs.
