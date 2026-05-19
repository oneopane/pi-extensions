## Step-by-step implementation plan

### Wave 1: Compiler and validation foundation

#### Step 1. Replace ambient Pi system prompt with Workbench compiler system prompt

**Description**

Use a dedicated Workbench compiler system prompt for direct compiler calls. This is an immediate correctness fix for the direct `pi-ai.stream()` path.

**Execution steps**

1. Add `WORKBENCH_COMPILER_SYSTEM_PROMPT`.
2. Update compiler generation to use this prompt instead of `ctx.getSystemPrompt()`.
3. Keep no-execution, no-downstream-action, context-trust, and output-channel rules in the compiler system prompt.
4. Ensure wording says “do not call downstream/execution tools; use only the Workbench output channel when supplied.”
5. Record `compilerSystemPromptHash` once generation manifests exist.

**Acceptance criteria**

- Tests assert `ctx.getSystemPrompt()` is not called for compiler generation.
- Tests cover the direct stream path that sends the model request.
- Compiler prompt includes no-execution and output-channel rules without contradiction.
- Direct model calls still use active model/auth/cancellation plumbing.

---

#### Step 2. Wire fragment validation into recipe parsing

**Description**

Validate recipe fragments at load/parse time.

**Execution steps**

1. Import `validatePromptFragment()` in recipe parsing/loading.
2. Validate each recipe fragment.
3. Convert fragment issues into recipe validation diagnostics.
4. Preserve JSON-serializability checks.
5. Add tests for malformed nested fragments, invalid conditions, invalid artifact refs, and unsupported kinds.

**Acceptance criteria**

- Invalid fragments fail or warn during recipe loading according to policy.
- Existing valid recipes still pass.
- Diagnostics include useful paths.

---

#### Step 3. Add compiler prompt preflight checks

**Description**

Before model calls, verify that the internal compiler prompt contains required sections and policies.

**Execution steps**

1. Add `validateCompilerPromptPreflight(prompt, expected)`.
2. Check for:
   - no-execution rules;
   - no downstream/execution tool rule;
   - allowed Workbench output-channel rule;
   - raw capture block;
   - correction-note policy;
   - context policy;
   - recipe render hash when recipe exists;
   - current draft when refining.
3. Return diagnostics before model invocation.

**Acceptance criteria**

- Broken prompt builder paths are caught in tests.
- Normal prompt generation produces no preflight errors.
- Contradictory “do not call tools” / “call output tool” wording is caught or removed.
- Missing recipe render hash yields a clear diagnostic.

---

#### Step 4. Add output compliance checks

**Description**

Detect obvious violations after generation and before apply/copy.

**Execution steps**

1. Add `checkImproveOutputCompliance(raw, parsedOrArtifact)`.
2. Detect:
   - claims of executing the downstream task;
   - claims of running tests/modifying files;
   - claims of downstream/execution tool use;
   - generated prompt submission claims;
   - workbench notes leaking into final prompt where detectable.
3. Do not flag the allowed `prompt_workbench_output` channel itself.
4. Surface warnings/errors in preview.

**Acceptance criteria**

- Tests catch “I executed…” / “I changed files…” style output.
- Tests do not flag allowed output-channel use.
- User can see warnings before accepting.
- Final prompt can still be accepted with explicit user choice if warnings are non-blocking.

---

#### Step 5. Add `WorkbenchGenerationManifest`

**Description**

Record non-deterministic generation metadata.

**Execution steps**

1. Add manifest type.
2. Compute hashes for internal prompt, compiler system prompt, raw capture, correction notes, options, context bundle, model output, and output schema.
3. Capture provider/model/API, stop reason, output channel attempted/used, provider tool-choice mode, fallback reason, parser mode, diagnostics, streaming preview flag/mode, compiler reasoning mode, and timestamp.
4. Attach manifest to Workbench state or parsed output state.

**Acceptance criteria**

- Every generation has a manifest.
- Manifest excludes large raw context by default.
- Manifest records structured-output attempt/use/fallback reason.
- Manifest records compiler reasoning decision.
- Stable inputs yield stable hashes for deterministic fields.

---

#### Step 6. Introduce `ContextBundle`

**Description**

Build structured context before rendering it into compiler prompt text.

**Execution steps**

1. Add `ContextBundle` and `ContextSourceRecord` types.
2. Split current context logic into:
   - `buildContextBundle(ctx, sources)`;
   - `renderContextBundleXml(bundle)`.
