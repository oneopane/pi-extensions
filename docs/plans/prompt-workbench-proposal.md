# Updated design: recipe-driven `prompt-workbench` on a shared prompt substrate

## 0. Design thesis

`prompt-workbench` should become a **recipe-driven prompt-preparation surface** built on a shared **prompt-asset substrate**.

It should not be a library of built-in domain workflows, and the reusable prompt composition core should not live only inside `prompt-workbench`. Instead:

```text
packages/shared/src/prompt/
  = prompt assets + primitive catalog + recipe schemas + deterministic materialization + render manifests + transformer contracts

packages/prompt-workbench/
  = capture + recipe/workbench UI + model-backed prompt transformation + preview/apply

packages/pam/
  = typed agent/program runtime + trusted TypeScript definitions + policy/approval + durable execution manifests

external recipes
  = domain/task-specific prompt-improvement behavior
```

The extension’s job is to transform:

```text
raw capture
  → improved prompt the user may later submit
```

It must not execute the downstream task itself. PAM may execute agents/programs, but only through its own typed runtime, policy, approval, session, and durable manifest boundaries.

## 0.1 Relationship to PAM

`prompt-workbench` and `pam` should not directly depend on each other. They should both depend, where useful, on the shared prompt substrate:

```text
Prompt Workbench prepares prompts/artifacts.
PAM executes approved agents/programs.
Shared prompt substrate composes prompt assets and records render provenance.
```

The shared substrate is not an agent runtime and not a UI. It is a headless library for prompt assets, snippets, primitives, refs, context budgeting, deterministic materialization, and transformation contracts.

Keep two paths distinct:

```text
Materialization, no LLM:
  assets + params + context refs → rendered prompt/artifact + render manifest

Transformation, uses LLM:
  rendered meta-prompt + output contract → new prompt/artifact
```

`prompt-workbench` primarily uses transformation to turn rough capture into a downstream prompt. PAM primarily uses materialization to render typed agent system/task prompts before execution, then records invocation manifests.

A future bridge for “define a subagent on the fly” should follow this safe flow:

```text
rough intent
  → prompt-workbench recipe: draft PAM agent
  → AgentSpec / draft prompt artifact
  → pam_create_agent creates an explicit draft TypeScript agent revision
  → user approves through PAM
  → PAM may execute it
```

Prompt Workbench may prepare an agent specification or draft prompt, but PAM owns agent creation, approval, policy, manifests, and execution.

---

# 1. Core responsibilities of the extension

The extension should own these responsibilities:

## Core prompt-preparation engine

- Capture rough user input from command args, editor text, or modal editor.
- Preserve the distinction between:
  - raw capture
  - prompt-improvement prompt
  - improved prompt
  - eventual downstream response
- Assemble an internal model prompt for improving the user’s raw capture.
- Call the active model to generate the improved prompt.
- Parse the model response into structured workbench output.
- Preview/edit/refine the improved prompt.
- Insert/copy only the improved prompt by default.

## Recipe infrastructure

- Discover external recipe files from configured/default paths.
- Parse and validate recipe manifests.
- Normalize recipe primitive bundles into a consistent internal form.
- Generate slash commands from recipe manifests.
- Support recipe selection in the workbench UI.
- Support externalizing current functionality into user/project recipes.
- Use shared prompt-substrate types/rendering where possible instead of inventing prompt-workbench-only asset semantics.

## Primitive infrastructure

- Consume a generic primitive catalog from the shared prompt substrate.
- Treat primitives as typed metadata initially, not executable custom code.
- Let recipes compose primitives.
- Let users manually compose primitives in the workbench.

## UI / UX

- Provide:
  - `/prompt:workbench`
  - `/prompt:improve`
  - `/prompt:refine`
  - manifest-generated commands such as `/prompt:prd`
- Show recipe, primitive, option, context, and correction-note state.
- Make command existence data-driven.

## Non-responsibilities

The extension should **not**:

- ship domain recipes such as PRD, coding request, read-only investigation, etc.
- directly write PRDs, code, docs, reviews, or plans
- auto-submit improved prompts
- execute arbitrary custom recipe code
- let recipes redefine the core model-output parser contract initially
- own PAM agent approval, policy enforcement, durable run state, or subagent execution

---

# 2. Core object model

## Shared prompt substrate objects

The shared layer should provide headless, reusable concepts that both `prompt-workbench` and PAM can adapt:

```ts
type PromptAsset = unknown;
type PromptFragment = unknown;
type PromptPrimitiveDefinition = unknown;
type PromptPrimitiveApplication = unknown;
type PromptRenderContext = unknown;
type PromptRenderResult = unknown;
type PromptRenderManifest = unknown;
type PromptArtifactRef = unknown;
type PromptTransformerContract = unknown;
```

These names are placeholders for implementation, but the responsibilities are clear:

- `PromptAsset`: versioned recipe/snippet/template/prompt-pack metadata.
- `PromptFragment`: composable text/ref/section/conditional/truncation nodes.
- `PromptPrimitiveDefinition`: stable metadata operation with typed params.
- `PromptPrimitiveApplication`: a primitive plus concrete params in a recipe or ad hoc composition.
- `PromptRenderContext`: input data, options, refs, context budgets, and trust metadata.
- `PromptRenderResult`: rendered prompt/artifact text plus warnings/diagnostics.
- `PromptRenderManifest`: source paths, hashes, refs, options, and truncation/provenance records.
- `PromptArtifactRef`: file/session/context/artifact references without embedding large raw content.
- `PromptTransformerContract`: model-output contract for optional LLM transformations.

