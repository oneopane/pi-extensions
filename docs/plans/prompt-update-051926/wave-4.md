# Prompt Workbench prompt-update 051926 — Wave 4

Wave 4 was a follow-up hardening/release-readiness pass for the artifact-first Prompt Workbench work in `plan.md` and `design.md`.

Implementation commit:

- `zxyqzpsp` / `633315a0`
- `chore(prompt-workbench): harden artifact workbench surfaces`

## Scope

Wave 4 tightened the broad Wave 3 surfaces into production-ready behavior while preserving the strict preparation boundary:

- no generated prompt submission;
- no downstream tool execution;
- no PAM invocation;
- no execution adapters in target profiles;
- no raw capture/context persistence by default.

## Completed items

### Step 23: Branch-aware persistence hardening

- Audited `persistCompactPromptArtifactEntry()`.
- Confirmed from Pi session-format docs that `custom` entries do not participate in LLM context; `custom_message` entries do.
- Added active-branch compact manifest rehydration helpers.
- Rehydrate latest artifact manifest into `WorkbenchState.persistedArtifactManifest` when available.
- Added fake branch/session entry tests.
- Kept raw capture/context out of compact persisted manifests by default.

### Step 24: Export destination UX

- Extended `/prompt:export` with explicit output path support.
- Supported `artifact-json` and `handoff-envelope-json`.
- Added safe default filenames using artifact ID and artifact hash when exporting to a directory.
- Added `--include-raw-capture` and `--include-context-excerpts` privacy flags.
- Kept handoff envelope inert with `executionAllowed: false` and no execution adapter.
- Added export JSON validation/no-execution tests.

### Step 25: Patch refinement robustness

- Added tests for invalid patch base ID/hash.
- Added tests for unsupported JSON pointer paths.
- Added malformed patch JSON fallback coverage.
- Ensured patch mode re-renders and recomputes lint/target compatibility via normalization.
- Dropped stale `finalPromptCandidate` unless explicitly patched.
- Documented `/prompt:refine --patch`.

### Step 26: Recipe doctor/import/completions

- Improved `/prompt:recipes doctor` formatting.
- Added data-only recipe import helper/flow.
- Added provenance categories: package/resource, template-derived, project, env, explicit, user-global.
- Wired safe command argument completions for recipe/export/refine/feedback surfaces.
- Added completion item tests.
- Preserved generated recipe commands in the `prompt:` namespace.

### Step 27: Target profile polish

- Kept the inert placeholder profile ID and shared coupling workaround intact.
- Added profile-specific render hints without adapters.
- Strengthened target profile validation against accidental execution surface fields.
- Added/kept Pi live snapshot compatibility coverage for context window metadata.
- Surfaced target profile IDs in preview/export metadata.

### Step 28: Artifact review UX polish

- Made artifact review preview easier to scan with artifact ID, target profile, lint, and target status up top.
- Showed context trust/privacy/hash labels.
- Showed omitted context separately.
- Kept target compatibility separate from lint.
- Preserved final prompt preview and streaming `improvedPrompt` behavior.

### Step 29: Feedback and eval harness

- Added shared eval fixture runner skeleton for recipe packs.
- Kept fixture shape validation in recipe parsing.
- Added tests for expected artifact fields, lint status, and rendered prompt traits.
- Kept feedback metadata-only by default.
- Documented `/prompt:feedback`.
- Did not connect feedback to downstream execution.

### Step 30: Documentation and manual validation

- Updated Prompt Workbench README.
- Updated manual validation checklist.
- Documented strict preparation boundary.
- Documented export/handoff semantics and target profiles.
- Documented `/prompt:recipes`, `/prompt:export`, `/prompt:feedback`, and `/prompt:refine --patch`.

## Verification

Commands run:

```bash
bun run typecheck:shared
bun run typecheck:prompt-workbench
bun run typecheck:test:shared
bun run typecheck:test:prompt-workbench
bun run test:prompt-workbench
cd packages/shared && bun test test/prompt-*.test.ts
bun run test:shared
```

Results:

- `bun run typecheck:shared` — pass.
- `bun run typecheck:prompt-workbench` — pass.
- `bun run typecheck:test:shared` — pass.
- `bun run typecheck:test:prompt-workbench` — pass.
- `bun run test:prompt-workbench` — pass: 74 pass.
- `cd packages/shared && bun test test/prompt-*.test.ts` — pass: 62 pass.
- `bun run test:shared` — expected unrelated blocker reproduced: `test/pi-package-load.test.ts` discovers untracked `packages/hunkdiff/pi-extension/index.ts`; prompt/shared prompt tests pass.

## Files changed in implementation commit

- `packages/prompt-workbench/README.md`
- `packages/prompt-workbench/docs/manual-validation.md`
- `packages/prompt-workbench/index.ts`
- `packages/prompt-workbench/persistence.ts`
- `packages/prompt-workbench/recipes-command.ts`
- `packages/prompt-workbench/test/wave3-product.test.ts`
- `packages/prompt-workbench/types.ts`
- `packages/prompt-workbench/ui/preview-overlay.ts`
- `packages/shared/src/prompt/eval.ts`
- `packages/shared/src/prompt/index.ts`
- `packages/shared/src/prompt/target-profiles.ts`
- `packages/shared/test/prompt-eval.test.ts`
- `packages/shared/test/prompt-target-profiles.test.ts`
