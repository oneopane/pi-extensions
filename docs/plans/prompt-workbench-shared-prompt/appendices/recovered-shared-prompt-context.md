Below is the recovered design context for the proposed `packages/shared/src/prompt/` substrate.

## Executive summary

`packages/shared/src/prompt/` should be a **headless prompt asset/materialization library** shared by Prompt Workbench and PAM.

Firm core invariant:

```text
Prompt Workbench prepares prompts/artifacts.
PAM executes approved agents/programs.
shared/src/prompt materializes prompt assets and records provenance.
```

It should **not** become:
- a Prompt Workbench UI layer,
- a PAM runtime,
- a model invocation layer,
- a trusted-code execution system.

---

# 1. Intended purpose and boundaries

## What `packages/shared/src/prompt/` should own

Firm:

```text
shared/src/prompt owns:
- serializable prompt asset types
- recipe/primitive data model
- prompt fragment data model
- deterministic materialization
- prompt render diagnostics
- prompt render manifests/provenance
- artifact/context ref metadata
- transformation contract types
```

It should answer:

```text
Given prompt assets + options + refs + bounded context,
what prompt/artifact text should be rendered,
and what provenance/diagnostics describe that render?
```

## What it should not own

Firm:

```text
shared/src/prompt must not own:
- Pi UI
- command registration
- editor capture/apply
- model/auth/streaming
- PAM agents/runs/invocations/sessions
- PAM policy enforcement
- approval workflow
- arbitrary executable recipe code
- trusted TypeScript callback execution
```

## Difference from Prompt Workbench

Prompt Workbench is the **product surface**:

```text
capture rough user notes
  → choose recipe/options/context
  → build model prompt
  → call active model
  → parse improved prompt
  → preview/edit/refine
  → insert/copy prompt
```

`shared/src/prompt` is the **headless substrate** underneath parts of that:

```text
recipe/primitives/options/context refs
  → deterministic guidance/rendered material
  → render manifest
```

Prompt Workbench still owns:
- `/prompt:*` commands,
- overlays,
- model call via `pi-ai`,
- current XML-like improved-prompt parser,
- editor replacement/copy behavior.

## Difference from PAM

PAM is an execution/orchestration runtime:

```text
typed agent definition + typed input + policy + model/tools
  → rendered system/task prompt
  → Pi session invocation
  → structured output
  → durable manifest/run/task/invocation state
```

`shared/src/prompt` should help with prompt materialization/provenance, but PAM still owns:
- typed agents,
- trusted TypeScript definitions,
- policies,
- approval,
- sessions,
- runs/tasks/invocations,
- `pam_final_output`,
- durable manifests.

## Data-only / deterministic / headless?

Firm for v1:

```text
Assets: serializable data.
Materializer: deterministic given explicit inputs/resolvers.
Core package: headless, no UI, no model calls.
Recipes/primitives: data-only, no arbitrary code execution.
```

Tentative:

- The substrate may define **opaque trusted-code refs** for PAM to adapt later, but shared must not execute them.
- Resolver callbacks may be accepted at render time, but they are not part of the serializable asset model.

---

# 2. Relationship to existing code

## Prompt Workbench current template system

Current files:

```text
packages/prompt-workbench/types.ts
packages/prompt-workbench/template-loader.ts
packages/prompt-workbench/template-parser.ts
packages/prompt-workbench/prompt-builder.ts
packages/prompt-workbench/templates/builtin/*.md
```

Current `PromptTemplate` roughly maps to recipe:

```ts
PromptTemplate.id           → PromptRecipe.id
PromptTemplate.label        → PromptRecipe.label
PromptTemplate.description  → PromptRecipe.description
PromptTemplate.defaultOptions → PromptRecipe.defaults
PromptTemplate.selectionHints → PromptRecipe.selectionHints/tags
PromptTemplate.body         → improvementGuidance and/or downstreamResponseGuidance
PromptTemplate.sourcePath   → loaded asset source metadata
```

Recommended migration:

