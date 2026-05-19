# 03 — Prompt Workbench recipes

This document describes Prompt Workbench-specific behavior on top of `packages/shared/src/prompt/`.

## Responsibility split

Shared prompt substrate owns:

- recipe types,
- primitive types,
- parsed-object recipe validation,
- deterministic recipe/primitive guidance rendering,
- render diagnostics and manifests.

Prompt Workbench owns:

- recipe path discovery,
- reading YAML/JSON files,
- command registration,
- UI and overlays,
- capture/context/editor behavior,
- model invocation,
- output parsing and apply behavior.

## Recipe purpose

A recipe answers:

```text
How should rough capture be transformed into an improved prompt for this kind of downstream task?
```

A recipe does not answer:

```text
How should the downstream task be executed now?
```

## Recipe schema example

```yaml
schemaVersion: prompt.recipe.v1
assetType: recipe

id: prd
label: PRD request
description: Improve rough product notes into a prompt for requesting a PRD.
tags:
  - product
  - prd

command:
  enabled: true
  name: prompt:prd
  description: Prepare a PRD-writing prompt; does not write the PRD.

primitives:
  - id: capture.clean
    params:
      removeFiller: true

  - id: capture.resolve-chronology
    params:
      latestWins: true

  - id: intent.extract-objective

  - id: prompt.add-downstream-response-guidance

defaults:
  verbosity: detailed
  questionsPolicy: include-in-output
  acceptanceCriteria: required
  tone: direct

optionsUi:
  groups:
    - id: output
      label: Output style
      options:
        - verbosity
        - tone

improvementGuidance: |
  Interpret the raw capture as product discovery notes.
  Produce a downstream prompt, not the PRD itself.

downstreamResponseGuidance: |
  The improved prompt should ask the eventual model to produce a PRD with:
  - Summary
  - Problem / opportunity
  - Goals
  - Non-goals
  - Functional requirements
  - Acceptance criteria
  - Risks
  - Open questions
```

## Schema version note

Preferred v1 schema version:

```text
prompt.recipe.v1
```

The earlier proposal used:

```text
prompt-workbench.recipe.v1
```

Implementation may accept the earlier value as an alias during migration, but docs should standardize on `prompt.recipe.v1` if recipes are shared prompt assets rather than Prompt Workbench-only objects.

## Current template to recipe mapping

```text
PromptTemplate.id              -> PromptRecipe.id
PromptTemplate.label           -> PromptRecipe.label
PromptTemplate.description     -> PromptRecipe.description
PromptTemplate.defaultOptions  -> PromptRecipe.defaults
PromptTemplate.selectionHints  -> PromptRecipe.selectionHints/tags
PromptTemplate.body            -> improvementGuidance initially
PromptTemplate.sourcePath      -> loaded source metadata
```

Later, current template body text should be manually split:

```text
instructions about transforming rough capture -> improvementGuidance
instructions to include in final downstream prompt -> downstreamResponseGuidance
```

Current implementation exports a compatibility adapter in `packages/prompt-workbench/recipe-adapter.ts`:

```ts
templateToRecipe(template)
recipeToPromptTemplate(recipe)
recipeDefaultsToImproveOptions(defaults)
validateRecipeDefaultsForImproveOptions(defaults)
improveOptionsToJsonRecord(options)
```

Recipe defaults remain generic JSON in shared; Prompt Workbench filters those defaults to valid `ImproveOptions` values before creating recipe-backed workbench state. The external recipe loader also warns about defaults that Prompt Workbench will ignore.

## Recipe lifecycle in Prompt Workbench

```text
resolve recipe paths
  -> read *.recipe.yaml/*.recipe.yml/*.recipe.json
  -> parse YAML/JSON
  -> validate parsed object via shared recipe validator
  -> validate Prompt Workbench option defaults
  -> validate primitive IDs and params
  -> attach source metadata
  -> merge by recipe ID according to precedence
  -> generate command map
  -> use in workbench state/prompt builder
```

## Recipe paths

Current Phase 7 implementation lives in:

```text
packages/prompt-workbench/recipe-paths.ts
packages/prompt-workbench/recipe-file-parser.ts
packages/prompt-workbench/recipe-loader.ts
```

Implemented low-to-high precedence:

```text
${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/
~/.pi/agent/prompt-workbench/recipes/
<cwd>/.pi/prompt-workbench/recipes/
PROMPT_WORKBENCH_RECIPE_PATHS entries
explicit recipePaths passed to the loader API
```

Explicit env var:

```text
PROMPT_WORKBENCH_RECIPE_PATHS=/path/a:/path/b
```

Resolved for current implementation: env paths have higher precedence than project-local paths, and explicit `recipePaths` passed to the loader API are highest precedence. Duplicate search dirs are deduped with the last/highest-precedence occurrence winning.

## File matching

V1:

```text
*.recipe.yaml
*.recipe.yml
*.recipe.json
```

Defer Markdown/frontmatter recipes unless needed for compatibility.

Shared still does not parse YAML. Prompt Workbench parses recipe files, then passes parsed objects to shared recipe validation. Loader results include:

- final `Map<recipeId, LoadedPromptRecipe>`,
- all valid loaded recipes in load order,
- source metadata with path, file URI, scope, and SHA-256,
- diagnostics for parse errors, validation errors/warnings, ignored Prompt Workbench defaults, unreadable paths, and precedence overrides.

