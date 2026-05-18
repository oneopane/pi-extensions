# 02 — Shared prompt substrate

This document defines the intended v1 shape of `packages/shared/src/prompt/`.

## Purpose

`packages/shared/src/prompt/` should be a headless prompt asset/materialization library.

It owns:

- serializable prompt asset types,
- data-only prompt fragments,
- recipe and primitive schemas,
- deterministic materialization,
- render diagnostics,
- render manifests/provenance,
- artifact/context refs,
- transformation contract types.

It does not own:

- Pi UI,
- Prompt Workbench command registration,
- editor capture/apply,
- model invocation,
- PAM agents/runs/sessions/invocations,
- PAM policy/approval,
- arbitrary executable recipe code,
- trusted TypeScript callback execution.

## V1 design principle

```text
Serializable asset model + deterministic renderer first.
Adapters to product/runtime systems later.
```

This means shared prompt v1 should not copy PAM's callback-based `PromptFragment` DSL. PAM's DSL remains PAM-owned.

## Recommended file layout

```text
packages/shared/src/prompt/
  index.ts
  types.ts
  assets.ts
  fragments.ts
  conditions.ts
  artifacts.ts
  diagnostics.ts
  manifest.ts
  materializer.ts
  primitive-types.ts
  primitive-registry.ts
  recipe-types.ts
  recipe-parser.ts
  recipe-renderer.ts
  transformers.ts
  hash.ts
```

Exports:

```ts
// packages/shared/src/prompt/index.ts
export * from "./types";
export * from "./assets";
export * from "./fragments";
export * from "./conditions";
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

Package export:

```json
"./prompt": "./src/prompt/index.ts"
```

Root shared export:

```ts
export * as prompt from "./prompt/index";
```

## Core types

### JSON value

```ts
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
```

### Prompt asset

```ts
export type PromptAssetType = "recipe" | "snippet" | "primitive-pack";

export interface PromptAssetBase {
  schemaVersion: string;
  assetType: PromptAssetType;
  id: string;
  label?: string;
  description?: string;
  tags?: string[];
  metadata?: Record<string, Json>;
}

export interface PromptAssetSource {
  scope: "builtin" | "global" | "project" | "env" | "memory";
  path?: string;
  uri?: string;
  sha256?: string;
  loadedAt?: string;
}
```

Source metadata should stay separate from raw asset content so loaded assets can carry provenance without mutating the schema authored by users.

## Data-only prompt fragments

Current implementation exports `PromptMaterialFragment` as the primary shared data-only fragment name and `PromptFragment` as a compatibility/convenience alias. This avoids confusing the shared data model with PAM's trusted callback-oriented prompt DSL.

Implemented v1 subset:

```ts
export type PromptFragment =
  | { kind: "text"; text: string }
  | { kind: "ref"; id: string; optional?: boolean }
  | { kind: "section"; title: string; level?: 1 | 2 | 3 | 4 | 5 | 6; fragments: PromptFragment[] }
  | { kind: "compose"; fragments: PromptFragment[]; separator?: string }
  | { kind: "join"; fragments: PromptFragment[]; separator: string }
  | { kind: "firstAvailable"; fragments: PromptFragment[] }
  | { kind: "dedupe"; fragments: PromptFragment[] }
  | { kind: "truncate"; maxBytes: number; marker?: string; fragment: PromptFragment }
  | { kind: "artifact"; ref: PromptArtifactRef; include?: "metadata" | "content"; maxBytes?: number }
  | { kind: "when"; condition: PromptCondition; fragment: PromptFragment };
