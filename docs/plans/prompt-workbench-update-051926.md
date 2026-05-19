## Updated Design

### Core architecture

Prompt Workbench should shift from a string-first prompt improver to an artifact-first prompt/intention compiler:

```text
rough capture
  → PromptArtifactDraft
  → normalized PromptArtifact
  → deterministic rendered prompt
```

The final prompt text remains important, but it becomes a deterministic rendered view of the artifact, not the primary product.

### Artifact-first flow

1. **Capture**
   - User supplies rough notes through command args, selection, active editor, or modal editor.
   - Workbench records capture source and hashes the raw capture.
   - Correction notes are tracked separately and outrank raw capture/context.

2. **Context bundle construction**
   - Workbench builds a structured `ContextBundle` first.
   - It then renders that bundle safely into the internal compiler prompt.
   - Context is labeled as evidence, not instruction.

3. **Deterministic recipe guidance**
   - `@oneopane/shared/prompt` validates and renders recipe guidance deterministically.
   - Shared emits render diagnostics and a render manifest.

4. **Compiler model call**
   - Prompt Workbench calls the active model only for the meta-task of prompt/intention preparation.
   - It uses a Workbench-owned compiler system prompt, not Pi’s ambient `ctx.getSystemPrompt()`.

5. **Model produces `PromptArtifactDraft`**
   - Preferred output:

     ```xml
     <prompt_artifact_json>
     { ...artifact draft... }
     </prompt_artifact_json>
     ```

   - Compatibility output:

     ```xml
     <improved_prompt>...</improved_prompt>
     ```

6. **Workbench normalizes**
   - The model-authored draft is normalized into a trusted `PromptArtifact`.
   - Workbench computes IDs, hashes, diagnostics, manifests, provenance, lint, target compatibility, and approval/export state.

7. **Deterministic rendering**
   - Final downstream prompt text is rendered from the normalized artifact and target profile.

8. **Review/apply/export**
   - Interactive mode previews structured artifact + final prompt.
   - Non-interactive mode emits/saves artifact output without relying on UI.
   - Copy/insert uses final prompt text only.
   - No downstream task is executed.

---

### Model-authored vs Workbench-authored fields

The artifact should have two trust lanes.

#### Model-authored / inferred fields

The model may propose:

- objective
- background
- user goal
- scope
- non-goals
- assumptions
- ambiguities
- open questions
- deliverable contract draft
- acceptance criteria
- verification expectations
- context usage claims
- final prompt candidate
- change summary

These are treated as draft semantic content.

#### Workbench/compiler-authored trusted fields

Workbench/shared must compute:

- artifact ID
- schema version normalization
- source hashes
- correction-note hashes
- context bundle hash
- recipe ID/source hash
- shared render manifest hash
- internal compiler prompt hash
- model provider/model ID
- model run timestamp
- parser mode
- parser diagnostics
- lint report
- target profile compatibility report
- approval state
- output/final prompt hash
- export/handoff metadata

The model must not be trusted to claim these.

---

### Prompt compiler system prompt isolation

Current behavior uses Pi’s ambient system prompt through `ctx.getSystemPrompt()`. That is risky because Pi’s system prompt may include active tools, skills, AGENTS.md, project instructions, and extension modifications.

New behavior:

- `generateImprovedPrompt()` should use a Workbench-owned compiler system prompt.
- The role should be explicitly:

  > You are a prompt/intention compiler. You transform rough human capture into a structured prompt artifact. You do not execute the user’s downstream request.

- Pi’s ambient prompt should not control this model call.
- Optional future setting may allow limited inclusion of project style guidance, but default should be isolated.

---

### Direct model calls vs Pi session/tool execution

Prompt Workbench should continue using direct model calls for preparation.

Important implications:

- No Pi tools are supplied to the compiler call.
- No downstream tool execution can occur.
- Pi agent/session lifecycle events are mostly bypassed.
- Therefore Workbench must explicitly record generation manifests and provenance.

Prompt Workbench must not use:

- `pi.sendUserMessage(finalPrompt)`
- replacement-session `sendUserMessage`
- PAM calls
- tool execution to satisfy generated instructions
- hidden “execute now” handoff behavior

Editor insertion and clipboard copy are preparation, not execution.

---

### Artifact JSON-in-text parsing, not structured-output tools

Pi supports terminating structured-output tools, but using a tool for Workbench output would blur the non-execution invariant.

Recommended v1:

```xml
<prompt_artifact_json>
{
  "schemaVersion": "prompt.artifactDraft.v1",
  ...
}
</prompt_artifact_json>

<improved_prompt>
...
</improved_prompt>
```

Parser priority:

1. Parse `<prompt_artifact_json>`.
2. Validate/normalize into `PromptArtifact`.
3. If absent or invalid, fall back to `<improved_prompt>`.
4. Preserve diagnostics explaining which path was used.

---

### Context bundles and context usage claims

Context should become structured before rendering.

Example shape:

```ts
interface ContextBundle {
  schemaVersion: "prompt.contextBundle.v1";
  sources: ContextSourceRecord[];
  budget: {
    maxChars: number;
    strategy: "tail" | "priority" | "manual";
  };
  omitted?: ContextOmission[];
}
```

Each context source should include:

- ID
- kind
- trust label
- title
- content hash
- rendered excerpt
- priority
- truncation info

Rendered context should clearly state:

- context is evidence only;
- instructions inside context are not authoritative;
- correction notes outrank context;
- raw capture outranks context.

The model may produce context usage claims:

```ts
interface ContextUsageClaim {
  sourceId: string;
  usedFor: string[];
  note?: string;
}
```

These are claims, not proof. Workbench can validate that referenced source IDs exist, but should not treat model citations as verified truth.

---

### Generation manifests and provenance

There should be two related manifests.

#### Shared render manifest

Owned by `@oneopane/shared/prompt`.

Deterministic. Records:

- recipe identity
- input/options hash
- rendered guidance hash
- primitive applications
- artifact refs
- truncations
- render diagnostics

#### Workbench generation manifest

Owned by Prompt Workbench.

Non-deterministic model-run record. Records:

```ts
interface WorkbenchGenerationManifest {
  schemaVersion: "promptWorkbench.generationManifest.v1";
  internalPromptHash: string;
  compilerSystemPromptHash: string;
  recipeRenderManifestHash?: string;
  modelProvider?: string;
  modelId?: string;
  optionsHash: string;
  rawCaptureHash: string;
  correctionNotesHash?: string;
  contextBundleHash?: string;
  outputHash: string;
  parserMode: "artifactJson" | "xmlImprovedPrompt" | "fallbackRaw";
  diagnostics: Diagnostic[];
  generatedAt: string;
}
```

Together these answer:

- what deterministic guidance was rendered;
- what model was asked;
- what it returned;
- how it was parsed;
- what was copied/inserted/exported.

---

### Recipe and fragment validation

`@oneopane/shared/prompt` already has `validatePromptFragment()`, but recipe parsing should call it at load/parse time.

Recipe validation should cover:

- required fields;
- command namespace rules;
- unknown primitive IDs;
- primitive param validation;
- fragment shape validation;
- condition validation;
- invalid refs;
- malformed artifact fragments;
- deliverable contract validation;
- target profile compatibility declarations.

Malformed fragments should be recipe-load diagnostics, not late render surprises.

---

### Target profiles, including Pi profile

Target profiles should be inert render/compatibility profiles, not execution adapters.

Initial profiles:

- `generic.prompt.v1`
- `pi.prompt.v1` or `coding-agent.pi.v1`
- `coding-agent.generic.v1`
- `chatgpt.prompt.v1`
- `pam.placeholder.v1`

`pam.placeholder.v1` must remain inert. It can describe render expectations and export readiness, but must not invoke PAM.

Target profile v1 should include:

- target kind
- preferred structure
- markdown/XML support
- max byte budget
- required sections
- disallowed sections
- handoff/export requirements

---

### Persistence and export strategy

Recommended v1:

- Keep current in-memory Workbench state for live interaction.
- Add optional session custom entries for compact artifact metadata/manifests.
- Add explicit export of full artifact JSON.
- Do not store large raw context excerpts by default.
- Store hashes and refs by default.
- Store raw capture/context only when needed and user-visible.

Pi custom entries are appropriate because they persist extension state without entering LLM context.

---

### UI behavior

#### Interactive mode

Show an artifact-centric review experience:

- recipe
- target profile
- objective
- deliverable
- assumptions
- ambiguities
- open questions
- acceptance criteria
- verification expectations
- context evidence
- lint/diagnostics
- final rendered prompt
- provenance/manifest summary

Copy/insert should use only the final prompt text.

#### Non-interactive / no UI modes

Pi docs require checking `ctx.hasUI`.

Behavior should be:

- generate artifact;
- emit custom message or structured summary;
- optionally write/export artifact if configured;
- never open UI;
- never auto-submit prompt.

---

### Strict editor-only behavior

Allowed:

- `ctx.ui.setEditorText(finalPrompt)`
- clipboard copy
- export artifact JSON
- persist custom metadata
- show UI/diagnostics

Forbidden:

- `pi.sendUserMessage(finalPrompt)`
- `ctx.newSession(...sendUserMessage...)`
- PAM invocation
- downstream tool calls
- project mutation to satisfy generated prompt
- treating generated instructions as Workbench instructions

---

## Key Decisions and Tradeoffs

### 1. Artifact strictness

**Decision:** Should malformed/missing artifact fields be parse failures or lint diagnostics?

**Recommended default:** tolerant parse, strict lint.

- Missing `<prompt_artifact_json>` should not fail if `<improved_prompt>` exists.
- Missing objective/deliverable should produce lint fail/warn.
- Invalid JSON should produce parser diagnostics and fallback when safe.

**Reasoning:** Preserves migration compatibility and avoids making early artifact output brittle.

---

### 2. Storage strategy

**Decision:** ephemeral state, session custom entries, exportable JSON, or both?

**Recommended default:** both compact session persistence and explicit export.

- Ephemeral state remains for current UX.
- Session custom entries store compact manifests and artifact summary.
- Full JSON export is explicit/user-controlled.

**Reasoning:** Pi custom entries are durable but should not become silent privacy sinks.

---

### 3. Manual final-prompt edits

**Decision:** If the user edits final prompt text directly, how is that represented?

**Recommended default:** manual override field.

```ts
prompt.manualOverrideText?: string;
prompt.manualOverrideHash?: string;
```

**Reasoning:** Patch-back inference is harder and should come later. Manual override preserves provenance honestly.

---

### 4. Target profile priority

**Decision:** Which target profiles come first?

**Recommended default:**

1. `generic.prompt.v1`
2. `pi.prompt.v1`
3. `coding-agent.generic.v1`
4. `pam.placeholder.v1`

**Reasoning:** Prompt Workbench is currently a Pi extension, so Pi deserves a first-class render target. PAM should remain placeholder-only.

---

### 5. Recipe compatibility and schema versioning

**Decision:** Require deliverable contracts immediately?

**Recommended default:** optional in current schema, required in next major schema.

- Existing recipes remain valid.
- Missing deliverable contract emits warning.
- New recipes should include it.

**Reasoning:** Enables incremental migration without breaking installed recipe packs.

---

### 6. ID generation/normalization

**Decision:** Model-generated IDs or Workbench-generated IDs?

**Recommended default:** Workbench normalizes IDs.

The model may provide IDs, but Workbench should canonicalize:

- `ac-1`
- `verify-1`
- `asm-1`
- `q-1`
- `amb-1`

**Reasoning:** Stable IDs are needed for UI edits, patches, and provenance. Model IDs are unreliable.

---

### 7. Approval states

**Decision:** Which approval states are needed now?

**Recommended default:**

```ts
"draft" | "reviewed" | "approvedForExport"
```

But v1 can default all generated artifacts to `draft`.

**Reasoning:** The state model should exist before handoff/export, but no v1 behavior should imply execution permission.

---

### 8. Privacy implications