Recipes are one kind of prompt asset. They should not be the whole abstraction.

## Raw capture

Chronological user notes.

Example:

```text
Need this to be a PRD, mobile onboarding, actually first five minutes only,
not enterprise, include metrics maybe.
```

## Prompt-improvement prompt

Internal prompt assembled by the workbench from:

- core instructions
- selected recipe
- selected primitives
- primitive parameters/options
- raw capture
- correction notes
- current draft
- context

This is sent to the model.

## Improved prompt

The user-facing prompt produced by the model.

Example:

```md
# Goal

Write a Product Requirements Document for a consumer mobile onboarding experience focused on the user's first five minutes.

# Context

...

# Expected PRD structure

Include Summary, Problem, Goals, Non-goals, Target users, User stories, Functional requirements, Acceptance criteria, Risks, and Open questions.
```

This is what gets inserted into the editor by default.

## Downstream response

The eventual response produced only if the user later submits the improved prompt.

For the example above, the downstream response would be the actual PRD. `prompt-workbench` should not generate it directly.

---

# 3. Recipe format and lifecycle

## What a recipe is

A recipe is:

> An external structured bundle of prompt-improvement primitives, defaults, guidance, and optional command metadata.

Within `prompt-workbench`, it replaces the current “template” concept. In the shared substrate, a recipe is one data-only `PromptAsset` shape rather than the entire prompt system.

A recipe answers:

```text
How should raw capture be transformed into an improved prompt for this kind of downstream task?
```

It does not answer:

```text
How do we execute the downstream task now?
```

## Proposed recipe schema

Primary format should be YAML or JSON.

Example:

```yaml
schemaVersion: prompt-workbench.recipe.v1

id: prd
label: PRD request
description: Improve rough product notes into a prompt for requesting a PRD.

command:
  enabled: true
  name: prompt:prd
  description: Prepare a PRD-writing prompt; does not write the PRD.

primitives:
  - id: capture.clean
    params:
      removeFiller: true
      preserveVoice: false

  - id: capture.resolve-chronology
    params:
      latestWins: true

  - id: intent.extract-objective

  - id: product.frame-requirements
    params:
      includeUsers: true
      includeGoals: true
      includeNonGoals: true

  - id: prompt.add-downstream-response-guidance

defaults:
  verbosity: detailed
  questionsPolicy: include-in-output
  acceptanceCriteria: required
  tone: direct

optionsUi:
  groups:
    - id: product
      label: Product framing
      options:
        - acceptanceCriteria
        - questionsPolicy
    - id: output
      label: Output style
      options:
        - verbosity
        - tone

improvementGuidance: |
  Interpret the raw capture as product discovery notes.
  Produce a downstream prompt, not the PRD itself.
  Extract product problem, target users, goals, non-goals, requirements,
  risks, and unresolved questions.

downstreamResponseGuidance: |
  The improved prompt should ask the eventual model to produce a PRD with:
  - Summary
  - Problem / opportunity
  - Goals
  - Non-goals
  - Target users
  - User stories
  - Functional requirements
  - Acceptance criteria
  - Risks
  - Open questions
```

## Recipe lifecycle

```text
discover paths
  → read recipe files
  → parse YAML/JSON
  → validate schemaVersion/id/fields
  → validate primitive ids and params
  → normalize defaults/options UI
  → merge by id according to precedence
  → register generated commands
  → use in workbench
```

## Precedence

Recipes with the same `id` should override by search precedence.

Recommended low-to-high precedence:

```text
1. XDG/global default
2. Pi global default
3. project-local default
4. explicitly configured paths
```

Last loaded wins.

---

# 4. Primitive model

## Initial primitive model

Start with **typed metadata primitives**, not executable custom code.

The canonical primitive definitions should live in the shared prompt substrate so `prompt-workbench` can use them for recipes/manual composition and PAM can selectively reuse compatible metadata for prompt materialization or documentation. A primitive is a known prompt-improvement operation with:

- stable id
- label
- description
- category
- typed parameter schema
- default params
- prompt-rendering metadata
- option dependencies

Example conceptual type:

```ts
type PromptPrimitiveDefinition = {
  id: string;
  label: string;
  category:
    | "capture"
    | "intent"
    | "scope"
    | "downstream"
    | "reasoning"
    | "review"
    | "style";

  description: string;
  paramsSchema: unknown;
  defaultParams: Record<string, unknown>;

  improvementGuidance: string;
  downstreamPromptGuidance?: string;
};
```

A recipe uses primitive applications:

```ts
type PromptPrimitiveApplication = {
  id: string;
  enabled?: boolean;
  params?: Record<string, unknown>;
};
```

## Why metadata-only first

This avoids:

- arbitrary code execution
- plugin security issues
- difficult validation
- unknown UI requirements
- nondeterministic behavior

The model can evolve later toward custom primitive packs, but initial recipes should only compose known metadata primitives.

Trust boundary:

- Prompt Workbench recipes/primitives are data-only and safe to discover broadly from configured recipe paths.
- PAM typed agents/prompts may use trusted TypeScript callbacks, but those remain behind PAM's trusted-local registry, draft approval, and execution policy model.
- The shared substrate may represent both data-only assets and trusted-code refs, but it must not silently upgrade data recipes into executable code.

## Candidate core primitive categories