1. Add shared recipe types.
2. Keep `PromptTemplate` working.
3. Add adapter:

```ts
function templateToRecipe(template: PromptTemplate): PromptRecipe
```

4. Update `prompt-builder.ts` to consume rendered recipe material.
5. Later remove built-in templates after external recipe pack parity.

## PAM’s existing prompt DSL

Current PAM file:

```text
packages/pam/src/sdk/prompt.ts
```

It defines a trusted TypeScript-oriented DSL:

```ts
prompt.text(...)
prompt.ref(...)
prompt.file(...)
prompt.template(ctx => ...)
prompt.section(...)
prompt.compose(...)
prompt.when(predicateFn, ...)
prompt.map(...)
```

Important: PAM’s current `PromptFragment` includes functions:

```ts
{ kind: "template"; render: (ctx) => string | Promise<string> }
{ kind: "when"; predicate: (ctx) => boolean | Promise<boolean> }
{ kind: "map"; renderItem: (...) => PromptFragment }
```

Those are **trusted code hooks**.

Firm decision:

```text
Do not move PAM's PromptFragment wholesale into shared v1.
```

Recommended relationship:

```text
shared PromptFragment = serializable/data-safe subset
PAM PromptFragment = trusted TypeScript DSL remains in PAM
```

Later, adapters can be added:

```ts
shared fragment → PAM fragment
PAM fragment → shared fragment, only for serializable subset
```

Unsupported PAM fragments should remain opaque or PAM-only:

```text
prompt.template(fn)  // PAM-only
prompt.when(fn)      // PAM-only unless converted to data condition
prompt.map(fn)       // PAM-only unless converted to data map form
```

## Current shared package constraints

Current `packages/shared/package.json`:

```json
{
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./improvement": "./src/improvement/index.ts",
    "./forms": "./src/forms/index.ts",
    "./toolbox": "./src/toolbox/index.ts",
    "./storage": "./src/storage/index.ts",
    "./pi": "./src/pi/index.ts"
  },
  "dependencies": {
    "@earendil-works/pi-coding-agent": "0.74.1",
    "@earendil-works/pi-tui": "0.74.1",
    "typebox": "^1.1.24"
  }
}
```

Implications:

- Add export:

```json
"./prompt": "./src/prompt/index.ts"
```

- Avoid adding `pi-ai` to shared.
- Avoid importing PAM or Prompt Workbench from shared.
- Reuse existing simple schema validation style if useful, e.g. `packages/shared/src/forms/validation.ts`.

---

# 3. Exact v1 object model

Below is a proposed concrete v1 model.

## JSON primitives

```ts
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
```

## `PromptAsset`

Firm concept, tentative exact shape.

```ts
export type PromptAssetType =
  | "recipe"
  | "snippet"
  | "primitive-pack";

export interface PromptAssetBase {
  schemaVersion: string;
  assetType: PromptAssetType;
  id: string;
  label?: string;
  description?: string;
  tags?: string[];
  metadata?: Record<string, Json>;
}
```

Loaded-source metadata should probably be separate from raw asset contents:

```ts
export interface PromptAssetSource {
  scope: "builtin" | "global" | "project" | "env" | "memory";
  path?: string;
  uri?: string;
  sha256?: string;
  loadedAt?: string;
}
```

## `PromptRecipe`

Firm concept.

Recommended schema version:

```text
prompt.recipe.v1
```

Migration note: parser may accept old/proposal value `prompt-workbench.recipe.v1` as alias.

