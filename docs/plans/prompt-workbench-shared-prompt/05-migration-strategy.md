# 05 — Migration strategy

This document describes how to migrate from the current template-driven Prompt Workbench architecture to shared prompt substrate + external recipes without breaking existing behavior.

## Migration principle

```text
Add new architecture beside old architecture, prove parity, then remove old architecture.
```

Do not remove hardcoded commands or built-in templates until external recipe-backed equivalents are installed and validated.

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

Add an adapter before changing runtime behavior:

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

This allows recipe-backed prompt building while still loading current templates.

## Recipe-backed prompt builder path

Add a new builder path without removing the old one:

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

Keep `buildImprovementPrompt()` working until recipe path is proven.

## External recipe loading

Add recipe loader in Prompt Workbench:

- resolve recipe paths,
- read YAML/JSON,
- validate parsed objects via shared,
- validate Prompt Workbench option defaults,
- validate primitive IDs/params,
- merge by ID according to precedence,
- return loaded recipes plus diagnostics.

Do not wire generated commands immediately; first add loader smoke checks.

## Command migration

Stage 1:

- keep hardcoded commands;
- load recipes;
- register only non-conflicting generated commands;
- warn on collisions.

Stage 2:

- if a recipe provides a current command, use recipe-backed execution;
- fallback to legacy template-backed execution if recipe is missing.

Stage 3:

- after parity, remove hardcoded domain command map;
- register only core commands plus generated recipe commands.

## Built-in template removal

Only remove built-in templates after:

- external recipe pack exists;
- installation/migration path is documented;
- current command list has recipe-backed parity;
- missing recipe behavior is clear and user-friendly.

## Output parser/apply cleanup

This should happen as its own migration slice because it affects user-visible behavior independent of recipes.

Target:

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
