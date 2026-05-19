# Implementation phases

This is the itemized phased implementation plan. Each phase should keep the repository usable.

## Phase 0 — Inventory and boundary confirmation

Goal: lock current-state facts and final v1 boundaries before coding.

Items:

1. Confirm `packages/shared/src/prompt/` does not exist in the target branch.
2. Confirm Prompt Workbench current template architecture:
   - `PromptTemplate`,
   - `template-loader.ts`,
   - `template-parser.ts`,
   - `prompt-builder.ts`,
   - `command-map.ts`,
   - `templates/builtin/*.md`.
3. Confirm PAM current prompt DSL in `packages/pam/src/sdk/prompt.ts` includes trusted callbacks.
4. Decide shared fragment naming:
   - `PromptFragment`, or
   - `PromptMaterialFragment`, or
   - `SharedPromptFragment`.
5. Record final schema version names:
   - preferred: `prompt.recipe.v1`,
   - optional alias: `prompt-workbench.recipe.v1`.

Acceptance criteria:

- Boundaries are documented.
- No implementation behavior changed.

## Phase 1 — Shared prompt substrate foundation

Goal: add `packages/shared/src/prompt/` with core data types and exports.

Items:

1. Create `packages/shared/src/prompt/index.ts`.
2. Add base files:
   - `types.ts`,
   - `assets.ts`,
   - `fragments.ts`,
   - `artifacts.ts`,
   - `diagnostics.ts`,
   - `manifest.ts`,
   - `hash.ts`.
3. Add package export:

   ```json
   "./prompt": "./src/prompt/index.ts"
   ```

4. Add root shared namespace export:

   ```ts
   export * as prompt from "./prompt/index";
   ```

5. Ensure shared prompt imports neither PAM nor Prompt Workbench.

Acceptance criteria:

- Types compile.
- Existing Prompt Workbench and PAM behavior unchanged.
- `@oneopane/shared/prompt` is importable.

## Phase 2 — Deterministic materializer

Status: implementation and validation hardening complete as of 2026-05-18. Fragment-only materialization is implemented, known malformed fragment shapes diagnose instead of throwing, UTF-8 truncation is safe, and later recipe rendering now populates recipe/primitive manifest provenance.

Goal: implement minimal deterministic rendering.

Items:

1. Create `materializer.ts`.
2. Implement fragment rendering for:
   - `text`,
   - `compose`,
   - `join`,
   - `section`,
   - `ref`,
   - `truncate`,
   - data-only `when`,
   - `firstAvailable`,
   - `dedupe`,
   - bounded artifact metadata/content rendering.
3. Add render context and optional resolver services.
4. Add diagnostics for:
   - missing refs,
   - cycles,
   - unsupported fragments,
   - truncation.
5. Add stable output hashing and manifest creation.
6. Add tests for deterministic output.
7. Add tests for missing-ref policies, root budget policies, cycle detection, unsupported runtime fragments, and artifact rendering.
8. Add coupling test proving `shared/src/prompt` does not import PAM or Prompt Workbench.
9. Keep the extra data-only fragment kinds implemented in Phase 2 because they are deterministic, serializable, and covered by tests; do not add trusted callback fragments.
10. Add `validatePromptFragment()` for external-data boundary validation.
11. Add `validatePromptCondition()` for data-only condition validation and cyclic-condition detection.
12. Add materializer guards for malformed known-kind fragments, including missing `fragments`, `fragment`, `condition`, and `ref` fields.
13. Make byte truncation UTF-8 boundary-safe.

Acceptance criteria:

- Same inputs produce same text/hash.
- Truncation is recorded in manifest.
- Missing refs diagnose according to policy.
- No model/UI/runtime imports.
- Unsupported runtime fragment shapes produce diagnostics instead of throwing where practical.
- Malformed known-kind fragments produce diagnostics instead of throwing. ✅
- Fragment and condition validators are exported for loader/parser boundaries. ✅
- UTF-8 byte truncation avoids replacement characters from split multibyte sequences. ✅

## Phase 3 — Primitive and recipe model

Status: implementation complete as of 2026-05-18. Shared now exports primitive types/registry, recipe types, parsed-object/JSON recipe validation, and tests. YAML file parsing remains intentionally outside shared.

Goal: add typed metadata primitives and recipe schemas.

Items:

1. Create:
   - `primitive-types.ts`,
   - `primitive-registry.ts`,
   - `recipe-types.ts`,
   - `recipe-parser.ts`.
2. Add generic primitive catalog.
3. Add `PromptRecipe` type.
4. Add parsed-object recipe validation.
5. Validate primitive IDs against registry.
6. Keep YAML parsing out of shared v1 unless explicitly decided otherwise.
7. Accept `prompt-workbench.recipe.v1` as a migration alias with a warning and normalize to `prompt.recipe.v1`.
8. Allow omitted `assetType` by default and normalize to `recipe`; support a strict option to require authored `assetType`.
9. Keep Prompt Workbench-specific `ImproveOptions` validation out of shared; shared accepts generic JSON defaults.
10. Add tests for primitive registry, param validation, recipe validation, schema aliasing, command-name normalization, and Prompt Workbench-independent defaults.