```ts
export interface PromptRecipe extends PromptAssetBase {
  schemaVersion: "prompt.recipe.v1";
  assetType: "recipe";

  command?: RecipeCommandSpec;

  primitives?: PromptPrimitiveApplication[];

  /**
   * Generic option defaults.
   * Prompt Workbench validates these against ImproveOptions.
   * Shared should only validate shape unless caller supplies option schema.
   */
  defaults?: Record<string, Json>;

  optionsUi?: RecipeOptionsUi;

  /**
   * Guidance for the transformation process.
   * This tells Prompt Workbench how to improve the raw capture.
   */
  improvementGuidance?: string;

  /**
   * Guidance that should be embedded into the improved downstream prompt.
   * This describes what the later model/user should do, not what Workbench does now.
   */
  downstreamResponseGuidance?: string;

  /**
   * Optional deterministic fragments for advanced recipes.
   * Tentative for v1; useful if recipes need more than plain guidance strings.
   */
  fragments?: PromptFragment[];

  selectionHints?: string[];
}
```

```ts
export interface RecipeCommandSpec {
  enabled: boolean;
  name?: string; // default: prompt:<recipe.id>
  description?: string;
}
```

```ts
export interface RecipeOptionsUi {
  groups?: Array<{
    id: string;
    label: string;
    options?: string[];
    primitiveParams?: Array<{
      primitive: string;
      param: string;
    }>;
  }>;
}
```

## `PromptFragment`

Firm: shared fragment must be serializable/data-safe.

```ts
export type PromptFragment =
  | PromptTextFragment
  | PromptRefFragment
  | PromptSectionFragment
  | PromptComposeFragment
  | PromptJoinFragment
  | PromptFirstAvailableFragment
  | PromptDedupeFragment
  | PromptTruncateFragment
  | PromptArtifactFragment
  | PromptConditionalFragment;
```

```ts
export interface PromptTextFragment {
  kind: "text";
  text: string;
}

export interface PromptRefFragment {
  kind: "ref";
  id: string;
  optional?: boolean;
}

export interface PromptSectionFragment {
  kind: "section";
  title: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  fragments: PromptFragment[];
}

export interface PromptComposeFragment {
  kind: "compose";
  fragments: PromptFragment[];
  separator?: string; // default "\n\n"
}

export interface PromptJoinFragment {
  kind: "join";
  fragments: PromptFragment[];
  separator: string;
}

export interface PromptFirstAvailableFragment {
  kind: "firstAvailable";
  fragments: PromptFragment[];
}

export interface PromptDedupeFragment {
  kind: "dedupe";
  fragments: PromptFragment[];
}

export interface PromptTruncateFragment {
  kind: "truncate";
  maxBytes: number;
  marker?: string; // default "\n[truncated]"
  fragment: PromptFragment;
}

export interface PromptArtifactFragment {
  kind: "artifact";
  ref: PromptArtifactRef;
  include?: "metadata" | "content";
  maxBytes?: number;
}

export interface PromptConditionalFragment {
  kind: "when";
  condition: PromptCondition;
  fragment: PromptFragment;
}
```

Data condition, no functions:

```ts
export type PromptCondition =
  | { op: "optionTruthy"; key: string }
  | { op: "optionEquals"; key: string; value: Json }
  | { op: "variableTruthy"; key: string }
  | { op: "variableEquals"; key: string; value: Json }
  | { op: "not"; condition: PromptCondition }
  | { op: "all"; conditions: PromptCondition[] }
  | { op: "any"; conditions: PromptCondition[] };
```

Tentative: v1 can omit condition fragments if implementation wants a smaller first slice.

## `PromptPrimitiveDefinition`

Firm concept.

```ts
export type PromptPrimitiveCategory =
  | "capture"
  | "intent"
  | "scope"
  | "downstream"
  | "reasoning"
  | "review"
  | "style";

export interface PromptPrimitiveDefinition {
  schemaVersion: "prompt.primitive.v1";
  id: string;
  label: string;
  category: PromptPrimitiveCategory;
  description: string;

  /**
   * JSON Schema-ish object. Should be serializable.
   */
  paramsSchema?: Json;

  defaultParams?: Record<string, Json>;

  /**
   * Guidance for the prompt-improvement transformation.
   */
  improvementGuidance: string;

  /**
   * Guidance to put into the downstream prompt.
   */
  downstreamPromptGuidance?: string;

  tags?: string[];

  /**
   * Optional metadata for UI grouping/conflict handling.
   */
  optionDependencies?: string[];
  repeatable?: boolean;
}
```