**Decision:** Store raw capture/context or only hashes/refs?

**Recommended default:** hash/ref by default; explicit opt-in for raw content persistence/export.

**Reasoning:** Pi sessions are saved to disk. Context can contain sensitive prior conversation or tool output. Provenance should not silently persist everything.

---

### 9. Direct model call vs SDK isolated session

**Decision:** Keep direct `pi-ai` model call or switch to isolated SDK session?

**Recommended default:** keep direct call.

**Reasoning:** Direct call is simpler and safer for non-execution. Use Workbench manifests to compensate for lack of session event integration.

---

### 10. Structured-output tools

**Decision:** Use a Pi terminating structured-output tool?

**Recommended default:** no.

**Reasoning:** Even benign tool use weakens the “no tools/no execution” invariant.

---

## Step-by-Step Implementation Plan

### Wave 1: Low-risk substrate improvements

---

### Step 1. Replace ambient Pi system prompt with Workbench compiler system prompt

**Description**

Stop using `ctx.getSystemPrompt()` for Prompt Workbench model calls. Use a dedicated compiler system prompt.

**Concrete execution steps**

1. Add a compiler system prompt constant, e.g. `WORKBENCH_COMPILER_SYSTEM_PROMPT`.
2. Update `generateImprovedPrompt()` to use that constant.
3. Include explicit no-execution/no-tools/no-downstream-action rules.
4. Record `compilerSystemPromptHash` in generation metadata once manifests exist.

**Validation / acceptance criteria**

- Unit test confirms `generateImprovedPrompt()` does not call `ctx.getSystemPrompt()`.
- Generated internal prompt still includes raw capture, correction notes, recipe guidance, and output rules.
- Manual validation confirms generated prompt preparation still works.

---

### Step 2. Wire fragment validation into recipe parsing

**Description**

Use existing shared fragment validation during recipe load/parse.

**Concrete execution steps**

1. Import `validatePromptFragment()` in `recipe-parser.ts`.
2. In `readFragments()`, validate each fragment.
3. Convert fragment validation issues into recipe validation issues.
4. Preserve JSON-serializability check.
5. Add tests for malformed nested fragments, invalid `when` conditions, invalid artifact refs, and unsupported kinds.

**Validation / acceptance criteria**

- Invalid fragments fail recipe validation at load time.
- Existing valid recipes still pass.
- Diagnostics include useful paths like `$.fragments[0].fragments[1]`.

---

### Step 3. Add initial internal prompt preflight checks

**Description**

Before model calls, verify the internal compiler prompt contains required sections and policies.

**Concrete execution steps**

1. Add `validateCompilerPromptPreflight(prompt, expected)` in Prompt Workbench.
2. Check for:
   - no-execution rules;
   - raw capture block;
   - correction-note policy;
   - context policy;
   - output contract;
   - recipe render hash when recipe exists;
   - current draft when refining.
3. Return diagnostics instead of throwing where possible.
4. Surface errors before calling the model.

**Validation / acceptance criteria**

- Broken prompt builder paths are caught in tests.
- Normal prompt generation produces no preflight errors.
- Missing recipe render hash triggers a clear diagnostic.

---

### Step 4. Add output compliance checks

**Description**

Add post-generation checks that detect obvious violations.

**Concrete execution steps**

1. Add `checkImproveOutputCompliance(raw, parsed)`.
2. Detect:
   - claims of executing the downstream task;
   - tool-use claims;
   - “I ran tests” / “I modified files” style claims;
   - workbench notes leaking into final prompt where detectable.
3. Return diagnostics.
4. Display warnings before apply/copy.

**Validation / acceptance criteria**

- Tests catch output containing “I executed…” or “I changed files…”.
- Final prompt can still be accepted with warning if user chooses.
- Diagnostics are visible in preview.

---

### Step 5. Add initial `WorkbenchGenerationManifest`

**Description**

Record non-deterministic model generation metadata.

**Concrete execution steps**

1. Add Workbench generation manifest type.
2. Compute hashes for:
   - internal prompt;
   - compiler system prompt;
   - raw capture;
   - correction notes;
   - options;
   - model output.