```

Scope decision: keep `firstAvailable`, `dedupe`, `artifact`, and data-only `when` in v1 because they are serializable, deterministic, and covered by tests. Continue to defer all function-valued callbacks from shared v1.

### Fragment validation

Current implementation exports:

```ts
validatePromptFragment(value, path?)
```

Validation is intended for external-data boundaries such as recipe parsing/loading. It checks known fragment shapes, child arrays, artifact refs, heading levels, data-only conditions, and cycles. Reused object references that are not recursive cycles are allowed.

The materializer also performs minimal runtime guards for known fragment kinds so malformed data such as `{ kind: "compose" }` produces an `unsupported-fragment` diagnostic instead of throwing a raw JavaScript error.

## Conditions

Condition fragments are included in v1 and must be data-only:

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

Current implementation exports:

```ts
validatePromptCondition(value, path?)
```

This validator is used by fragment validation and materializer guards. It detects malformed conditions and recursive condition cycles.

## Artifact refs

```ts
export type PromptArtifactRefType = "inline" | "file" | "session" | "artifact" | "context";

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
  content?: string;
  maxBytes?: number;
}
```

Large content should be represented by refs + hashes, not embedded into manifests.

## Render context and services

Render context should be serializable where possible:

```ts
export interface PromptRenderContext {
  schemaVersion?: "prompt.render_context.v1";
  input?: Json;
  variables?: Record<string, Json>;
  options?: Record<string, Json>;
  refs?: Record<string, PromptFragment>;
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

Non-serializable resolver services may be injected at render time:

```ts
export interface PromptRenderServices {
  resolveRef?: (id: string) => Promise<PromptFragment | undefined> | PromptFragment | undefined;
  readArtifact?: (ref: PromptArtifactRef, maxBytes?: number) => Promise<PromptResolvedArtifact> | PromptResolvedArtifact;
}
```

Resolvers are not part of the asset model.

## Diagnostics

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

Prefer returning diagnostics over throwing, except when policy requests hard errors.

## Render result and manifest

```ts
export interface PromptRenderResult {
  text: string;
  diagnostics: PromptRenderDiagnostic[];
  manifest: PromptRenderManifest;
}
```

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
  generatedAt?: string;
}
```

`generatedAt` is diagnostic metadata and should not be included in deterministic output hashes.

Current implementation note: fragment-only materialization populates `outputSha256`, `outputBytes`, `artifactRefs`, `truncations`, `diagnostics`, and input/options hashes. Recipe rendering now populates `rootAsset`, `assetRefs`, `primitiveApplications`, and recipe/primitive diagnostics for recipe-backed renders.

## Materializer

Current fragment API:

```ts
materializePrompt(
  fragment: PromptFragment,
  context: PromptRenderContext,
  services?: PromptRenderServices,
): Promise<PromptRenderResult>
```

Recipe-aware rendering is provided by `renderRecipeGuidance(recipe, options)` in `recipe-renderer.ts`; `materializePrompt()` remains the lower-level fragment materializer.

Runtime hardening behavior:

- malformed top-level fragments produce `unsupported-fragment` diagnostics;
- malformed known-kind fragments, such as missing `fragments`, `fragment`, `condition`, or `ref` fields, produce diagnostics instead of raw exceptions;
- cyclic refs produce `cycle-detected` diagnostics;
- cyclic data-only conditions produce invalid-fragment diagnostics through condition validation;
- byte truncation is UTF-8 boundary-safe and should not emit replacement characters from split multibyte sequences.

Determinism rule:

```text
same assets + same options + same resolved refs + same budgets
-> same rendered text + same diagnostics + same content hashes
```

No model calls, random IDs, implicit filesystem reads, or current-time values should affect deterministic render output.

## Primitive model

Primitives are metadata operations, not code.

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
  paramsSchema?: Json;
  defaultParams?: Record<string, Json>;
  improvementGuidance: string;
  downstreamPromptGuidance?: string;
  tags?: string[];
  optionDependencies?: string[];
  repeatable?: boolean;
}

export interface PromptPrimitiveApplication {
  id: string;
  enabled?: boolean;
  params?: Record<string, Json>;
  userParams?: Record<string, Json>;
}
```

Param merge order:

```text
primitive.defaultParams -> recipe params -> user params
```

Current implementation exports:

```ts
listPromptPrimitives()
getPromptPrimitive(id)
hasPromptPrimitive(id)
validatePromptPrimitiveRegistry()
validatePrimitiveApplication(app)
mergePrimitiveParams(definition, application)
```