Acceptance criteria:

- Registry lists core primitives.
- Valid recipe object parses/validates.
- Missing required fields produce clear errors.
- Unknown primitive IDs produce clear validation issues.
- Primitive param shape/type errors are detected shallowly from JSON-schema-ish metadata.
- Recipe validation does not import or depend on Prompt Workbench.

## Phase 4 — Recipe rendering

Status: complete as of 2026-05-18.

Goal: render recipe and primitive metadata into deterministic prompt material.

Items:

1. Create `recipe-renderer.ts`.
2. Render:
   - recipe improvement guidance,
   - recipe downstream response guidance,
   - primitive improvement guidance,
   - primitive downstream guidance,
   - selected options/defaults,
   - diagnostics.
3. Preserve separation between improvement guidance and downstream response guidance.
4. Return render result/manifest where useful.

Acceptance criteria:

- Recipe guidance render is deterministic. ✅
- Disabled primitives are omitted and diagnosed. ✅
- Duplicate primitive policy is deterministic. ✅
- Unknown primitive params warn/error according to validator policy. ✅

Implemented artifacts:

- `packages/shared/src/prompt/recipe-renderer.ts`
- `packages/shared/test/prompt-recipe-renderer.test.ts`

## Phase 5 — Prompt Workbench compatibility adapter

Status: complete as of 2026-05-18.

Goal: introduce recipes into Prompt Workbench without behavior breakage.

Items:

1. Add Prompt Workbench adapter:

   ```ts
   templateToRecipe(template: PromptTemplate): PromptRecipe
   ```

2. Add optional recipe fields to workbench state while preserving template fields.
3. Add recipe-backed state constructor.
4. Add a recipe-backed prompt builder path beside the current template builder.
5. Use shared recipe renderer/materializer from Prompt Workbench.

Acceptance criteria:

- Existing template-backed commands still work. ✅
- Recipe-backed state can be constructed in a smoke test. ✅
- Recipe-backed prompt builder produces complete internal transformation prompt. ✅

Implemented artifacts:

- `packages/prompt-workbench/recipe-adapter.ts`
- `packages/prompt-workbench/types.ts`
- `packages/prompt-workbench/state.ts`
- `packages/prompt-workbench/prompt-builder.ts`
- `packages/prompt-workbench/test/recipe-adapter.test.ts`
- `packages/prompt-workbench/test/recipe-prompt-builder.test.ts`

## Phase 6 — Output contract/apply behavior cleanup

Status: complete as of 2026-05-18.

Goal: separate improved prompt from workbench notes.

Items:

1. Extend parsed output shape if needed:
   - `improvedPrompt`,
   - `workbenchNotes`,
   - `assumptions`,
   - `questions`,
   - `changeLog`.
2. Update preview state so notes are displayed separately.
3. Change default accept/copy to use only `parsedOutput.improvedPrompt`.
4. Keep explicit action for copying prompt + notes if desired.
5. Add mocked parser/apply test.

Acceptance criteria:

- Accept inserts only improved prompt. ✅
- Notes remain visible in preview. ✅
- Legacy parser still accepts current XML-like tags. ✅

Implemented artifacts:

- `packages/prompt-workbench/types.ts`
- `packages/prompt-workbench/parser.ts`
- `packages/prompt-workbench/index.ts`
- `packages/prompt-workbench/prompt-builder.ts`
- `packages/prompt-workbench/ui/preview-overlay.ts`
- `packages/prompt-workbench/test/parser.test.ts`
- `packages/prompt-workbench/test/preview-output.test.ts`

## Phase 7 — External recipe loading

Status: complete as of 2026-05-18.

Goal: load external recipe files in Prompt Workbench.

Items:

1. Create Prompt Workbench recipe path resolver.
2. Create Prompt Workbench recipe loader.
3. Support:
   - `.recipe.yaml`,
   - `.recipe.yml`,
   - `.recipe.json`.
4. Support default paths:

   ```text
   ${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/
   ~/.pi/agent/prompt-workbench/recipes/
   <cwd>/.pi/prompt-workbench/recipes/
   ```

5. Support env var:

   ```text
   PROMPT_WORKBENCH_RECIPE_PATHS
   ```

6. Validate via shared recipe validator.
7. Return diagnostics, not just throw.
8. Attach source metadata with path, file URI, scope, and SHA-256.
9. Warn when recipe defaults are not valid Prompt Workbench `ImproveOptions` values and will be ignored.
10. Keep command registration unwired until Phase 8.

Acceptance criteria:

- Loader returns empty map when no paths exist. ✅
- Valid recipes load. ✅
- Higher precedence overrides same recipe ID. ✅
- Existing commands still work. ✅
- JSON/YAML parse errors and shared validation errors return diagnostics instead of crashing. ✅