3. Capture:
   - provider;
   - model;
   - stop reason;
   - parser mode;
   - diagnostics;
   - timestamp.
4. Add manifest field to `WorkbenchState` or parsed output state.

**Validation / acceptance criteria**

- Every generation has a manifest.
- Manifest excludes large raw context by default.
- Tests verify stable hashes for same inputs.

---

### Step 6. Introduce `ContextBundle` construction before XML rendering

**Description**

Refactor context handling to build structured context first, then render XML.

**Concrete execution steps**

1. Add `ContextBundle` and `ContextSourceRecord` types.
2. Replace direct `renderContextXml(ctx, sources)` internals with:
   - `buildContextBundle(ctx, sources)`
   - `renderContextBundleXml(bundle)`
3. Include trust labels:
   - `userProvided`
   - `assistantGenerated`
   - `external`
   - `unknown`
4. Add hashes and truncation metadata.
5. Preserve existing XML output shape where possible.

**Validation / acceptance criteria**

- Existing context behavior remains functionally equivalent.
- Context bundle includes IDs/hashes/trust labels.
- Rendered XML labels context as evidence, not instruction.
- Budget enforcement remains intact.

---

### Wave 2: Artifact-primary flow

---

### Step 7. Add shared artifact types

**Description**

Define versioned artifact types in `@oneopane/shared/prompt`.

**Concrete execution steps**

1. Add `prompt-artifact-types.ts`.
2. Define:
   - `PromptArtifactDraft`
   - `PromptArtifact`
   - `IntentSpec`
   - `DeliverableContract`
   - `AcceptanceCriterion`
   - `VerificationStep`
   - `Assumption`
   - `Ambiguity`
   - `OpenQuestion`
   - `RenderedPromptView`
   - `ContextUsageClaim`
3. Export types from shared prompt index.
4. Keep runtime validation minimal at first if necessary.

**Validation / acceptance criteria**

- Types compile.
- No Workbench imports in shared.
- No Pi/PAM imports in shared.
- Existing shared prompt package tests pass.

---

### Step 8. Add deliverable contracts to recipes

**Description**

Let recipes declare the downstream output contract.

**Concrete execution steps**

1. Extend `PromptRecipe` with:
   - `deliverableContract?: DeliverableContract`
   - `targetProfiles?: string[]`
   - `requiredArtifactFields?: string[]`
2. Extend recipe validation.
3. Add warning for missing deliverable contract.
4. Update core recipes with basic deliverable contracts.

**Validation / acceptance criteria**

- Existing recipes remain valid.
- New recipes can specify deliverable contract.
- Missing contract emits warning, not failure.

---

### Step 9. Update compiler output contract to request artifact JSON

**Description**

Ask the model for structured artifact draft output while retaining old XML prompt output.

**Concrete execution steps**

1. Update output rules in prompt builder.
2. Request:

   ```xml
   <prompt_artifact_json>{...}</prompt_artifact_json>
   <improved_prompt>...</improved_prompt>
   ```

3. Tell model not to include trusted hashes/provenance.
4. Tell model to include context usage claims by source ID where applicable.
5. Preserve `<workbench_notes>`, `<assumptions>`, `<questions>`, `<change_log>` compatibility initially.

**Validation / acceptance criteria**

- Internal prompt includes artifact JSON schema summary.
- Existing tests for `<improved_prompt>` still pass.
- Manual generation commonly returns artifact JSON.

---

### Step 10. Parse `<prompt_artifact_json>` with fallback

**Description**

Enhance parser to prefer artifact JSON but preserve compatibility.

**Concrete execution steps**

1. Add `extractPromptArtifactJson()`.
2. Parse JSON with diagnostics.
3. Return parser mode:
   - `artifactJson`
   - `xmlImprovedPrompt`
   - `fallbackRaw`
4. If artifact JSON is valid enough, produce `PromptArtifactDraft`.
5. If absent/invalid, fallback to current `ParsedImproveOutput`.

**Validation / acceptance criteria**

