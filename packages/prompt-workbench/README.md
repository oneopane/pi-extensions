# Prompt Workbench

Prompt Workbench turns rough chronological notes into a stronger prompt without automatically submitting it.

## Core commands

These commands are always registered:

- `/prompt:improve` — generic prompt improvement
- `/prompt:workbench` — configure options and context before generation
- `/prompt:refine` — add a latest-wins correction note and regenerate; add `--patch` to ask for a data-only artifact patch first and fall back to whole regeneration if invalid
- `/prompt:recipes doctor|reload|import <file>` — inspect recipe search paths, provenance, diagnostics, generated commands, target profiles, or import a data-only recipe file into `<cwd>/.pi/prompt-workbench/recipes/`
- `/prompt:export [--format artifact-json|handoff-envelope-json] [--output <file-or-dir>] [--include-raw-capture] [--include-context-excerpts]` — export the latest artifact or inert handoff envelope
- `/prompt:feedback <accepted|rejected|manual-edited|downstream-success|downstream-failure> [--include-notes]` — record optional compact outcome metadata

Domain commands such as `/prompt:prd`, `/prompt:dictation`, and `/prompt:investigate` are generated from external recipes. Install the current preset recipe pack if you want the historical preset commands.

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

Raw capture and context excerpts are excluded by default. Add `--include-raw-capture` or `--include-context-excerpts` only when you explicitly want those fields in the exported artifact JSON.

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

`/prompt:improve` opens a Markdown preview overlay. Keys: Enter accepts into the editor without submitting, `e` edits, `r` regenerates, `a` adds a correction note, `p` changes prompt shape when legacy templates are available, `o` edits options, `c` copies, `s` edits/refines sections, and Esc cancels. Arrow keys, Page Up/Down, Home/End, and mouse wheel input scroll long prompts.

`/prompt:workbench` opens an overlay showing raw capture, prompt shape, options, context, and correction notes before generation. Keys: Enter/`g` generates, `r` edits raw capture, `t` changes prompt shape when legacy templates are available, `o` edits options, `x` edits context, `n` edits correction notes, and Esc cancels.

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