### Capture primitives

- `capture.clean`
- `capture.resolve-chronology`
- `capture.preserve-literals`
- `capture.extract-current-intent`

### Intent/framing primitives

- `intent.extract-objective`
- `intent.classify-downstream-task`
- `intent.define-audience`
- `intent.define-deliverable`

### Scope/constraint primitives

- `scope.define-in-out`
- `scope.extract-non-goals`
- `scope.permission-mode`
- `scope.add-safety-constraints`

### Downstream prompt-shaping primitives

- `prompt.structure-output`
- `prompt.add-acceptance-criteria`
- `prompt.add-verification`
- `prompt.add-evidence-requirement`
- `prompt.add-downstream-response-guidance`

### Reasoning primitives

- `reasoning.decompose`
- `reasoning.compare-alternatives`
- `reasoning.surface-risks`
- `reasoning.generate-hypotheses`

### Review primitives

- `review.add-rubric`
- `review.add-severity`
- `review.require-findings-evidence`

### Style primitives

- `style.set-verbosity`
- `style.set-tone`
- `style.preserve-user-voice`
- `style.prefer-checklist`

---

# 5. External recipe paths

The extension should ship no domain recipes. Recipes are loaded from external paths.

## Default paths

Recommended search order, low to high:

```text
${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/
~/.pi/agent/prompt-workbench/recipes/
<cwd>/.pi/prompt-workbench/recipes/
explicit configured paths
```

## Explicit configuration

Support at least one simple explicit mechanism initially:

```text
PROMPT_WORKBENCH_RECIPE_PATHS=/path/a:/path/b
```

Later, support config files:

```text
~/.pi/agent/prompt-workbench/config.json
<cwd>/.pi/prompt-workbench/config.json
```

Example config:

```json
{
  "recipePaths": [
    "/Users/me/work/recipes",
    "/Users/me/shared-prompt-recipes"
  ]
}
```

## File matching

Support initially:

```text
*.recipe.yaml
*.recipe.yml
*.recipe.json
```

Optionally later:

```text
*.recipe.md
```

I would avoid Markdown-frontmatter recipes for the first structured primitive version unless migration requires it.

---

# 6. Preserving current functionality without built-in recipes

This is the main tension:

- The extension should ship no domain recipes.
- Current commands like `/prompt:prd` should keep working.

The solution is to externalize the current built-in templates into a **user/global recipe pack**.

## Practical migration

Current built-ins under:

```text
templates/builtin/*.md
```

should be converted into external recipe files under:

```text
~/.pi/agent/prompt-workbench/recipes/
```

For example:

```text
~/.pi/agent/prompt-workbench/recipes/prd.recipe.yaml
~/.pi/agent/prompt-workbench/recipes/coding-agent-request.recipe.yaml
~/.pi/agent/prompt-workbench/recipes/dictation-cleanup.recipe.yaml
...
```

The core extension then discovers these recipes and generates commands.

## Current command preservation

Existing commands can map to external recipes:

| Current command | External recipe id |
|---|---|
| `/prompt:prd` | `prd` |
| `/prompt:dictation` | `dictation` or `dictation-cleanup` |
| `/prompt:agent` | `coding-agent-request` or `agent` |
| `/prompt:concise` | `concise` |
| `/prompt:criteria` | `acceptance-criteria` |
| `/prompt:questions` | `questions-assumptions` |
| `/prompt:analyze` | `first-principles-analysis` |
| `/prompt:design` | `design-architecture-request` |
| `/prompt:investigate` | `read-only-investigation` |

Each recipe can specify its command name explicitly, so recipe ids do not have to exactly match command suffixes.

## Base commands still shipped by core

These are not domain recipes:

```text
/prompt:workbench
/prompt:improve
/prompt:refine
```

`/prompt:improve` can use a generic core primitive pipeline, not a domain recipe.

---

# 7. Manifest-driven slash command generation

Recipes may include:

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

So:

```yaml
id: prd
command:
  enabled: true
```

creates:

```text
/prompt:prd
```

## Collision rules

Recommended:

- Core commands are reserved:
  - `prompt:workbench`
  - `prompt:improve`
  - `prompt:refine`
- If a recipe command collides with a core command, skip it and warn.
- If two recipes define the same command, the higher-precedence recipe wins.
- If Pi itself suffixes duplicate commands, avoid relying on that; the loader should produce a deterministic command map.

## Command behavior

Generated recipe command flow:

```text
/prompt:<recipe> args
  → wait for idle
  → resolve capture
  → create workbench state with recipe
  → optionally show pre-generation workbench
  → generate improved prompt
  → preview
  → accept inserts improved prompt only
```

---

# 8. Manual primitive composition mode

`/prompt:workbench` should support two entry modes:

```text
1. Choose recipe
2. Compose primitives manually
```

Manual composition creates an ephemeral recipe-like state:

```ts
AdHocRecipe {
  id: "adhoc"
  label: "Manual primitive composition"
  primitives: selectedPrimitiveApplications
  defaults: selectedOptions
  improvementGuidance?: user-provided guidance
  downstreamResponseGuidance?: user-provided guidance
}
```

The user can then:

- select primitives
- configure primitive parameters
- edit options
- add correction notes
- add downstream response guidance
- generate/preview the prompt

Saving an ad hoc composition as a recipe can be a later feature.

---

# 9. Improvement guidance vs downstream response guidance

This distinction should be first-class.

## Improvement guidance