## `PromptPrimitiveApplication`

```ts
export interface PromptPrimitiveApplication {
  id: string;
  enabled?: boolean; // default true
  params?: Record<string, Json>;

  /**
   * Optional user/project override params layered over recipe params.
   */
  userParams?: Record<string, Json>;
}
```

Param merge order:

```text
primitive.defaultParams
  → recipe primitive params
  → user-edited primitive params
```

## `PromptRenderContext`

Separate serializable context from resolver services.

```ts
export interface PromptRenderContext {
  schemaVersion?: "prompt.render_context.v1";

  input?: Json;
  variables?: Record<string, Json>;
  options?: Record<string, Json>;

  refs?: Record<string, PromptFragment | PromptAssetBase>;
  artifacts?: Record<string, PromptArtifactRef>;

  budgets?: {
    maxBytes?: number;
    maxContextBytes?: number;
    defaultFragmentMaxBytes?: number;
  };

  policy?: {
    onMissingRef?: "warn" | "error" | "omit";
    onBudgetExceeded?: "truncate" | "error" | "omit";
    trustMode?: "mark-untrusted" | "omit-untrusted" | "allow";
  };
}
```

Non-serializable injected services:

```ts
export interface PromptRenderServices {
  resolveRef?: (id: string) => Promise<PromptFragment | undefined> | PromptFragment | undefined;
  readArtifact?: (ref: PromptArtifactRef, maxBytes?: number) =>
    Promise<PromptResolvedArtifact> | PromptResolvedArtifact;
}
```

## `PromptRenderResult`

```ts
export interface PromptRenderResult {
  text: string;
  diagnostics: PromptRenderDiagnostic[];
  manifest: PromptRenderManifest;
}
```

```ts
export interface PromptRenderDiagnostic {
  severity: "info" | "warning" | "error";
  code:
    | "unknown-ref"
    | "cycle-detected"
    | "invalid-primitive-params"
    | "budget-exceeded"
    | "artifact-unavailable"
    | "content-truncated"
    | "disabled-primitive"
    | "unsupported-fragment"
    | string;
  message: string;
  path?: string;
  refId?: string;
}
```

## `PromptRenderManifest`

Firm concept, exact fields tentative.

```ts
export interface PromptRenderManifest {
  schemaVersion: "prompt.render_manifest.v1";

  rendererVersion: string;

  rootAsset?: {
    id: string;
    assetType: string;
    source?: PromptAssetSource;
  };

  inputHash?: string;
  optionsHash?: string;
  outputSha256: string;
  outputBytes: number;

  assetRefs: Array<{
    id: string;
    assetType?: string;
    source?: PromptAssetSource;
    sha256?: string;
  }>;

  primitiveApplications?: Array<{
    id: string;
    enabled: boolean;
    paramsHash?: string;
  }>;

  artifactRefs: PromptArtifactRef[];

  truncations: Array<{
    path?: string;
    refId?: string;
    originalBytes?: number;
    renderedBytes: number;
    maxBytes: number;
    marker?: string;
  }>;

  diagnostics: PromptRenderDiagnostic[];

  /**
   * Non-deterministic metadata; should not be included in outputSha256.
   */
  generatedAt?: string;
}
```

## `PromptArtifactRef`

```ts
export type PromptArtifactRefType =
  | "inline"
  | "file"
  | "session"
  | "artifact"
  | "context";

export interface PromptArtifactRef {
  type: PromptArtifactRefType;
  id?: string;

  path?: string;
  uri?: string;

  title?: string;
  mimeType?: string;
  sha256?: string;
  sizeBytes?: number;

  trust?: "trusted" | "untrusted";

  /**
   * Only for small inline snippets.
   * Large content should stay external and be read through resolver.
   */
  content?: string;

  maxBytes?: number;
}
```

## `PromptTransformerContract`

Firm concept, exact parser support tentative.