Primitive param validation is intentionally shallow: params must be JSON objects, closed JSON-schema-ish primitive schemas can warn on unknown params, and simple scalar/enum mismatches produce errors. This is not a full JSON Schema validator.

## Initial primitive catalog

Generic v1 primitive IDs should be domain-neutral:

```text
capture.clean
capture.resolve-chronology
capture.preserve-literals
capture.extract-current-intent
intent.extract-objective
intent.classify-downstream-task
intent.define-audience
intent.define-deliverable
scope.define-in-out
scope.extract-non-goals
scope.permission-mode
scope.add-safety-constraints
prompt.structure-output
prompt.add-acceptance-criteria
prompt.add-verification
prompt.add-evidence-requirement
prompt.add-downstream-response-guidance
reasoning.decompose
reasoning.compare-alternatives
reasoning.surface-risks
reasoning.generate-hypotheses
review.add-rubric
review.add-severity
review.require-findings-evidence
style.set-verbosity
style.set-tone
style.preserve-user-voice
style.prefer-checklist
```

Domain-specific primitives such as `product.frame-requirements` should not be core v1 primitives unless a domain primitive-pack mechanism is explicitly added.

## Recipe model

```ts
export interface PromptRecipe extends PromptAssetBase {
  schemaVersion: "prompt.recipe.v1";
  assetType: "recipe";
  command?: RecipeCommandSpec;
  primitives?: PromptPrimitiveApplication[];
  defaults?: Record<string, Json>;
  optionsUi?: RecipeOptionsUi;
  improvementGuidance?: string;
  downstreamResponseGuidance?: string;
  fragments?: PromptFragment[];
  selectionHints?: string[];
}
```

Shared validates parsed recipe objects and JSON recipe strings. Prompt Workbench should own file discovery and YAML parsing in v1.

Current implementation exports:

```ts
validatePromptRecipe(value)
normalizePromptRecipe(value)
parsePromptRecipe(value)
```

Validation decisions:

- canonical schema version is `prompt.recipe.v1`;
- `prompt-workbench.recipe.v1` is accepted as a migration alias with a warning and normalized to `prompt.recipe.v1`;
- omitted `assetType` is allowed by default and normalized to `recipe`;
- callers can require authored `assetType` via validation options;
- recipe `defaults` are generic JSON objects, not Prompt Workbench `ImproveOptions`;
- shared does not parse YAML in v1.

## Recipe renderer

Current implementation exports:

```ts
renderRecipeGuidance(recipe, options)
renderPromptRecipeGuidance(recipe, options)
mergeRecipeRenderOptions(recipe, contextOptions, optionValues)
renderRecipeImprovementGuidance(recipe)
renderRecipeDownstreamResponseGuidance(recipe)
renderOptionsBlock(options)
```

Renderer behavior:

- renders recipe metadata, effective options/defaults, recipe improvement guidance, primitive improvement guidance, recipe downstream response guidance, primitive downstream guidance, and optional recipe fragments;
- keeps improvement guidance and downstream response guidance in separate returned sections;
- merges effective options in this order:

```text
recipe.defaults -> render context options -> render optionValues
```

- validates primitive applications against the supplied registry or the core registry;
- surfaces primitive validation warnings/errors as render diagnostics;
- omits disabled primitives and reports `disabled-primitive` diagnostics;
- applies deterministic last-wins behavior for duplicate non-repeatable primitives;
- records recipe provenance and primitive application parameter hashes in the render manifest.

## Transformer contracts

Shared may define contract types, but Prompt Workbench should own actual model calls and parser behavior.

```ts
export interface PromptTransformerContract {
  schemaVersion: "prompt.transformer_contract.v1";
  id: string;
  label?: string;
  description?: string;
  purpose: "prompt-improvement" | "artifact-generation" | "agent-spec-drafting" | string;
  instructions?: PromptFragment[];
  output: XmlTagTransformerOutput | JsonTransformerOutput;
}
```

Prompt Workbench's current XML-like tags are one concrete transformer contract instance, not a reason for shared to become model-aware.