Controls how the workbench transforms raw capture into an improved prompt.

Example:

```yaml
improvementGuidance: |
  Interpret the raw capture as product discovery notes.
  Extract the latest intended product scope.
  Do not write the PRD. Produce a prompt that asks another model to write it.
```

This guides the **improvement process**.

## Downstream response guidance

Controls what the improved prompt asks the eventual model to produce.

Example:

```yaml
downstreamResponseGuidance: |
  The improved prompt should ask the eventual model to return a PRD with:
  - Summary
  - Problem / opportunity
  - Goals
  - Non-goals
  - User stories
  - Functional requirements
  - Acceptance criteria
  - Risks
  - Open questions
```

This should be embedded into the **improved prompt**, not executed by the workbench.

## Example difference

Raw capture:

```text
Need PRD for mobile onboarding, first five minutes, not enterprise.
```

Improvement guidance helps the workbench infer:

```text
This is product-scoping material and should become a downstream PRD-writing prompt.
```

Downstream response guidance causes the improved prompt to include:

```text
Return the PRD using these sections...
```

---

# 10. Output parsing and model contract

The workbench should keep a stable output contract independent of recipes.

Current contract:

```xml
<improved_prompt>...</improved_prompt>
<assumptions>...</assumptions>
<questions>...</questions>
<change_log>...</change_log>
```

Recommended future contract:

```text
prompt-workbench.output.v1
```

Required:

```xml
<improved_prompt>...</improved_prompt>
```

Optional:

```xml
<workbench_notes>...</workbench_notes>
<assumptions>...</assumptions>
<questions>...</questions>
<change_log>...</change_log>
```

Recipes should not redefine this parser contract initially.

They may only influence what goes **inside** `<improved_prompt>`.

---

# 11. Preview/apply behavior

## Default accept behavior

Accept should insert only:

```ts
parsedOutput.improvedPrompt
```

Not:

- assumptions
- questions
- change log
- workbench notes

## Why prompt-only insertion is better

- It keeps the editor clean.
- It avoids leaking workbench metadata into the downstream task.
- It preserves a clear boundary between prompt and transformation commentary.
- It matches user expectation: accepting a prompt inserts the prompt.

## Optional UI actions

Preview can still show notes and offer explicit actions:

```text
Copy improved prompt
Copy improved prompt + notes
Copy notes
Insert improved prompt
```

But the default Enter/accept path should be prompt-only.

---

# 12. Manifest-driven options UI

Recipes should be able to define option grouping.

Example:

```yaml
optionsUi:
  groups:
    - id: intent
      label: Intent handling
      options:
        - preserveUserVoice
        - resolveContradictions

    - id: output
      label: Output style
      options:
        - verbosity
        - tone
        - questionsPolicy

    - id: validation
      label: Validation
      options:
        - acceptanceCriteria
```

Primitive parameters can also appear in groups later:

```yaml
optionsUi:
  groups:
    - id: read-only
      label: Investigation constraints
      primitiveParams:
        - primitive: scope.permission-mode
          param: mode
```

Fallback behavior:

- If recipe defines groups, use them.
- If not, group options by primitive category.
- If no recipe/manual primitives, use generic groups.

## Conflict policy

Recommended priority:

```text
1. Correction notes
2. Explicit latest raw-capture intent
3. User-edited options / primitive params
4. Recipe defaults
5. Core defaults
6. Context
```

If options conflict with recipe guidance, explicit user-edited options should win.

---

# 13. Migration from current architecture

Current architecture:

```text
PromptTemplate
templates/builtin/*.md
template-loader.ts
template-parser.ts
command-map.ts
hardcoded preset commands
```

Future architecture:

```text
packages/shared/src/prompt/
  PromptAsset / PromptRecipe / PromptPrimitiveDefinition
  materializer.ts
  manifest.ts
  transformer-contracts.ts

packages/prompt-workbench/
  external *.recipe.yaml/json
  recipe-loader.ts
  recipe-parser.ts
  recipe-renderer.ts
  generated recipe commands
```

PAM should remain a separate execution runtime, but can adapt shared prompt render manifests into its invocation manifests over time.

## Compatibility strategy

To keep the extension working throughout:

1. Add shared prompt substrate types and deterministic materialization boundaries.
2. Add recipe types and loader alongside current template code.
3. Add shared primitive registry.
4. Add adapter from current templates to recipes temporarily.
5. Add external recipe loading.
6. Generate commands from recipes while preserving hardcoded commands.
7. Convert current built-ins to external recipes.
8. Verify generated commands match current command list.
9. Remove hardcoded command map.
10. Remove built-in templates.
11. Remove compatibility adapter.
12. Later, add PAM adapters only where they preserve PAM's approval/policy/execution boundaries.

---

# 14. Risks and tradeoffs

## Risk: no recipes installed means fewer commands

If no external recipes exist, only core commands remain.

Mitigation:

- good error messages
- `/prompt:workbench` manual primitive mode
- recipe path diagnostics
- optional migration docs

## Risk: recipe schemas become too complex

Structured primitive bundles can become heavy.

Mitigation:

- start with small schema
- allow `improvementGuidance` and `downstreamResponseGuidance` as escape hatches
- keep primitive params simple

## Risk: primitives become another template system

If primitives are just text snippets, they may not add much.

Mitigation:

- give primitives typed params
- render them consistently
- group options around them
- make them composable in UI

## Risk: command generation surprises users

External data creating slash commands can be confusing.

