# Prompt Workbench shared prompt substrate plan

Status: active implementation plan and progress tracker, reorganized from `docs/plans/prompt-workbench-proposal.md` plus recovered shared prompt design context.

## Implementation status

- 2026-05-18: initial `packages/shared/src/prompt/` foundation added with core data types, exports, deterministic fragment materializer, and basic materializer tests.
- 2026-05-18: Phase 2 materializer hardening completed with policy tests, cycle/unsupported-fragment diagnostics, artifact rendering tests, and a shared prompt coupling test.
- 2026-05-18: Phase 2 validation hardening added `validatePromptFragment()`, `validatePromptCondition()`, malformed known-kind fragment diagnostics, cyclic-condition protection, and UTF-8-safe byte truncation.
- 2026-05-18: Phase 3 primitive and recipe model completed with shared primitive registry, recipe validation, schema alias handling, and tests.
- 2026-05-18: Phase 4 recipe rendering completed with deterministic recipe/primitive guidance rendering, effective option merging, primitive diagnostics, manifest provenance, and tests.
- 2026-05-18: Phase 5 Prompt Workbench compatibility path completed with template-to-recipe adapters, optional recipe-backed workbench state, recipe-backed prompt builder, and targeted tests.
- 2026-05-18: Phase 6 output contract/apply cleanup completed with `<workbench_notes>` parsing, prompt-only draft storage/apply behavior, preview notes display helpers, and tests.
- 2026-05-18: Phase 7 external recipe loading completed with Prompt Workbench recipe path resolution, JSON/YAML file parsing, shared validation integration, source metadata, precedence overrides, diagnostics, and tests.
- 2026-05-18: Phase 8 generated recipe commands completed with deterministic command-map construction, reserved/occupied/duplicate command diagnostics, prompt-namespace enforcement, extension startup registration, recipe-backed execution path, and tests.
- 2026-05-18: Phase 9 current preset recipe pack added under `packages/prompt-workbench/recipe-packs/current-presets/` with YAML recipes for every built-in template, install/test instructions, command metadata parity, and loader/command-map tests.
- 2026-05-18: Phase 10 command handoff started: installed recipes now supply preset command metadata/execution for existing domain command names while legacy template fallback remains when recipes are absent.

Current next step: complete Phase 10 legacy removal when safe: stop registering hardcoded domain commands without recipes, remove built-in runtime templates after missing-recipe UX is settled, and keep only core commands plus generated recipe commands.

## Core invariant

```text
Prompt Workbench prepares prompts/artifacts.
shared/src/prompt materializes prompt assets and records render provenance.
PAM executes approved agents/programs.
```

The purpose of this directory is to split the original monolithic proposal into architecture, package-boundary, migration, validation, and phased implementation documents, while tracking implementation progress through the migration.

## Source material

- Historical proposal: [`appendices/original-proposal.md`](appendices/original-proposal.md)
- Recovered shared prompt context: [`appendices/recovered-shared-prompt-context.md`](appendices/recovered-shared-prompt-context.md)

## Document map

| Document | Purpose |
|---|---|
| [`00-current-state.md`](00-current-state.md) | Current repository reality check for Prompt Workbench, PAM, and shared. |
| [`01-target-architecture.md`](01-target-architecture.md) | Target package responsibilities and end-state flows. |
| [`02-shared-prompt-substrate.md`](02-shared-prompt-substrate.md) | Detailed design for `packages/shared/src/prompt/`. |
| [`03-prompt-workbench-recipes.md`](03-prompt-workbench-recipes.md) | Prompt Workbench recipe system, command generation, UI, and parser/apply behavior. |
| [`04-pam-boundaries.md`](04-pam-boundaries.md) | PAM relationship, trusted DSL boundary, and future adapter rules. |
| [`05-migration-strategy.md`](05-migration-strategy.md) | Compatibility strategy from templates to recipes. |
| [`06-validation-strategy.md`](06-validation-strategy.md) | Tests, smoke checks, and coupling checks. |
| [`implementation-phases.md`](implementation-phases.md) | Itemized phased implementation plan. |
| [`open-questions.md`](open-questions.md) | Unresolved decisions to close before or during implementation. |
| [`glossary.md`](glossary.md) | Shared terminology. |

## Recommended reading order

1. `00-current-state.md`
2. `01-target-architecture.md`
3. `02-shared-prompt-substrate.md`
4. `03-prompt-workbench-recipes.md`
5. `04-pam-boundaries.md`
6. `implementation-phases.md`
7. `06-validation-strategy.md`

Use the appendices as source context, not as the primary implementation plan.

## Firm v1 decisions

- `packages/shared/src/prompt/` was absent at plan start and is being implemented incrementally.
- Shared prompt v1 is headless, deterministic, and data-first.
- Shared prompt v1 must not import Prompt Workbench or PAM.
- Shared prompt v1 must not execute trusted TypeScript callbacks.
- PAM's current trusted prompt DSL in `packages/pam/src/sdk/prompt.ts` remains PAM-owned for v1.
- Prompt Workbench owns UI, capture, model invocation, preview, parsing, and editor apply behavior.
- PAM owns agents, policies, approval, sessions, runs, invocations, durable manifests, and execution.
- Recipe schema validation can live in shared; recipe path discovery and slash-command registration belong to Prompt Workbench.

## Non-goals for v1

- No executable recipe plugins.
- No arbitrary custom primitive code.
- No Prompt Workbench dependency on PAM runtime APIs.
- No PAM runtime moved into shared.
- No automatic downstream task execution from Prompt Workbench.
- No wholesale migration of PAM's callback-based prompt DSL into shared.