```ts
export interface PromptTransformerContract {
  schemaVersion: "prompt.transformer_contract.v1";
  id: string;
  label?: string;
  description?: string;

  purpose:
    | "prompt-improvement"
    | "artifact-generation"
    | "agent-spec-drafting"
    | string;

  instructions?: PromptFragment[];

  output:
    | XmlTagTransformerOutput
    | JsonTransformerOutput;
}
```

Current Prompt Workbench maps naturally to XML tags:

```ts
export interface XmlTagTransformerOutput {
  kind: "xml-tags";
  requiredTags: Array<{
    tag: string;
    field: string;
  }>;
  optionalTags?: Array<{
    tag: string;
    field: string;
  }>;
}

export interface JsonTransformerOutput {
  kind: "json";
  schema: Json;
}
```

Prompt Workbench default:

```ts
export const promptWorkbenchImproveContract: PromptTransformerContract = {
  schemaVersion: "prompt.transformer_contract.v1",
  id: "prompt-workbench.improve.v1",
  purpose: "prompt-improvement",
  output: {
    kind: "xml-tags",
    requiredTags: [{ tag: "improved_prompt", field: "improvedPrompt" }],
    optionalTags: [
      { tag: "workbench_notes", field: "workbenchNotes" },
      { tag: "assumptions", field: "assumptions" },
      { tag: "questions", field: "questions" },
      { tag: "change_log", field: "changeLog" },
    ],
  },
};
```

---

# 4. Materialization model

## Meaning

Firm:

```text
Deterministic materialization means:
same assets + same options + same resolved refs + same budgets
→ same rendered text + same diagnostics + same content hashes.
```

No:
- model calls,
- tool calls,
- random IDs,
- current time in render hash,
- filesystem reads unless done through explicit resolver.

## Inputs

```ts
materializePrompt(
  fragmentOrRecipe: PromptFragment | PromptRecipe,
  context: PromptRenderContext,
  services?: PromptRenderServices
): Promise<PromptRenderResult>
```

## Outputs

```text
rendered text
diagnostics/warnings/errors
render manifest with refs/hashes/truncations
```

## Fragment composition

Rules:

- `text`: returns text.
- `compose`: renders children, filters empty, joins with `separator ?? "\n\n"`.
- `section`: renders body and prefixes Markdown heading.
- `ref`: resolves by ID from `context.refs` or `services.resolveRef`.
- `truncate`: byte truncates child render.
- `artifact`: renders metadata or bounded content via resolver.
- `when`: evaluates data condition against options/variables.

## Refs/files/context

Firm:

- Shared should represent refs.
- Shared should not assume permission to read arbitrary files.
- Reads happen only through injected resolver.

Example:

```ts
{
  kind: "artifact",
  ref: {
    type: "file",
    path: "docs/foo.md",
    trust: "untrusted",
    sha256: "..."
  },
  include: "content",
  maxBytes: 4096
}
```

## Truncation/context budgeting

Use byte budgets, not character budgets, because manifests/hashes should be precise.

Suggested policies:

```ts
onBudgetExceeded: "truncate" | "error" | "omit"
```

Truncation manifest records:

```ts
{
  refId: "session-tail",
  originalBytes: 25000,
  renderedBytes: 4096,
  maxBytes: 4096
}
```

## Diagnostics

Examples:

```text
unknown-ref
cycle-detected
artifact-unavailable
content-truncated
budget-exceeded
invalid-primitive-params
unsupported-fragment
```

Diagnostics should be returned, not thrown, unless policy says error.

## Manifest provenance

Include:

- root asset ID/type/source/hash,
- recipe ID/version,
- primitive IDs and params hash,
- option hash,
- context/artifact refs,
- source file paths and sha256 where known,
- output hash,
- truncations,
- diagnostics,
- renderer version.

Do **not** store large raw artifact contents in manifest.

---

# 5. Transformation model

## What is transformation?

Transformation is the LLM-backed step:

```text
deterministic materialized guidance + raw capture + output contract
  → model call
  → generated artifact/prompt
```

## Difference from materialization

```text
materialization = deterministic, no LLM
transformation = probabilistic/model-backed
```

## Shared or Prompt Workbench-specific?

Firm:

- Shared should define **contract types**.
- Prompt Workbench should own actual model invocation and current parser behavior.

Tentative:

- Shared may include small generic helpers for XML-tag extraction if they stay product-neutral.
- Prompt Workbench should keep `ParsedImproveOutput` and final insert/copy semantics.

## Relation to current XML-like parser

Current Prompt Workbench parser handles:

```xml
<improved_prompt>...</improved_prompt>
<assumptions>...</assumptions>
<questions>...</questions>
<change_log>...</change_log>
```

Shared contract should describe this shape, not necessarily own the parser.

Important implementation note:

Prompt Workbench should eventually separate:

```text
parsedOutput.improvedPrompt   // default insert
parsedOutput.assumptions      // preview notes only
parsedOutput.questions        // preview notes only
parsedOutput.changeLog        // preview notes only
```

Default accept should insert only `improvedPrompt`.

---

# 6. Primitive model

## Semantics

Primitives are typed prompt-preparation operations.

They are more than raw snippets because they include:

```text
id
category
description
params schema
default params
improvement guidance
downstream guidance
UI/option metadata
repeatability/conflict metadata
```

But v1 primitives are **not executable code**.

They render to deterministic guidance.

## Initial primitive categories and IDs

Firm intended generic categories:

### Capture

```text
capture.clean
capture.resolve-chronology
capture.preserve-literals
capture.extract-current-intent
```

### Intent/framing

```text
intent.extract-objective
intent.classify-downstream-task
intent.define-audience
intent.define-deliverable
```

### Scope/constraint

```text
scope.define-in-out
scope.extract-non-goals
scope.permission-mode
scope.add-safety-constraints
```

### Downstream prompt-shaping

```text
prompt.structure-output
prompt.add-acceptance-criteria
prompt.add-verification
prompt.add-evidence-requirement
prompt.add-downstream-response-guidance
```

### Reasoning

```text
reasoning.decompose
reasoning.compare-alternatives
reasoning.surface-risks
reasoning.generate-hypotheses
```

### Review

```text
review.add-rubric
review.add-severity
review.require-findings-evidence
```

### Style

```text
style.set-verbosity
style.set-tone
style.preserve-user-voice
style.prefer-checklist
```

Note: the proposal example used `product.frame-requirements`. That is likely **not** a core v1 primitive. It belongs in a future domain primitive pack, or its guidance should live in an external recipe’s `improvementGuidance`.

## Param validation

Recommended:

- `paramsSchema` is JSON Schema-ish.
- Validate with existing shared simple validator or new prompt-specific validator.
- Unknown params should warn or error depending parser strictness.

Param merge:

```text
defaultParams
  → recipe params
  → user params
```

## Rendering primitive guidance

Example render:

```md
## Primitive: capture.resolve-chronology

Use latest-note-wins chronology resolution.

Params:
- latestWins: true
```

Render should separate:

```text
improvement guidance
downstream prompt guidance
```

## Conflict rules

Firm priority from proposal:

```text
1. Correction notes
2. Explicit latest raw-capture intent
3. User-edited options / primitive params
4. Recipe defaults
5. Core defaults
6. Context
```

Tentative duplicate primitive policy:

```text
non-repeatable primitive duplicated → warning; last enabled application wins
repeatable primitive duplicated → render all in order
disabled primitive → omit, record diagnostic
```

---

# 7. Recipe model

## Exact v1 recipe schema

Recommended YAML/JSON:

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

## Relation to `PromptAsset`

A recipe is a prompt asset:

```ts
PromptRecipe extends PromptAssetBase
```

## Where recipe parsing belongs

Recommended split:

```text
shared/src/prompt:
  parse/validate recipe object/string into PromptRecipe

prompt-workbench:
  path discovery
  env var handling
  user/project precedence
  command registration
```