Mitigation:

- require `command.enabled: true`
- show loaded recipe/command inventory
- warn on collisions
- document paths and precedence

## Risk: externalizing recipes causes functionality loss

Mitigation:

- convert current built-ins into global external recipes before removing built-ins
- keep compatibility during transition
- validate command list before deletion

## Risk: shared substrate becomes accidental PAM/runtime coupling

If the shared prompt layer starts importing PAM execution concepts, Prompt Workbench could inherit unnecessary trusted-code or durability assumptions.

Mitigation:

- shared prompt substrate stays headless and deterministic by default
- no dependency from shared prompt code to PAM or Prompt Workbench
- PAM-specific execution, approval, policy, sessions, and manifests remain in PAM
- Prompt Workbench consumes only data-only recipe assets unless explicitly bridging to PAM through draft/approval tools

---

# Implementation plan

No implementation yet. This plan is intentionally incremental and keeps the extension working throughout.

---

## Step 0 — Define the shared prompt substrate boundary

### Goal

Create the headless shared layer that both `prompt-workbench` and PAM can use without depending on each other.

### Files / areas

Create:

- `packages/shared/src/prompt/index.ts`
- `packages/shared/src/prompt/assets.ts`
- `packages/shared/src/prompt/fragments.ts`
- `packages/shared/src/prompt/materializer.ts`
- `packages/shared/src/prompt/manifest.ts`
- `packages/shared/src/prompt/transformers.ts`

Edit:

- `packages/shared/package.json` exports
- `packages/shared/src/index.ts`

### Implementation guidance

Start with types and no behavior-heavy migration:

- prompt asset identity/source/hash metadata
- fragment node shapes for text/ref/section/compose/conditional/truncate
- render context/result/diagnostic/manifest shapes
- artifact/context ref shapes
- transformer contract shapes for optional LLM-backed transformations

Do not move PAM execution logic or Prompt Workbench UI into shared. The shared package should be headless and deterministic by default.

### Acceptance criteria

- Shared prompt substrate exports compile.
- No behavior changes in `prompt-workbench` or PAM.
- Types distinguish materialization from transformation.
- Shared layer has no dependency on `packages/pam` or `packages/prompt-workbench`.

### Validation

```bash
bun test packages/shared/test 2>/dev/null || true
bun run --filter @oneopane/shared tsc --noEmit 2>/dev/null || true
```

---

## Step 1 — Add recipe and primitive type definitions

### Goal

Introduce recipe/primitive terminology and data shapes on top of the shared prompt substrate without changing runtime behavior.

### Files / areas

Create:

- `packages/shared/src/prompt/recipe-types.ts`
- `packages/shared/src/prompt/primitive-types.ts`

Possibly edit:

- `packages/prompt-workbench/types.ts` to re-export or adapt shared types temporarily

### Implementation guidance

Add shared types for:

- `PromptRecipe`
- `RecipeCommandSpec`
- `RecipeOptionsUi`
- `PromptPrimitiveDefinition`
- `PromptPrimitiveApplication`
- `PromptPrimitiveCategory`
- `RecipeLoadResult`
- `RecipeValidationIssue`

Keep existing `PromptTemplate` and `WorkbenchState.template` untouched for now. Prompt Workbench may use aliases/wrappers while migration is underway.

### Acceptance criteria

- New shared types compile.
- No behavior changes.
- Existing commands still register as before.
- No new dependency from shared prompt code to PAM or Prompt Workbench.

### Validation

```bash
npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 \
  --external:@earendil-works/pi-coding-agent \
  --external:@earendil-works/pi-ai \
  --external:@earendil-works/pi-tui \
  --outfile=/tmp/prompt-workbench-check.cjs
```

---

## Step 2 — Add generic primitive registry

### Goal

Create the shared core catalog of typed metadata primitives.

### Files / areas

Create:

- `packages/shared/src/prompt/primitive-registry.ts`

Edit:

- `packages/shared/src/prompt/primitive-types.ts`
- `packages/prompt-workbench/*` only as needed to consume the registry later

### Implementation guidance

Define generic primitives only, such as:

- `capture.clean`
- `capture.resolve-chronology`
- `capture.preserve-literals`
- `intent.extract-objective`
- `scope.define-in-out`
- `scope.permission-mode`
- `prompt.structure-output`
- `prompt.add-acceptance-criteria`
- `prompt.add-verification`
- `prompt.add-downstream-response-guidance`
- `reasoning.surface-risks`
- `review.add-rubric`
- `style.set-verbosity`
- `style.set-tone`

Each primitive should include:

- id
- label
- category
- description
- default params
- metadata guidance

No executable custom primitive loading.

### Acceptance criteria

- Registry can list primitives.
- Registry can validate whether a primitive id exists.
- No behavior changes.
- Registry remains data-only and does not import PAM trusted TypeScript definitions.

### Validation

Add a small runtime smoke check with jiti or node after implementation, e.g. list primitive ids and assert non-empty.

---

## Step 3 — Add recipe parser and validator

### Goal

Parse external recipe files into `PromptRecipe`.

### Files / areas

Create:

- `recipe-parser.ts`

Possibly reuse logic from:

- `template-parser.ts`

### Implementation guidance

Support:

- `.recipe.yaml`
- `.recipe.yml`
- `.recipe.json`

Validate:

- `schemaVersion`
- `id`
- `label`
- `description`
- primitive ids
- primitive params shape, initially shallow
- `command.enabled/name/description`
- defaults use known option keys/values
- `improvementGuidance` and `downstreamResponseGuidance` are strings if present

Do not remove `template-parser.ts`.

### Acceptance criteria

- Valid recipe parses.
- Missing required fields produce clear errors.
- Unknown primitive ids produce clear validation errors.
- Existing extension behavior unchanged.

### Validation

Create temporary sample recipe in `/tmp` and parse it in a smoke command.

---

## Step 4 — Add recipe path resolution

### Goal

Define where recipes are loaded from.

### Files / areas

Create:

- `recipe-paths.ts`
- `recipe-loader.ts`

### Implementation guidance

Implement default search paths:

```text
${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/
~/.pi/agent/prompt-workbench/recipes/
<cwd>/.pi/prompt-workbench/recipes/
```

Also support:

```text
PROMPT_WORKBENCH_RECIPE_PATHS
```

Use last-loaded-wins precedence.

Return both:

- loaded recipes
- diagnostics/errors

Do not wire into commands yet.

### Acceptance criteria

- Loader returns empty map if no paths exist.
- Loader reads valid recipes from default and env paths.
- Higher precedence overrides same recipe id.
- Existing commands still work.

### Validation

Manual:

```bash
mkdir -p /tmp/pw-recipes
# create one valid .recipe.yaml there
PROMPT_WORKBENCH_RECIPE_PATHS=/tmp/pw-recipes node ...
```

Bundle check with esbuild.

---

## Step 5 — Create recipe-to-prompt rendering helpers

### Goal

Render recipe and primitive metadata into deterministic prompt material that can be embedded into the internal improvement prompt.

### Files / areas

Create shared deterministic helpers where generic:

- `packages/shared/src/prompt/recipe-renderer.ts`
- `packages/shared/src/prompt/materializer.ts`

Create prompt-workbench-specific assembly where UI/model-contract-specific:

- `packages/prompt-workbench/recipe-renderer.ts`

Edit later, but not yet:

- `prompt-builder.ts`

### Implementation guidance

Add functions like:

- `renderRecipeImprovementGuidance(recipe)`
- `renderPrimitiveGuidance(recipe.primitives)`
- `renderDownstreamResponseGuidance(recipe)`
- `renderRecipeOptions(recipe, options)`

For now this can be unused.

### Acceptance criteria

- Rendering is deterministic.
- Unknown/disabled primitives are omitted or reported.
- Render results can include diagnostics and source/provenance metadata.
- Existing behavior unchanged.

### Validation

Smoke render a sample recipe and inspect output.

---

## Step 6 — Extend workbench state to support recipes alongside templates

### Goal

Prepare state for recipes without breaking template flows.

### Files / areas

Edit:

- `types.ts`
- `state.ts`

### Implementation guidance

Add optional recipe fields:

```ts
recipeId?: string;
recipe?: PromptRecipe;
primitiveApplications?: PromptPrimitiveApplication[];
```

Keep existing:

```ts
templateId
template
```

Add helper constructors for recipe-backed state, while preserving `createWorkbenchState()`.

Possible new function:

```ts
createRecipeWorkbenchState(...)
```

### Acceptance criteria

- Existing template-backed commands still work.
- Recipe-backed state can be constructed in smoke tests.
- No UI changes yet.

### Validation

Existing bundle check.

---

## Step 7 — Add a recipe-backed prompt builder path

### Goal

Allow generation from recipes while preserving template generation.

### Files / areas

Edit:

- `prompt-builder.ts`

Possibly create:

- `prompt-builder-v2.ts`

### Implementation guidance

Add a new function:

```ts
buildRecipeImprovementPrompt(state, contextXml)
```

It should include:

- core no-execution instructions
- raw capture rules
- correction-note rules
- context rules
- output contract rules
- rendered primitive guidance from the shared materializer
- recipe `improvementGuidance`
- recipe `downstreamResponseGuidance`
- render diagnostics/provenance where useful for debugging, not for default prompt insertion
- options
- raw capture
- correction notes
- current draft
- context

Keep the paths explicit:

```text
shared materialization: recipe/primitives/options/context → deterministic guidance + manifest
prompt-workbench transformation: deterministic guidance + raw capture → improved prompt via model
```

Do not remove `buildImprovementPrompt()` yet.

### Acceptance criteria

- Template path still works.
- Recipe path can build a complete prompt.
- Prompt clearly separates:
  - improvement guidance
  - downstream response guidance
  - output contract
  - materialization diagnostics/provenance versus model-visible user prompt content

### Validation

Smoke print generated recipe prompt and inspect.

---

## Step 8 — Add external recipe pack for current functionality

### Goal

Preserve current behavior without relying on built-in recipes long term.

### Files / areas

External, not extension-shipped:

```text
~/.pi/agent/prompt-workbench/recipes/
```

Create external recipe files corresponding to current built-ins:

- `prd.recipe.yaml`
- `coding-agent-request.recipe.yaml`
- `dictation-cleanup.recipe.yaml`
- `concise-instruction.recipe.yaml`
- `acceptance-criteria.recipe.yaml`
- `questions-assumptions.recipe.yaml`
- `first-principles-analysis.recipe.yaml`
- `design-architecture-request.recipe.yaml`
- `read-only-investigation.recipe.yaml`

### Implementation guidance

Convert current `templates/builtin/*.md` bodies into:

- `improvementGuidance`
- `downstreamResponseGuidance`
- primitive bundle
- defaults
- command specs

