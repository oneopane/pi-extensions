# 05 — Migration strategy

This document describes how to migrate from the current template-driven Prompt Workbench architecture to shared prompt substrate + external recipes without breaking existing behavior.

## Migration principle

```text
Add new architecture beside old architecture, prove parity, then remove old architecture.
```

Do not remove hardcoded commands or built-in templates until external recipe-backed equivalents are installed and validated.

## Current implementation status

Completed:

- Shared prompt substrate foundation, materializer hardening, primitive/recipe validation, and recipe rendering.
- Prompt Workbench compatibility path:
  - template-to-recipe adapter,
  - recipe-backed workbench state,
  - recipe-backed prompt builder.
- Output contract/apply cleanup:
  - `<workbench_notes>` parsing,
  - prompt-only default draft/apply behavior,
  - separate preview notes.
- External recipe loading:
  - recipe path resolution,
  - `.recipe.json`, `.recipe.yaml`, and `.recipe.yml` parsing in Prompt Workbench,
  - shared recipe validation,
  - source metadata with path/URI/scope/SHA-256,
  - precedence overrides,
  - diagnostics for parse/validation/default-option issues.
- Generated recipe command registration in parallel with hardcoded commands:
  - deterministic command map,
  - reserved/occupied/duplicate command diagnostics,
  - hardcoded commands win during parallel migration,
  - generated commands use recipe-backed prompt generation.
- Current preset recipe pack migration:
  - YAML recipe pack source at `packages/prompt-workbench/recipe-packs/current-presets/`,
  - recipe equivalents for every current built-in template,
  - install/test instructions,
  - command metadata parity for current domain preset commands,
  - tests proving the loader finds the pack and hardcoded commands still win during parallel migration.

Completed through Phase 10:

- Final legacy command map/template removal:
  - `packages/prompt-workbench/command-map.ts` removed,
  - built-in domain templates removed,
  - core commands always register,
  - domain commands are generated only from external recipes,
  - `/prompt:improve` and `/prompt:workbench` use a generic core recipe.

Not started yet:

- PAM adapter work.
- Further UI terminology cleanup from template to recipe/prompt shape.

## Compatibility baseline

Current behavior to preserve during migration:

- `/prompt:improve`
- `/prompt:agent`
- `/prompt:prd`
- `/prompt:dictation`
- `/prompt:concise`
- `/prompt:criteria`
- `/prompt:questions`
- `/prompt:analyze`
- `/prompt:design`
- `/prompt:investigate`
- `/prompt:workbench`
- `/prompt:refine`

Current built-in templates:

```text
packages/prompt-workbench/templates/builtin/acceptance-criteria.md
packages/prompt-workbench/templates/builtin/coding-agent-request.md
packages/prompt-workbench/templates/builtin/concise-instruction.md
packages/prompt-workbench/templates/builtin/design-architecture-request.md
packages/prompt-workbench/templates/builtin/dictation-cleanup.md
packages/prompt-workbench/templates/builtin/first-principles-analysis.md
packages/prompt-workbench/templates/builtin/prd.md
packages/prompt-workbench/templates/builtin/questions-assumptions.md
packages/prompt-workbench/templates/builtin/read-only-investigation.md
```

## Template-to-recipe adapter

Implemented before changing runtime behavior:

```ts
function templateToRecipe(template: PromptTemplate): PromptRecipe
```

Initial mapping:

```text
id -> id
label -> label
description -> description
defaultOptions -> defaults
selectionHints -> selectionHints
body -> improvementGuidance
sourcePath -> source metadata
```

This allows recipe-backed prompt building while still loading current templates. Existing template-backed commands continue to work.

## Recipe-backed prompt builder path

Implemented as a new builder path without removing the old one:

```ts
buildRecipeImprovementPrompt(state, contextXml)
```

It should consume:

- recipe,
- primitive applications,
- options,
- rendered recipe guidance,
- render diagnostics/manifest,
- raw capture,
- correction notes,
- current draft,
- context XML.

`buildImprovementPrompt()` remains available for legacy template-backed flows.

## External recipe loading

Implemented in Prompt Workbench:

- resolve recipe paths,
- read YAML/JSON,
- validate parsed objects via shared,
- validate Prompt Workbench option defaults,
- validate primitive IDs/params,
- merge by ID according to precedence,
- return loaded recipes plus diagnostics.

Phase 8 now wires non-conflicting generated recipe commands while keeping hardcoded commands in place.

## Command migration

Stage 1: implemented.

- keep hardcoded commands;
- load recipes;
- register only non-conflicting generated commands;
- warn on collisions.

Stage 2: implemented and superseded by Stage 3.

- if a recipe provides a current command, use recipe-backed execution; ✅
- fallback to legacy template-backed execution if recipe is missing. ✅

Stage 3: implemented for runtime command/template removal.

- hardcoded domain command map removed; ✅
- built-in domain templates removed; ✅
- only core commands plus generated recipe commands register. ✅

Current no-recipe behavior:

```text
/prompt:improve
/prompt:workbench
/prompt:refine
```

Domain commands appear only after installing or configuring external recipe files.

## External current-preset recipe pack

Implemented Phase 9 pack source:

```text
packages/prompt-workbench/recipe-packs/current-presets/
```

This directory is intentionally not one of the default runtime recipe search paths. It is a distribution/migration source that users can copy into:

```text
~/.pi/agent/prompt-workbench/recipes/
```

or test via:

```text
PROMPT_WORKBENCH_RECIPE_PATHS=packages/prompt-workbench/recipe-packs/current-presets
```

The pack preserves current domain command names except `/prompt:improve`, which remains a core/hardcoded command during migration. Since Phase 8 deliberately keeps hardcoded commands winning, these recipe commands are still skipped as `recipe-command-occupied` until the next command-migration phase.

## Built-in template removal

Built-in domain templates have been removed after:

- external recipe pack exists; ✅
- installation/migration path is documented; ✅
- current command metadata parity is verified; ✅
- current command execution has recipe-backed parity when matching recipes are installed; ✅
- missing recipe behavior is explicit: without recipes, only core commands exist. ✅

The legacy Markdown template parser/loader remains only as a compatibility path for user/project templates, not as a built-in domain workflow mechanism.

## Output parser/apply cleanup

Implemented as its own migration slice because it affects user-visible behavior independent of recipes.

Current target behavior:

```text
accept/copy default -> improved prompt only
preview -> can display workbench notes separately
explicit actions -> can copy/insert notes if desired
```

## PAM migration

Do not change PAM initially.

Later:

- optionally adapt safe shared fragment subset into PAM fragments;
- optionally record shared render manifests inside PAM invocation manifests;
- do not move PAM callback fragments into shared.
