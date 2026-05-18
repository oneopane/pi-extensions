# Glossary

## Raw capture

Chronological user notes captured from command args, selected text, active editor text, or modal editor.

Raw capture may be rambly, contradictory, incomplete, or correction-heavy.

## Prompt-improvement prompt

The internal prompt assembled by Prompt Workbench and sent to the active model to improve the raw capture.

It includes core instructions, recipe guidance, primitive guidance, options, raw capture, correction notes, current draft, and context.

## Improved prompt

The user-facing prompt produced by the model. This is what Prompt Workbench should insert/copy by default.

## Downstream response

The response that would be produced only if the user later submits the improved prompt. Prompt Workbench should not generate this directly.

## Prompt asset

A versioned prompt-related data object such as a recipe, snippet, or primitive pack.

## Recipe

A data-only prompt asset that describes how rough capture should be transformed into an improved prompt for a class of downstream tasks.

A recipe may include primitives, defaults, option UI metadata, improvement guidance, downstream response guidance, and optional command metadata.

## Primitive

A typed, metadata-only prompt-preparation operation with stable ID, category, params, defaults, and guidance.

V1 primitives are not executable code.

## Primitive application

A recipe's concrete use of a primitive, including enabled state and params.

## Prompt fragment

A composable unit of prompt material. In shared prompt v1, fragments should be serializable/data-only.

Potential naming issue: PAM already has a `PromptFragment` DSL with trusted callbacks. Shared may choose `PromptMaterialFragment` or `SharedPromptFragment` to avoid confusion.

## Materialization

Deterministic rendering of prompt assets/fragments/recipes into text plus diagnostics and render manifest.

Materialization does not call a model.

## Transformation

Model-backed conversion of materialized guidance and raw capture into a generated prompt/artifact.

Prompt Workbench's improve flow is a transformation.

## Render context

Explicit data supplied to the materializer: variables, options, refs, artifacts, budgets, and policies.

## Render services

Optional non-serializable resolver callbacks supplied at render time, such as ref resolution or bounded artifact reads.

Render services are not part of the asset model.

## Render diagnostic

A warning/error/info produced during materialization, such as unknown ref, truncation, invalid params, or unsupported fragment.

## Render manifest

A provenance record for a materialization result. It should include source refs, hashes, primitive applications, artifact refs, truncations, diagnostics, and output hash.

It should not embed large raw contents.

## Transformer contract

A type-level description of expected model output shape for a transformation, such as XML-like tags or JSON schema.

Shared may define contract types. Prompt Workbench owns the actual parser and model call.

## PAM trusted prompt DSL

PAM's existing prompt abstraction in `packages/pam/src/sdk/prompt.ts`. It supports trusted TypeScript callbacks and remains PAM-owned in v1.

## External recipe pack

A collection of `.recipe.yaml`, `.recipe.yml`, or `.recipe.json` files installed outside the core extension runtime data, used to generate domain commands such as `/prompt:prd`.