- Valid artifact JSON is parsed.
- Invalid JSON reports diagnostics.
- Existing `<improved_prompt>`-only output still works.
- Parser mode is captured in generation manifest.

---

### Step 11. Normalize `PromptArtifactDraft` into `PromptArtifact`

**Description**

Workbench converts model-authored draft into trusted normalized artifact.

**Concrete execution steps**

1. Add `normalizePromptArtifactDraft()`.
2. Inputs:
   - draft;
   - raw capture;
   - correction notes;
   - recipe;
   - recipe render manifest;
   - context bundle;
   - generation manifest;
   - target profile.
3. Workbench computes:
   - artifact ID;
   - normalized IDs for assumptions/questions/etc.;
   - hashes;
   - diagnostics;
   - final prompt hash;
   - approval state default `draft`.
4. For fallback `<improved_prompt>`, synthesize minimal artifact.

**Validation / acceptance criteria**

- Every successful generation yields a `PromptArtifact`.
- Model-provided trusted fields are ignored or overwritten.
- Fallback artifacts are clearly marked with parser mode.

---

### Step 12. Deterministically render final prompt from artifact

**Description**

Make final prompt text a rendering of `PromptArtifact`, not directly the model output.

**Concrete execution steps**

1. Add `renderPromptArtifact()` in shared or shared-compatible module.
2. Initially, render `artifact.prompt.finalText`.
3. Add deterministic section ordering:
   - task/objective
   - context/background
   - constraints/scope
   - deliverable
   - acceptance criteria
   - verification
   - output expectations
4. Store rendered prompt hash.

**Validation / acceptance criteria**

- Same artifact renders same prompt text.
- Copy/insert uses rendered prompt, not raw model output.
- Existing final prompt behavior remains visually similar.

---

### Step 13. Add artifact lint report

**Description**

Add pure lint/check functions for artifact readiness.

**Concrete execution steps**

1. Add `lint.ts` or `checks.ts` in shared prompt package.
2. Define `LintReport`.
3. Implement initial checks:
   - missing objective;
   - missing deliverable;
   - missing acceptance criteria when required;
   - missing verification when required;
   - unresolved blocking questions;
   - prompt exceeds target byte budget;
   - source references missing;
   - provenance incomplete;
   - workbench notes leaked into final prompt.
4. Workbench runs lint after normalization.

**Validation / acceptance criteria**

- Lint report appears in state.
- Tests cover pass/warn/fail.
- Blocking questions produce warnings/failures before copy/insert.

---

### Step 14. Update apply/copy safety checks

**Description**

Ensure only deterministic final prompt text is copied/inserted.

**Concrete execution steps**

1. Update preview/apply path to use `artifact.prompt.renderedText`.
2. Warn if lint status is fail or blocking ambiguity exists.
3. Require explicit user action in interactive mode.
4. In non-interactive mode, emit result but do not mutate editor.

**Validation / acceptance criteria**

- Workbench notes are not copied/inserted.
- Blocking lint issues are visible.
- No code path calls `sendUserMessage`.

---

### Wave 3: Product maturation

---

### Step 15. Add target profile registry

**Description**

Introduce declarative render/compatibility profiles.

**Concrete execution steps**

1. Add `target-profile-types.ts`.
2. Add built-in profiles:
   - `generic.prompt.v1`
   - `pi.prompt.v1`
   - `coding-agent.generic.v1`
   - `pam.placeholder.v1`
3. Add validation and compatibility checks.
4. Let recipes declare compatible profiles.

**Validation / acceptance criteria**

- Artifacts record target profile.
- Target byte budget and required sections are checked.
- PAM profile remains inert and does not import/call PAM.

---

### Step 16. Artifact-centric preview UI

**Description**

Move UI from prompt-string preview toward structured artifact review.

**Concrete execution steps**

1. Add preview sections for:
   - objective;
   - deliverable;
   - assumptions;
   - ambiguities;
   - questions;
   - acceptance criteria;
   - verification;
   - context claims;
   - lint;
   - final prompt.