Implemented artifacts:

- `packages/prompt-workbench/recipe-paths.ts`
- `packages/prompt-workbench/recipe-file-parser.ts`
- `packages/prompt-workbench/recipe-loader.ts`
- `packages/prompt-workbench/test/recipe-loader.test.ts`

## Phase 8 — Generated commands in parallel

Status: complete as of 2026-05-18.

Goal: add recipe-generated commands without removing hardcoded commands yet.

Items:

1. Create `recipe-commands.ts`.
2. Register commands for recipes with `command.enabled: true`.
3. Reserve core commands:
   - `prompt:workbench`,
   - `prompt:improve`,
   - `prompt:refine`.
4. Add deterministic collision policy.
5. Keep current hardcoded commands.
6. Generated commands use recipe-backed prompt builder.
7. Require generated recipe commands to stay in the `prompt:` namespace for Phase 8.
8. Keep hardcoded preset commands winning over recipe commands during parallel migration.

Acceptance criteria:

- Existing commands still exist. ✅
- Non-conflicting recipe commands register. ✅
- Collisions produce understandable diagnostics. ✅
- Generated command can run end-to-end with a test recipe. ✅

Implemented artifacts:

- `packages/prompt-workbench/recipe-commands.ts`
- `packages/prompt-workbench/index.ts`
- `packages/prompt-workbench/test/recipe-commands.test.ts`
- `packages/prompt-workbench/test/extension-registration.test.ts`

## Phase 9 — Migrate built-ins to external recipe pack

Status: complete as of 2026-05-18, with command-execution handoff caveat documented below.

Goal: preserve current domain command behavior without runtime built-ins long term.

Items:

1. Define recipe-pack distribution/install strategy. ✅
2. Convert current built-ins to recipes: ✅
   - `prd.recipe.yaml`,
   - `coding-agent-request.recipe.yaml`,
   - `dictation-cleanup.recipe.yaml`,
   - `concise-instruction.recipe.yaml`,
   - `acceptance-criteria.recipe.yaml`,
   - `questions-assumptions.recipe.yaml`,
   - `first-principles-analysis.recipe.yaml`,
   - `design-architecture-request.recipe.yaml`,
   - `read-only-investigation.recipe.yaml`.
3. Map each current domain command to external recipe command metadata. ✅
4. Verify command metadata parity. ✅

Implemented artifacts:

- `packages/prompt-workbench/recipe-packs/current-presets/*.recipe.yaml`
- `packages/prompt-workbench/recipe-packs/current-presets/README.md`
- `packages/prompt-workbench/test/current-preset-recipe-pack.test.ts`

Acceptance criteria:

- Recipe loader finds migrated recipes. ✅
- Loaded recipes cover current preset functionality. ✅
- Current domain command metadata is recipe-backed when recipes are installed. ✅
- Current command execution remains hardcoded/template-backed for colliding preset names until the next migration phase because Phase 8 intentionally keeps hardcoded commands winning. Documented as the Phase 9 caveat.
- Legacy fallback still works if recipes are absent during migration. ✅

## Phase 10 — Remove legacy architecture after parity

Status: complete as of 2026-05-18 for runtime command/template removal. The legacy template parser/loader remains only as a compatibility path for user/project templates.

Goal: make recipes primary and remove hardcoded domain behavior.

Items:

0. Prefer installed recipe definitions for current preset command handlers while keeping legacy template fallback. ✅
1. Stop using `command-map.ts` for domain commands. ✅
2. Register only core commands plus generated recipe commands. ✅
3. Remove built-in domain templates after external pack parity and missing-recipe UX are settled. ✅
4. Remove template compatibility adapter only when no longer needed. Deferred; `recipeToPromptTemplate()` still backs recipe state/UI compatibility.
5. Update docs. ✅

Implemented artifacts:

- `packages/prompt-workbench/index.ts`
- `packages/prompt-workbench/core-recipes.ts`
- `packages/prompt-workbench/template-loader.ts`
- `packages/prompt-workbench/test/extension-registration.test.ts`
- `packages/prompt-workbench/test/current-preset-recipe-pack.test.ts`
- removed `packages/prompt-workbench/command-map.ts`
- removed `packages/prompt-workbench/templates/builtin/*.md`

Acceptance criteria:

- With external recipe pack installed, current command set appears. ✅
- Without external recipe pack, only core commands appear. ✅
- Runtime source no longer hardcodes domain command IDs. ✅

## Phase 11 — PAM adapter, later and conservative

Goal: optionally let PAM reuse shared prompt materialization safely.

Items:

1. Do not change PAM in early phases.
2. Add adapter only for serializable shared fragment subset.
3. Do not move PAM callback fragments into shared.
4. Optionally let PAM incorporate `PromptRenderManifest` into invocation manifests.

Acceptance criteria:

- PAM remains owner of execution/runtime/policy.
- Shared prompt still has no PAM imports.
- Prompt Workbench still has no PAM runtime dependency for normal flows.