3. Add source IDs, hashes, trust labels, priorities, truncation metadata, privacy class, and omitted-source records.
4. Preserve current rendered context behavior where possible.

**Acceptance criteria**

- Existing context behavior remains functionally equivalent.
- Bundle includes IDs/hashes/trust labels/privacy class.
- Rendered context labels itself as evidence, not instruction.
- Budget behavior remains intact.

---

### Wave 2: Artifact-primary flow

#### Step 7. Add shared artifact types

**Description**

Define versioned artifact types in `@oneopane/shared/prompt`.

**Execution steps**

1. Add artifact type module.
2. Define:
   - `PromptArtifactDraft`;
   - `PromptArtifact`;
   - `IntentSpec`;
   - `DeliverableContract`;
   - `AcceptanceCriterion`;
   - `VerificationStep`;
   - `Assumption`;
   - `Ambiguity`;
   - `OpenQuestion`;
   - `RenderedPromptView`;
   - `ContextUsageClaim`.
3. Export from shared prompt index.
4. Keep runtime validation minimal initially if needed.

**Acceptance criteria**

- Types compile.
- Shared has no Prompt Workbench or PAM imports.
- Existing shared prompt tests pass.

---

#### Step 8. Add deliverable contracts to recipes

**Description**

Let recipes declare downstream deliverable expectations.

**Execution steps**

1. Extend `PromptRecipe` with optional deliverable/target fields.
2. Extend validation.
3. Warn when deliverable contract is missing.
4. Update current recipe pack with basic contracts.

**Acceptance criteria**

- Existing recipes remain valid.
- New recipes can specify deliverable contracts.
- Missing contract emits warning, not failure.

---

#### Step 9. Extend `prompt_workbench_output` with artifact drafts

**Description**

Carry `PromptArtifactDraft` through the primary structured output channel.

**Execution steps**

1. Extend `StructuredImproveOutput` with `artifactDraft?: PromptArtifactDraft`.
2. Extend `PROMPT_WORKBENCH_OUTPUT_TOOL` schema.
3. Add runtime validation for `artifactDraft` with pathful diagnostics.
4. Strip or reject model-provided trusted/provenance fields before normalization.
5. Define policy for partial artifact drafts: accept partial draft with lint diagnostics, but block malformed draft shapes.
6. Update output rules to prefer `prompt_workbench_output` with `artifactDraft` and `improvedPrompt`.
7. Keep text fallback instructions for `<prompt_artifact_json>` and `<improved_prompt>`.
8. Ensure streaming preview still uses `improvedPrompt`.

**Acceptance criteria**

- Structured output can carry an artifact draft.
- Artifact draft validation produces useful diagnostics.
- Existing structured-output compatibility remains.
- Text-only providers still work through strict fallback.
- Streaming preview continues to update.

---

#### Step 10. Extract artifact drafts from structured output and text fallback

**Description**

Prefer structured output, then text artifact JSON, then legacy improved prompt.

**Execution steps**

1. Extract `artifactDraft` from `prompt_workbench_output`.
2. Validate the draft before normalization.
3. Parse `<prompt_artifact_json>` if structured artifact draft is absent/invalid and text fallback is available.
4. Synthesize minimal draft from strict `<improved_prompt>` when needed.
5. Record output channel, parser mode, provider fallback reason, and validation diagnostics.
6. Return blocking diagnostics if only raw fallback exists in normal generation.

**Acceptance criteria**

- Valid structured artifact draft is preferred.
- Invalid structured artifact draft reports diagnostics.
- Fallback paths record parser mode and reason.
- Normal generation does not use raw fallback.

---

#### Step 11. Normalize `PromptArtifactDraft` into `PromptArtifact`

**Description**

Convert model-authored draft into trusted normalized artifact.

**Execution steps**

1. Add `normalizePromptArtifactDraft()`.
2. Inputs include draft, raw capture, correction notes, recipe, recipe render manifest, context bundle, generation manifest, and target profile.
3. Compute artifact ID, normalized child IDs, hashes, diagnostics, lint inputs, target compatibility, final prompt hash, and approval state.
4. Ignore/overwrite model-provided trusted fields.
5. Synthesize minimal artifact for `<improved_prompt>` fallback.

**Acceptance criteria**

- Every successful generation yields a `PromptArtifact`.
- Model-provided trusted fields are not trusted.
- Fallback artifacts clearly identify parser/output mode.

---

#### Step 12. Deterministically render final prompt from artifact