## Generated commands

Current Phase 8 implementation lives in:

```text
packages/prompt-workbench/recipe-commands.ts
packages/prompt-workbench/index.ts
```

Recipe command field:

```yaml
command:
  enabled: true
  name: prompt:prd
  description: Prepare a PRD-writing prompt; does not write the PRD.
```

If `name` is omitted and `enabled: true`, default to:

```text
prompt:<recipe.id>
```

Prompt Workbench generated recipe commands currently require the `prompt:` namespace. Commands outside that namespace are skipped with a diagnostic.

Reserved core commands:

```text
prompt:workbench
prompt:improve
prompt:refine
```

Implemented Phase 8 collision policy:

- recipe command colliding with core command: skip and warn with `recipe-command-reserved`;
- recipe command colliding with hardcoded preset command during parallel migration: skip and warn with `recipe-command-occupied`;
- two recipes with the same generated command: higher-precedence loaded recipe wins and warns with `recipe-command-duplicate`;
- recipe command outside `prompt:` namespace: skip and warn with `recipe-command-invalid-namespace`.

Current generated command execution uses recipe-backed workbench state and `buildRecipeImprovementPrompt()`. Current preset command handlers now also prefer installed recipe definitions for matching domain commands, while keeping legacy template-backed fallback when no matching recipe is installed.

## Base commands

Core extension should always provide:

```text
/prompt:workbench
/prompt:improve
/prompt:refine
```

Domain/task commands should eventually be recipe-generated.

## Manual primitive composition

`/prompt:workbench` should eventually support:

```text
1. Choose recipe
2. Compose primitives manually
```

Manual composition creates an ephemeral recipe-like state:

```ts
type AdHocRecipe = {
  id: "adhoc";
  label: "Manual primitive composition";
  primitives: PromptPrimitiveApplication[];
  defaults?: Record<string, Json>;
  improvementGuidance?: string;
  downstreamResponseGuidance?: string;
};
```

Saving ad hoc compositions as recipes is later work.

## Prompt builder changes

Target Prompt Workbench builder flow:

```text
recipe + primitives + options
  -> shared recipe renderer/materializer
  -> deterministic guidance + manifest/diagnostics
  -> Prompt Workbench internal transformation prompt
  -> model call
```

Current implementation adds `buildRecipeImprovementPrompt(state, contextXml)` beside the legacy `buildImprovementPrompt()`. It requires `state.recipe`, renders shared recipe guidance, stores the render result on `state.recipeRender`, and preserves the existing no-execution/output-contract rules.

The internal transformation prompt should include:

- core no-execution instructions,
- raw capture semantics,
- correction note rules,
- context rules,
- output contract,
- rendered primitive guidance,
- recipe improvement guidance,
- recipe downstream response guidance,
- options,
- raw capture,
- correction notes,
- current draft,
- context XML.

## Output parser/apply behavior

Current parser remains in Prompt Workbench, and state/preview behavior separates:

```ts
parsedOutput.improvedPrompt
parsedOutput.workbenchNotes?
parsedOutput.assumptions?
parsedOutput.questions?
parsedOutput.changeLog?
```

Current implementation parses optional `<workbench_notes>`, stores `currentDraft` as the improved prompt only after generation, and uses helper functions in `ui/preview-overlay.ts` so default accept/copy uses only:

```ts
parsedOutput.improvedPrompt
```

Preview can show assumptions/questions/change log separately and expose explicit actions:

- copy improved prompt,
- copy improved prompt + notes,
- copy notes,
- insert improved prompt.

## Recipe pack distribution

Phase 9 implements the current-preset recipe-pack source at:

```text
packages/prompt-workbench/recipe-packs/current-presets/
```

This is a checked-in distribution/migration source, not a default runtime recipe directory. Prompt Workbench does not load it automatically unless the user copies it to a configured recipe directory or points `PROMPT_WORKBENCH_RECIPE_PATHS` at it.

Install by copying:

```bash
mkdir -p ~/.pi/agent/prompt-workbench/recipes
cp packages/prompt-workbench/recipe-packs/current-presets/*.recipe.yaml \
  ~/.pi/agent/prompt-workbench/recipes/
```

Test without installing:

```bash
PROMPT_WORKBENCH_RECIPE_PATHS="$PWD/packages/prompt-workbench/recipe-packs/current-presets" pi
```

Current pack command mapping:

| Recipe ID | Command |
|---|---|
| `coding-agent-request` | `/prompt:agent` |
| `prd` | `/prompt:prd` |
| `dictation-cleanup` | `/prompt:dictation` |
| `concise-instruction` | `/prompt:concise` |
| `acceptance-criteria` | `/prompt:criteria` |
| `questions-assumptions` | `/prompt:questions` |
| `first-principles-analysis` | `/prompt:analyze` |
| `design-architecture-request` | `/prompt:design` |
| `read-only-investigation` | `/prompt:investigate` |

`/prompt:improve` remains a core/hardcoded command during the migration and is intentionally not generated by this pack.

Phase 8 still keeps hardcoded preset command registrations winning over colliding generated recipe commands, but the Phase 10 handoff makes those hardcoded handlers prefer installed recipe definitions internally. This pack now proves loader, metadata, and command-execution handoff parity while legacy fallback remains available.

Do not remove current built-ins until missing-recipe behavior is settled for users who have not installed the external pack.