For example, PRD recipe command:

```yaml
command:
  enabled: true
  name: prompt:prd
```

### Acceptance criteria

- Recipe loader finds all migrated recipes.
- Loaded recipe ids cover current preset functionality.
- No repository built-ins removed yet.

### Validation

Run recipe loader smoke check and confirm loaded ids.

---

## Step 9 — Add manifest-generated command registration in parallel

### Goal

Register recipe commands while keeping hardcoded commands.

### Files / areas

Edit:

- `index.ts`

Create:

- `recipe-commands.ts`

### Implementation guidance

On extension startup:

1. Load recipes from paths.
2. For each recipe with `command.enabled`, register command.
3. Generated command uses recipe-backed state and recipe prompt builder.
4. Keep existing `PROMPT_PRESET_COMMANDS` registration for now.
5. If a generated command collides with an existing hardcoded command, initially skip generated command and notify/log diagnostic.

This preserves behavior while testing recipe command generation.

### Acceptance criteria

- Existing hardcoded commands still exist.
- Non-conflicting external recipe commands register.
- Collision diagnostics are understandable.
- Generated command can run end-to-end for a test recipe.

### Validation

Manual:

```text
/reload
/prompt:
```

Check command list.

Bundle check.

---

## Step 10 — Switch preset commands to recipe-backed execution when recipe exists

### Goal

Start using external recipes for current commands while keeping fallback compatibility.

### Files / areas

Edit:

- `index.ts`
- `command-map.ts` maybe
- `template-loader.ts` only if needed

### Implementation guidance

For current preset commands:

- If an external recipe provides that command, use recipe-backed flow.
- Else fall back to current template-backed flow.

This keeps commands working even if recipes are missing.

### Acceptance criteria

- `/prompt:prd` uses external PRD recipe when installed.
- `/prompt:prd` still works via legacy template fallback if recipe missing.
- User-visible behavior remains similar.

### Validation

Test both cases:

1. With external recipes present.
2. Temporarily move recipe dir aside and verify fallback.

---

## Step 11 — Rename UI concepts from template to recipe

### Goal

Move user-facing terminology to “recipe.”

### Files / areas

Edit or create:

- `ui/template-picker.ts` → eventually `ui/recipe-picker.ts`
- `ui/workbench-overlay.ts`
- `ui/preview-overlay.ts`
- `README.md`
- `docs/manual-validation.md`

### Implementation guidance

Keep compatibility wrapper:

```ts
pickTemplate()
```

if needed internally, but UI should say:

```text
Recipe
Choose recipe
Change recipe
```

Do not remove template code yet.

### Acceptance criteria

- UI uses “recipe” for recipe-backed flows.
- Legacy template fallback still works.
- Docs explain recipe concept.

### Validation

Manual interactive workbench check.

---

## Step 12 — Implement manifest-driven options grouping

### Goal

Let recipes control options UI layout.

### Files / areas

Edit:

- `ui/options-panel.ts`
- `types.ts` / `recipe-types.ts`
- `options.ts`

### Implementation guidance

Add option panel support for:

```ts
recipe.optionsUi.groups
```

Fallback to current flat options list if no recipe grouping exists.

Initially only group existing `ImproveOptions`.

Primitive param UI can come later.

### Acceptance criteria

- Recipe with `optionsUi.groups` displays grouped options.
- Recipe without groups still displays usable options.
- Existing options still update state correctly.

### Validation

Create test recipe with two groups and manually inspect options UI.

---

## Step 13 — Add manual primitive composition mode

### Goal

Allow using primitives without a recipe.

### Files / areas

Create:

- `ui/primitive-composer.ts`

Edit:

- `ui/workbench-overlay.ts`
- `index.ts`
- `state.ts`

### Implementation guidance

In `/prompt:workbench`, add entry:

```text
Compose primitives manually
```

User can:

- select primitives from registry
- toggle them
- adjust basic options
- optionally enter improvement guidance
- optionally enter downstream response guidance

Create ephemeral recipe-backed state.

### Acceptance criteria

- User can generate improved prompt without selecting external recipe.
- Manual primitive composition uses recipe prompt builder.
- No external recipe required.

### Validation

Manual:

```text
/prompt:workbench rough notes
```

Choose manual primitive mode and generate.

---

## Step 14 — Separate improved prompt from workbench notes

### Goal

Make accept insert only the improved prompt.

### Files / areas

Edit:

- `parser.ts`
- `types.ts`
- `state.ts`
- `ui/preview-overlay.ts`
- `editor-actions.ts`
- possibly `index.ts`

### Implementation guidance

Ensure state stores:

```ts
parsedOutput.improvedPrompt
parsedOutput.assumptions
parsedOutput.questions
parsedOutput.changeLog
```

But accept uses only:

```ts
parsedOutput.improvedPrompt
```

Preview may still display notes separately.

Avoid using composed prompt+notes as `currentDraft` for insertion.

### Acceptance criteria

- Enter/accept inserts only improved prompt.
- Preview still shows assumptions/questions/change log if present.
- Copy actions can optionally copy notes, but default copy should copy prompt only.

### Validation

Use mocked model output with all tags and verify editor insertion is prompt-only.

---

## Step 15 — Promote recipe-backed flow as primary

### Goal

Make recipes the primary architecture while keeping fallback.

### Files / areas

Edit:

- `index.ts`
- `prompt-builder.ts`
- `state.ts`
- UI files