Reason:

- Schema validation is reusable.
- Recipe path semantics are Prompt Workbench product behavior.

## YAML parsing open question

Current shared package does not depend on `yaml`.

Options:

1. Shared parser accepts only already-parsed objects + JSON strings. Prompt Workbench handles YAML.
2. Add `yaml` dependency to shared.
3. Copy current optional YAML loading strategy from Prompt Workbench.

Tentative recommendation:

```text
v1: shared validates parsed objects and JSON; Prompt Workbench owns YAML file parsing.
```

## Mapping current templates

For current `templates/builtin/*.md`:

```text
frontmatter id/label/description → recipe id/label/description
defaultOptions → defaults
selectionHints → selectionHints/tags
body → improvementGuidance initially
```

Later manually split template body:

```text
instructions about how to interpret raw capture → improvementGuidance
instructions to put into final prompt → downstreamResponseGuidance
```

---

# 8. Trust and coupling boundaries

Firm:

```text
Prompt Workbench must never import PAM runtime/types for normal prompt prep.
PAM must not depend on Prompt Workbench.
shared/src/prompt must not import PAM or Prompt Workbench.
```

## Prevent Prompt Workbench inheriting PAM concerns

- Recipes are data-only.
- No TypeScript recipe modules in Prompt Workbench v1.
- “Draft PAM agent” recipe outputs an artifact/spec; it does not create/run agent directly unless user explicitly invokes PAM tools.

Safe bridge:

```text
Prompt Workbench prepares AgentSpec
PAM pam_create_agent creates draft
PAM approval activates revision
PAM executes
```

## Can shared represent trusted-code refs?

Tentative yes, but only opaquely:

```ts
interface TrustedCodePromptRef {
  type: "trusted-code-ref";
  id: string;
  owner: "pam";
}
```

Shared may record/render metadata like:

```text
[trusted prompt ref: pam:agent-system]
```

But shared must not execute it.

---

# 9. Implementation plan details

## Recommended file layout

```text
packages/shared/src/prompt/
  index.ts
  types.ts                 # Json, common IDs/version types
  assets.ts                # PromptAssetBase, source refs
  fragments.ts             # PromptFragment union
  conditions.ts            # data-only PromptCondition evaluator
  artifacts.ts             # PromptArtifactRef
  diagnostics.ts           # diagnostic types/helpers
  manifest.ts              # PromptRenderManifest
  materializer.ts          # materializePrompt()
  primitive-types.ts       # PromptPrimitiveDefinition/Application
  primitive-registry.ts    # built-in generic primitive catalog
  recipe-types.ts          # PromptRecipe, options UI, command spec
  recipe-parser.ts         # validate parsed recipe object
  recipe-renderer.ts       # render recipe + primitive guidance
  transformers.ts          # PromptTransformerContract
  hash.ts                  # stable stringify/hash helpers if needed
```

Exports:

```ts
// packages/shared/src/prompt/index.ts
export * from "./types";
export * from "./assets";
export * from "./fragments";
export * from "./artifacts";
export * from "./diagnostics";
export * from "./manifest";
export * from "./materializer";
export * from "./primitive-types";
export * from "./primitive-registry";
export * from "./recipe-types";
export * from "./recipe-parser";
export * from "./recipe-renderer";
export * from "./transformers";
```

`packages/shared/package.json`:

```json
"exports": {
  ".": "./src/index.ts",
  "./prompt": "./src/prompt/index.ts"
}
```

`packages/shared/src/index.ts`:

```ts
export * as prompt from "./prompt/index";
```

## Order of implementation

Recommended:

1. Add shared prompt types only.
2. Add fragment materializer for text/compose/section/ref/truncate.
3. Add diagnostics + manifest/hash.
4. Add primitive types + registry.
5. Add recipe types + parser/validator.
6. Add recipe renderer.
7. Add Prompt Workbench adapter from `PromptTemplate` to `PromptRecipe`.
8. Add Prompt Workbench recipe-backed prompt builder path.
9. Add external recipe loader in Prompt Workbench.
10. Later consider PAM adapter for serializable fragment subset.

