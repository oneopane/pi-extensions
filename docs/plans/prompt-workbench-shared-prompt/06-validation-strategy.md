# 06 — Validation strategy

This document lists validation needed during implementation.

## Shared prompt tests

Suggested test files:

```text
packages/shared/test/prompt-materializer.test.ts
packages/shared/test/prompt-recipes.test.ts
packages/shared/test/prompt-primitives.test.ts
packages/shared/test/prompt-recipe-renderer.test.ts
packages/shared/test/prompt-coupling.test.ts
```

### Materializer tests

Validate:

- `text` renders exact text;
- `compose` joins children deterministically;
- `section` renders Markdown heading and body;
- `ref` resolves from render context;
- missing ref produces diagnostic according to policy;
- `truncate` byte-truncates and records manifest truncation;
- missing ref policies cover `warn`, `error`, and `omit`;
- root budget policies cover `truncate`, `error`, and `omit`;
- ref cycles produce `cycle-detected` diagnostics;
- unsupported runtime fragment shapes/kinds produce `unsupported-fragment` diagnostics;
- malformed known-kind fragments, such as missing `fragments`, `fragment`, `condition`, or `ref`, diagnose instead of throwing;
- `validatePromptFragment()` rejects malformed known-kind fragments;
- fragment validation allows reused object references that are not recursive cycles;
- cyclic data-only conditions diagnose instead of throwing;
- byte truncation preserves UTF-8 boundaries and avoids replacement characters from split multibyte sequences;
- artifact metadata/content rendering records refs and truncations;
- render output hash is stable;
- diagnostics are included in manifest;
- no current time/random ID affects deterministic hashes.

### Recipe tests

Validate:

- valid parsed recipe object passes;
- JSON recipe strings parse;
- missing required fields fail clearly;
- unsupported schema version fails;
- legacy `prompt-workbench.recipe.v1` aliases intentionally with warning;
- omitted `assetType` normalizes by default and can be required by option;
- unknown primitive ID fails;
- invalid primitive params shape fails;
- command names default to `prompt:<recipe.id>` when enabled and omitted;
- options UI primitive param refs are validated;
- defaults are accepted as generic JSON in shared;
- Prompt Workbench-specific option validation remains outside shared.

### Primitive tests

Validate:

- registry lists non-empty core primitives;
- primitive IDs are unique;
- known/unknown primitive lookup behaves predictably;
- primitive application validation catches unknown primitives and invalid param shapes/types;
- closed JSON-schema-ish primitive schemas warn on unknown params;
- duplicate non-repeatable primitive policy is deterministic in the later renderer phase;
- disabled primitives are omitted and diagnosed in the later renderer phase;
- param merge order is stable:

```text
defaultParams -> recipe params -> user params
```

### Recipe renderer tests

Validate:

- recipe guidance renders deterministically;
- improvement guidance and downstream response guidance remain separated;
- effective options merge recipe defaults, context options, and user option values;
- disabled primitives are omitted and diagnosed;
- duplicate non-repeatable primitives use deterministic last-wins behavior;
- primitive validation warnings/errors are surfaced as render diagnostics;
- recipe fragments materialize with effective options;
- render manifests include recipe provenance and primitive application hashes.

## Latest shared validation commands

Recent shared prompt validation run after materializer validation hardening:

```bash
tsc -p packages/shared/tsconfig.json --pretty false
tsc -p packages/shared/tsconfig.test.json --pretty false
cd packages/shared && bun test test
```

Result at the time of this doc update:

```text
51 pass
1 skip
0 fail
```

The skipped test is the opt-in Pi RPC smoke test.

## Prompt Workbench tests/smokes

Validate:

- existing hardcoded commands still work during migration;
- `templateToRecipe()` preserves template metadata;
- `recipeDefaultsToImproveOptions()` filters generic JSON defaults to valid `ImproveOptions` values;
- `createRecipeWorkbenchState()` can construct recipe-backed state without breaking template fields;
- recipe-backed prompt builder includes improvement guidance and downstream response guidance separately;
- recipe loader returns diagnostics instead of crashing on invalid files;
- recipe loader handles missing dirs, JSON/YAML files, validation errors, schema-alias warnings, source hashes, and precedence overrides;
- recipe loader warns about defaults Prompt Workbench will ignore;
- generated recipe command map skips reserved, occupied, and non-`prompt:` names with diagnostics;
- generated recipe command map lets higher-precedence recipes win duplicate generated command names;
- extension startup registers non-conflicting generated recipe commands while keeping hardcoded preset commands;
- current preset recipe pack loads from `packages/prompt-workbench/recipe-packs/current-presets/` through explicit `recipePaths`;
- current preset recipe pack IDs cover every current built-in template;
- current preset recipe pack command metadata covers current domain preset commands while leaving `/prompt:improve` core/hardcoded;
- hardcoded preset command registrations still win over current-preset generated command registrations during parallel migration;
- installed recipes supply preset command descriptions and recipe-backed execution state through the hardcoded handler handoff;
- `/prompt:workbench` works with no recipes installed;
- `/prompt:improve` works with no external recipes installed;
- default accept inserts only `parsedOutput.improvedPrompt` after apply cleanup.

## Latest Prompt Workbench validation commands

Recent Prompt Workbench validation run after Phase 10 preset command handoff:

```bash
bun run typecheck:prompt-workbench
bun run typecheck:test:prompt-workbench
bun run test:prompt-workbench
```

Result at the time of this doc update:

```text
43 pass
0 fail
```

## PAM boundary checks

Before and after adding shared prompt, run or rely on the coupling test in `packages/shared/test/prompt-coupling.test.ts`:

```bash
rg "@oneopane/persistent-agent-mesh|packages/pam|packages/prompt-workbench" packages/shared/src/prompt
```

Expected: no matches, except comments/tests if intentionally allowed.

Check Prompt Workbench does not import PAM for normal flows:

```bash
rg "@oneopane/persistent-agent-mesh|packages/pam|pam_" packages/prompt-workbench
```

Expected: no runtime dependency introduced by recipe migration.

## Type/build checks

Use repository-appropriate commands. Candidate checks:

```bash
bun test packages/shared/test
bun test packages/prompt-workbench/test 2>/dev/null || true
bun test packages/pam/test 2>/dev/null || true
```

Prompt Workbench bundle smoke from the original proposal:

```bash
npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 \
  --external:@earendil-works/pi-coding-agent \
  --external:@earendil-works/pi-ai \
  --external:@earendil-works/pi-tui \
  --outfile=/tmp/prompt-workbench-check.cjs
```

Run from `packages/prompt-workbench` if needed.

## Manual validation matrix

With no external recipes:

```text
/prompt:workbench -> works via generic/manual path or legacy fallback
/prompt:improve   -> works
/prompt:prd       -> legacy fallback during migration; absent after hardcoded removal
```

With external recipes installed from `packages/prompt-workbench/recipe-packs/current-presets/` or copied into user config:

```text
/prompt:agent
/prompt:prd
/prompt:dictation
/prompt:concise
/prompt:criteria
/prompt:questions
/prompt:analyze
/prompt:design
/prompt:investigate
```

Expected during the current parallel migration:

- loader finds the recipe pack and command metadata has parity;
- hardcoded preset command registrations still own these names and generated colliding commands are skipped with diagnostics;
- those hardcoded handlers prefer installed recipe definitions internally for matching domain commands;
- non-conflicting recipe commands still register;
- generated commands do not execute downstream tasks;
- accept inserts improved prompt only;
- recipe diagnostics are visible when loading fails.

## Search checks before legacy removal

Before removing hardcoded commands/templates:

```bash
rg "prompt:prd|prompt:dictation|prompt:investigate|templates/builtin|command-map" packages/prompt-workbench docs
```

After removal, runtime code should not contain hardcoded domain command IDs except migration docs/tests.