**Description**

Make final prompt text a render view of `PromptArtifact`.

**Execution steps**

1. Add `renderPromptArtifact()`.
2. Migration may render `finalPromptCandidate` / `improvedPrompt` first.
3. Target state renders from structured fields with deterministic ordering:
   - objective;
   - context/background;
   - constraints/scope;
   - deliverable;
   - acceptance criteria;
   - verification;
   - output expectations.
4. Store rendered prompt hash.

**Acceptance criteria**

- Same artifact renders same prompt text.
- Copy/insert uses rendered prompt, not raw model output.
- Existing final prompt behavior remains visually similar during migration.

---

#### Step 13. Add artifact lint report

**Description**

Add pure lint/check functions for artifact readiness.

**Execution steps**

1. Define `LintReport`.
2. Implement checks for missing objective, missing deliverable, required acceptance/verification, blocking questions, target byte budget, missing source refs, provenance gaps, and workbench-note leakage.
3. Run lint after normalization.

**Acceptance criteria**

- Lint report appears in state.
- Tests cover pass/warn/fail.
- Blocking issues are visible before copy/insert.

---

#### Step 14. Update apply/copy safety checks

**Description**

Ensure only deterministic final prompt text is copied/inserted.

**Execution steps**

1. Apply/copy from rendered artifact prompt.
2. Warn if lint status is fail or blocking ambiguity exists.
3. Require explicit user action in interactive modes.
4. In no-UI modes, emit result but do not mutate editor.
5. Assert no path calls `sendUserMessage` with generated prompt.

**Acceptance criteria**

- Workbench notes are not copied/inserted.
- Blocking lint is visible.
- No generated prompt is submitted or executed.

---

### Wave 3: Product maturation

#### Step 15. Add target profile registry

**Description**

Introduce inert render/compatibility profiles.

**Execution steps**

1. Add target profile types.
2. Add built-in profiles.
3. Add validation and compatibility checks.
4. Let recipes declare compatible profiles.
5. Add optional Pi live snapshot checks.

**Acceptance criteria**

- Artifacts record target profile.
- Target byte budget and required sections are checked.
- PAM profile remains inert.

---

#### Step 16. Artifact-centric preview UI

**Description**

Move UI from prompt-string preview toward structured artifact review while preserving streaming prompt preview.

**Execution steps**

1. Add preview sections for objective, deliverable, assumptions, ambiguities, questions, acceptance criteria, verification, context claims, lint, target compatibility, provenance, and final prompt.
2. Use Pi-native custom overlay/TUI components where available: `ctx.ui.custom()`, `Markdown`, `SelectList`, `SettingsList`, loading components, `setStatus`, and `setWidget`.
3. Preserve current final prompt preview.
4. Preserve streaming `improvedPrompt` preview.
5. Add structured-field edit affordances where easy.
6. Keep menu/RPC/no-UI fallbacks.

**Acceptance criteria**

- Interactive users can inspect artifact fields.
- Existing prompt preview remains usable.
- Streaming preview does not regress.
- RPC and no-UI modes remain usable.

---

#### Step 17. Persistence/export

**Description**

Persist compact artifact metadata and allow explicit full export.

**Execution steps**

1. Add custom session entry writing for compact summaries/manifests via `pi.appendEntry()`.
2. Rehydrate from active branch.
3. Add optional compact custom message renderer for artifact/lint/provenance summaries.
4. Add full artifact JSON export.
5. Add privacy option for raw capture/context excerpts.
6. Store hashes/refs by default.

**Acceptance criteria**

- Custom entries do not enter LLM context.
- Displayed/sent summaries are compact and sanitized.
- Branch navigation restores the correct Workbench artifact state for the active branch.
- Exported artifact validates.
- Raw context is not silently persisted.

---

#### Step 18. Handoff envelope export and inert events

**Description**

Define inert export boundary for future adapters and extension interoperability.

**Execution steps**

1. Add `PreparedPromptHandoffEnvelope`.
2. Include artifact hash, target profile, approval state, prepared prompt, manifest refs, diagnostics/lint summary.
3. Add export function.
4. Optionally emit `pi.events.emit("prompt-workbench:artifact-prepared", metadata)` with hashes/refs only by default.
5. Do not implement PAM adapter.

**Acceptance criteria**

- Envelope validates.
- Envelope contains no execution command.
- Event payload contains no implicit execution command and no large raw context by default.
- No PAM dependency is introduced.

---