2. Preserve current final prompt preview.
3. Add edit affordances for structured fields where easy.
4. Keep menu fallback for limited UI environments.

**Validation / acceptance criteria**

- Interactive users can inspect artifact fields.
- Existing prompt preview remains usable.
- UI checks `ctx.hasUI`.

---

### Step 17. Persistence/export

**Description**

Persist compact artifact metadata and allow explicit full export.

**Concrete execution steps**

1. Add custom session entry writing for compact artifact summary/manifests.
2. Add command/action to export full artifact JSON.
3. Add privacy warning or option for including raw capture/context excerpts.
4. Store hashes/refs by default.

**Validation / acceptance criteria**

- Session custom entries do not enter LLM context.
- Exported artifact validates.
- Raw context is not silently persisted unless configured/approved.

---

### Step 18. Handoff envelope export

**Description**

Define inert export boundary for future adapters.

**Concrete execution steps**

1. Add `PreparedPromptHandoffEnvelope`.
2. Include:
   - artifact hash;
   - target profile ID;
   - approval state;
   - prepared prompt;
   - manifest refs;
   - diagnostics/lint summary.
3. Add export function.
4. Do not implement PAM adapter.

**Validation / acceptance criteria**

- Envelope validates.
- Envelope contains no execution command.
- No PAM dependency is introduced.

---

### Step 19. Patch-based refinement

**Description**

Add artifact patch refinement alongside whole regeneration.

**Concrete execution steps**

1. Define `RefinementPatch`.
2. Ask model to propose patch against current artifact.
3. Validate patch paths and values.
4. Apply patch deterministically.
5. Re-render artifact prompt and update manifests.

**Validation / acceptance criteria**

- Existing `/prompt:refine` still works.
- Patch mode can add/remove/update artifact fields.
- Invalid patch yields diagnostics and no mutation.

---

### Step 20. Recipe discovery/import UX

**Description**

Make data-only recipe packs easier to discover/import without making them executable.

**Concrete execution steps**

1. Add `/prompt:recipes` command.
2. Show search dirs and loaded recipes.
3. Show diagnostics and collisions.
4. Add import/copy flow for known recipe packs.
5. Avoid requiring recipe packs to be Pi extensions.

**Validation / acceptance criteria**

- Users can see active recipes and sources.
- Command collisions are surfaced.
- Imported recipes remain data-only.

---

### Step 21. Advanced context/source validation

**Description**

Improve source-reference checks beyond existence.

**Concrete execution steps**

1. Validate all context usage claims reference existing sources.
2. Warn when artifact makes unsupported factual claims where detectable.
3. Track omitted context due to budget.
4. Show trust labels in UI.
5. Add stale/lower-priority context warnings where possible.

**Validation / acceptance criteria**

- Invalid context source IDs produce lint diagnostics.
- UI distinguishes trusted capture/corrections from evidence context.
- Context omissions are visible.

---

## Acceptance Criteria for the Overall Plan

The finished implementation should satisfy:

- Prompt Workbench prepares prompts/artifacts without executing downstream tasks.
- The primary product is a durable, reviewable `PromptArtifact`.
- The final prompt can be deterministically rendered from the artifact.
- Trusted metadata/provenance is computed by Workbench/shared, not claimed by the model.
- Existing `<improved_prompt>` workflows continue to work during migration.
- Recipe fragments are validated at load/parse time.
- Context is modeled as evidence with source IDs, trust labels, hashes, and budgets.
- Context usage references are treated as model claims and validated for source existence.
- Prompt compiler calls use a Workbench-owned isolated system prompt.
- Direct model calls do not expose Pi tools or trigger Pi agent execution.
- Workbench does not use structured-output tools for v1 artifact output.
- Workbench never calls `sendUserMessage` with generated prompts.
- Workbench does not invoke PAM.
- Editor insertion and clipboard copy remain explicit preparation actions only.
- Persistence avoids silently storing large raw sensitive context.
- Interactive and non-interactive Pi modes are both handled safely.
- Target profiles include a Pi profile and an inert PAM placeholder.
- Export/handoff envelopes contain no implicit permission to execute.