### Implementation guidance

Default flows:

- `/prompt:workbench`: recipe/manual primitive first
- `/prompt:improve`: generic primitive pipeline
- generated commands: recipe-backed
- legacy template fallback only for missing migrated recipes during transition

### Acceptance criteria

- All migrated external recipe commands work.
- Generic `/prompt:improve` works without external recipes.
- `/prompt:workbench` works with and without recipes.

### Validation

Manual command matrix:

```text
/prompt:improve ...
/prompt:workbench ...
/prompt:prd ...
/prompt:dictation ...
/prompt:investigate ...
```

---

## Step 16 — Remove hardcoded command map after parity

### Goal

Eliminate hardcoded domain command architecture.

### Files / areas

Remove or stop using:

- `command-map.ts`

Edit:

- `index.ts`

### Implementation guidance

Only register:

- core commands
- generated recipe commands

Do not hardcode PRD/dictation/etc.

### Acceptance criteria

- With external recipe pack installed, current command set still appears.
- Without external recipe pack, only core commands appear.
- No hardcoded domain recipe ids remain in source.

### Validation

```bash
rg "prompt:prd|prompt:dictation|coding-agent-request|read-only-investigation" .
```

Expected: only docs/migration references, not runtime hardcoding.

---

## Step 17 — Remove built-in templates from extension

### Goal

Satisfy “no built-in domain recipes shipped in extension.”

### Files / areas

Remove:

- `templates/builtin/*.md`

Possibly remove or deprecate:

- `template-loader.ts`
- `template-parser.ts`

### Implementation guidance

Only remove after external recipes preserve functionality.

If keeping parser for legacy migration, move it behind explicit compatibility docs and ensure no built-in data remains.

### Acceptance criteria

- Extension repository contains no domain recipe/template files.
- External recipe pack still provides current commands.
- Extension works without built-ins.

### Validation

```bash
find templates -type f
rg "templates/builtin|PromptTemplate|template-loader|template-parser" .
```

Expected: no active runtime dependency, except migration docs if retained.

---

## Step 18 — Update documentation

### Goal

Document the new architecture and migration.

### Files / areas

Edit:

- `README.md`
- `docs/manual-validation.md`

Create:

- `docs/recipes.md`
- `docs/primitives.md`
- `docs/migration-to-recipes.md`

### Implementation guidance

Document:

- what recipes are
- where recipes live
- how command generation works
- no built-in domain recipes
- how to install/create recipe packs
- the shared prompt substrate and why Prompt Workbench and PAM do not depend on each other
- the materialization vs transformation distinction
- trust boundaries between data-only recipes and PAM trusted TypeScript definitions
- the safe bridge flow for drafting PAM agents/subagents without executing them directly
- difference between improvement guidance and downstream response guidance
- primitive catalog
- manual primitive composition
- output contract
- prompt-only insertion behavior

### Acceptance criteria

- User can create a recipe from docs.
- User can understand why `/prompt:prd` exists only if recipe installed.
- Docs clearly say workbench does not execute downstream tasks.

### Validation

Read docs end-to-end and follow manual recipe creation steps.

---

## Step 19 — Full validation pass

### Goal

Confirm migration preserved functionality and clarified behavior.

### Areas

- command registration
- recipe loading
- generated commands
- manual primitive mode
- output parsing
- prompt-only insertion
- no built-in recipes
- docs

### Validation commands

Bundle:

```bash
npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 \
  --external:@earendil-works/pi-coding-agent \
  --external:@earendil-works/pi-ai \
  --external:@earendil-works/pi-tui \
  --outfile=/tmp/prompt-workbench-check.cjs
```

Search for hardcoded domains:

```bash
rg "prompt:prd|prompt:dictation|prompt:investigate|templates/builtin|command-map" .
```

Manual Pi validation:

```text
/reload
/prompt:
```

Check:

- core commands always exist
- generated recipe commands exist when external recipes are installed
- generated recipe commands disappear when recipe files are removed
- `/prompt:workbench` manual primitive mode works without recipes
- accept inserts only improved prompt
- downstream task is not executed

---

# Final recommended target architecture

```text
packages/shared/src/prompt/
  index.ts
  assets.ts
  fragments.ts
  primitive-types.ts
  primitive-registry.ts
  recipe-types.ts
  recipe-parser.ts
  recipe-renderer.ts
  materializer.ts
  manifest.ts
  transformers.ts

packages/prompt-workbench/
  index.ts
  capture.ts
  context.ts
  model.ts
  parser.ts
  prompt-builder.ts
  recipe-loader.ts
  recipe-commands.ts
  options.ts
  state.ts
  ui/
    recipe-picker.ts
    primitive-composer.ts
    options-panel.ts
    workbench-overlay.ts
    preview-overlay.ts

packages/pam/
  keeps owning typed agents, trusted TypeScript prompt fragments,
  policies, approval, invocation manifests, sessions, and execution.
  It may later adapt shared PromptRenderManifest data into PAM manifests.
```

External data:

```text
~/.pi/agent/prompt-workbench/recipes/
  prd.recipe.yaml
  coding-agent-request.recipe.yaml
  read-only-investigation.recipe.yaml
  ...
```

Core invariant:

> `prompt-workbench` prepares prompts/artifacts. Recipes shape prompt preparation. The shared prompt substrate materializes prompt assets. PAM executes approved agents/programs. Prompt Workbench never executes the downstream task.