## PAM adapter strategy

Do not change PAM first.

Later:

```ts
function sharedFragmentToPamFragment(fragment: SharedPromptFragment): PamPromptFragment
```

Only support:

```text
text
ref
section
compose
join
truncate
```

Do not support PAM function fragments in shared.

## Prompt Workbench adapter strategy

Add:

```ts
function templateToRecipe(template: PromptTemplate): PromptRecipe
```

Then:

```ts
const materialized = renderRecipeGuidance(recipe, primitives, options);
const prompt = buildImprovementPrompt({
  materializedGuidance: materialized.text,
  rawCapture,
  correctionNotes,
  contextXml,
});
```

## Tests/smoke checks

Add tests under:

```text
packages/shared/test/prompt-materializer.test.ts
packages/shared/test/prompt-recipes.test.ts
packages/shared/test/prompt-primitives.test.ts
```

Expected tests:

- text/compose/section render deterministically.
- refs resolve from context map.
- missing ref returns diagnostic.
- truncate records manifest truncation.
- recipe parser accepts valid recipe.
- recipe parser rejects missing id/description.
- primitive params validate.
- render manifest output hash stable.
- no imports from PAM/Prompt Workbench.

Useful validation:

```bash
bun run typecheck:shared
bun test packages/shared/test
bun run typecheck:prompt-workbench
bun run typecheck:pam
```

Optional coupling smoke:

```bash
rg "packages/pam|@oneopane/persistent-agent-mesh|packages/prompt-workbench" packages/shared/src/prompt
```

Expected: no matches.

---

# 10. Missing rationale / decisions / open questions

## Firm decisions

- Shared prompt substrate is headless.
- Shared prompt substrate is deterministic by default.
- Prompt Workbench does not execute downstream tasks.
- PAM remains the execution runtime.
- Prompt Workbench and PAM should not directly depend on each other.
- Data recipes should not execute arbitrary code.
- PAM’s trusted TypeScript prompt DSL should not move wholesale into shared v1.
- Materialization and transformation are separate concepts.

## Alternatives rejected

Rejected:

```text
Make Prompt Workbench depend on PAM for subagent creation/execution.
```

Reason: would pull runtime, approval, policy, and trusted-code concerns into prompt preparation.

Rejected:

```text
Move PAM PromptFragment directly into shared.
```

Reason: PAM fragments include trusted callback functions; shared v1 should be serializable/data-only.

Rejected:

```text
Make recipes executable plugin code.
```

Reason: security, validation, UI complexity, nondeterminism.

Rejected:

```text
Keep calling this just meta-prompting.
```

Reason: misses the non-LLM materialization half. Better terms are prompt asset substrate, materializer, transformation contract.

## Open questions

1. Should shared parse YAML directly, or should Prompt Workbench parse YAML and pass objects to shared?
2. Should shared know Prompt Workbench’s `ImproveOptions`, or should option validation be injected?
3. How much of PAM’s prompt DSL should get serializable equivalents?
4. Should `PromptFragment.when` ship in v1 or wait until needed?
5. How should external custom primitive packs be supported without introducing executable code?
6. Should render manifests be stored by Prompt Workbench, PAM, both, or only returned in memory initially?
7. Should recipe schema version be `prompt.recipe.v1` only, or accept `prompt-workbench.recipe.v1` for compatibility?
8. How aggressively should current template bodies be split into improvement vs downstream guidance?

## Assumptions to add back into proposal

- `shared/src/prompt` should be implemented before recipe migration if we want PAM/PW convergence.
- Recipe loading paths are Prompt Workbench-specific; recipe schema validation is shared.
- Prompt Workbench’s current XML parser is a concrete transformer contract instance.
- PAM adapter should be later and conservative.
- Large content should be represented by refs + hashes, not embedded into manifests.