#### Step 19. Patch-based refinement

**Description**

Add artifact patch refinement alongside whole regeneration.

**Execution steps**

1. Define `RefinementPatch`.
2. Ask model to propose patch against current artifact.
3. Validate patch paths/values.
4. Apply patch deterministically.
5. Re-render artifact prompt and update manifests.

**Acceptance criteria**

- Existing refine behavior still works.
- Patch mode can update structured fields.
- Invalid patch yields diagnostics and no mutation.

---

#### Step 20. Recipe discovery/import UX

**Description**

Make data-only recipe packs easier to discover/import.

**Execution steps**

1. Add `/prompt:recipes` command.
2. Show search dirs, loaded recipes, diagnostics, source provenance, and command collisions.
3. Include Pi package/resource provenance where relevant: Pi packages, `.pi/settings.json` resource paths, prompt-template-derived recipes, project-local recipes, and env/explicit paths.
4. Add reload/doctor/import flows.
5. Add argument completions for recipe IDs, target profiles, export formats, and common flags.
6. Avoid requiring recipe packs to be Pi extensions.

**Acceptance criteria**

- Users can see active recipes and sources.
- Command collisions are surfaced.
- Package/template/resource provenance is visible.
- Imported recipes remain data-only.

---

#### Step 21. Advanced context/source validation

**Description**

Improve source-reference checks beyond existence.

**Execution steps**

1. Validate context usage claims reference existing sources.
2. Track omitted context due to budget.
3. Show trust labels in UI.
4. Add stale/lower-priority context warnings where possible.
5. Validate Pi target assumptions against live tools/commands when target is `pi.prompt.v1`.

**Acceptance criteria**

- Invalid context IDs produce lint diagnostics.
- UI distinguishes trusted capture/corrections from evidence context.
- Context omissions are visible.

---

#### Step 22. Outcome feedback and eval capture

**Description**

Capture optional feedback so recipes and artifact rendering can improve over time.

**Execution steps**

1. Add optional feedback fields/actions:
   - accepted/rejected;
   - manually edited;
   - downstream success/failure;
   - recipe quality notes;
   - missing context/constraints.
2. Store feedback as compact metadata by default.
3. Let recipe packs include optional eval fixtures:
   - rough capture;
   - expected artifact fields;
   - expected lint status;
   - expected rendered prompt traits.
4. Add test/eval harness later for recipe quality.

**Acceptance criteria**

- Users can record feedback without executing downstream work.
- Feedback persistence respects privacy defaults.
- Recipe eval fixtures are data-only.

---

## Overall acceptance criteria

The finished implementation should satisfy:

- Prompt Workbench prepares prompts/artifacts without executing downstream tasks.
- The primary product is a durable, reviewable `PromptArtifact`.
- The final prompt can be deterministically rendered from the artifact.
- Trusted metadata/provenance is computed by Workbench/shared, not claimed by the model.
- Preferred compiler output uses direct `pi-ai.stream()` structured `prompt_workbench_output` args.
- Structured output is schema-guided and locally validated, not blindly trusted.
- Text/XML output remains fallback only.
- Normal generation does not silently apply raw fallback output.
- Streaming preview remains functional after artifact-first migration.
- Existing `<improved_prompt>` workflows continue to work during migration.
- Recipe fragments are validated at load/parse time.
- Context is modeled as evidence with source IDs, trust labels, hashes, budgets, omissions, and privacy classes.
- Context usage references are treated as model claims and validated for source existence.
- Prompt compiler calls use a Workbench-owned isolated system prompt.
- Compiler prompt wording distinguishes allowed local output-channel use from forbidden downstream/execution tool use.
- No full Pi agent/tool loop is used for compiler generation.
- No registered Pi extension tools, built-in tools, PAM tools, or downstream execution tools are exposed to compiler generation.
- Workbench never calls `sendUserMessage` with generated prompts.
- Workbench does not invoke PAM.
- Editor insertion and clipboard copy remain explicit preparation actions only.
- Persistence avoids silently storing large raw sensitive context.
- Displayed/sent summaries are compact and sanitized; full artifacts require explicit export/opt-in.
- Branch-aware persistence is validated against Pi `/tree` branch behavior.
- Interactive, RPC UI, and no-UI modes are handled safely.
- Target profiles include a Pi profile and an inert PAM placeholder.
- Export/handoff envelopes and inert events contain no implicit permission to execute.
- Outcome feedback and eval fixtures are optional, data-only, and privacy-aware.
