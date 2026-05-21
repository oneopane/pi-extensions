# 19. Step-by-step implementation plan

## Step 1 — Reconfirm baseline and debug fixture

**Description**  
Capture the current failure as a reproducible fixture before changing behavior.

**Execution items**

- Read `packages/prompt-workbench/model.ts` to confirm extraction and synthesis path.
- Read `packages/shared/src/prompt/artifacts.ts` to confirm artifact validation errors.
- Read `.pi/prompt-workbench/debug/structured-output-*.jsonl` for observed Codex payloads.
- Add a test fixture in Prompt Workbench tests using the observed malformed `contextUsageClaims`.

**Acceptance criteria**

- A failing test demonstrates that rich artifact fields are lost today.
- Test fixture contains actual representative Codex shape.

---

## Step 2 — Add adapter types

**Description**  
Introduce shared adapter abstractions without changing runtime behavior.

**Execution items**

- Create `packages/shared/src/structured-output/adapters/types.ts`.
- Define `StructuredOutputAdapterStrategy`.
- Define `StructuredOutputAdapter`.
- Export types from `packages/shared/src/structured-output/index.ts`.

**Acceptance criteria**

- Typecheck passes.
- No behavior changes yet.

---

## Step 3 — Add Codex adapter

**Description**  
Move Codex payload-hook knowledge into a named adapter.

**Execution items**

- Create `packages/shared/src/structured-output/adapters/codex-responses.ts`.
- Implement adapter matching `model.api === "openai-codex-responses"`.
- Implement `onPayload` setting Responses `tool_choice`.
- Add shared tests for payload mutation.

**Acceptance criteria**

- Codex adapter returns `strategy: "payload_hook_named_tool_choice"`.
- Test proves payload becomes `{ type: "function", name }`.
- No provider implementation is copied.

---

## Step 4 — Add adapter registry

**Description**  
Centralize adapter selection and unsupported diagnostics.

**Execution items**

- Create `packages/shared/src/structured-output/adapters/registry.ts`.
- Implement `resolveStructuredOutputAdapter(model, options?)`.
- Support `allowedAdapterIds`.
- Export registry from shared structured-output index.
- Add tests for Codex match and non-Codex unsupported.

**Acceptance criteria**

- Codex resolves successfully.
- `openai-responses`, `anthropic-messages`, and unknown APIs are unsupported when allowlist is Codex-only.
- Unsupported result carries clear diagnostic.

---

## Step 5 — Replace Prompt Workbench tool-choice helper usage

**Description**  
Route Prompt Workbench through the adapter registry.

**Execution items**

- Edit `packages/prompt-workbench/model.ts`.
- Replace direct `getForcedToolChoiceForPiModel()` use for Workbench structured mode.
- Use `resolveStructuredOutputAdapter(..., { allowedAdapterIds: ["openai-codex-responses"] })`.
- Preserve debug wrapping of adapter `onPayload`.

**Acceptance criteria**

- Prompt Workbench uses Codex adapter for Codex.
- Non-Codex structured mode fails before model call with the agreed message.
- Existing stream path still uses `pi-ai.stream()`.

---

## Step 6 — Add adapter metadata to manifest/debug

**Description**  
Make structured-output provenance explicit.

**Execution items**

- Edit `packages/prompt-workbench/types.ts`.
- Extend manifest output-channel metadata with adapter id/strategy/confidence.
- Edit `packages/prompt-workbench/manifest.ts`.
- Emit `adapter_selected` debug event in `model.ts`.
- Pass adapter metadata into manifest creation.

**Acceptance criteria**

- Manifest records adapter id and strategy.
- Debug logs show selected adapter before stream start.
- Existing manifest tests updated.

---

## Step 7 — Design permissive artifact sanitizer API

**Description**  
Add a sanitizer that can preserve valid optional artifact fields.

**Execution items**

- Read `packages/shared/src/prompt/artifacts.ts`.
- Add a new exported helper, for example:
  - `sanitizePromptArtifactDraft(value, options)`
  - or `validatePromptArtifactDraft(value, { optionalFieldPolicy: "sanitize" })`
- Keep existing strict behavior available.
- Add diagnostics for dropped fields/items.

**Acceptance criteria**

- Existing strict tests still pass or are intentionally updated.
- New sanitizer can return `ok: true` with `sanitizedDraft` after dropping malformed optional fields.

---

## Step 8 — Implement optional-field sanitation

**Description**  
Handle malformed nested optional fields without discarding the draft.

**Execution items**

- Edit artifact validation/sanitization logic.
- For `contextUsageClaims`, keep valid objects and drop invalid strings/items.
- For arrays like `acceptanceCriteria`, `verification`, `assumptions`, `ambiguities`, `openQuestions`, drop invalid items but keep valid strings/objects.
- For invalid optional scalar/object fields, drop the field.
- Add shared tests.

**Acceptance criteria**

- `contextUsageClaims: string[]` is dropped.
- Valid sibling fields remain.
- Diagnostics identify the dropped path.
- Root non-object draft remains invalid.

---

## Step 9 — Update Prompt Workbench validator to use sanitizer

**Description**  
Make Workbench validation permissive for artifact draft internals but strict for top-level output.

**Execution items**

- Edit `packages/prompt-workbench/model.ts`.
- In `validatePromptWorkbenchOutput()`, replace strict artifact failure with sanitizer result.
- Keep `improvedPrompt` required/derivable.
- Preserve sanitized draft when root is object and usable.
- Only synthesize minimal draft if draft is absent or root-unusable.

**Acceptance criteria**

- Observed Codex payload succeeds.
- Rich artifact fields are preserved.
- `artifact-draft-synthesized` is not emitted for only malformed optional fields.

---

## Step 10 — Narrow synthesis semantics

**Description**  
Prevent synthesis from replacing a mostly valid artifact draft.

**Execution items**

- Edit `synthesizePromptWorkbenchOutput()` or split synthesis into:
  - `synthesizeMissingArtifactDraft()`;
  - `recoverUnusableArtifactDraft()`.
- Ensure invalid optional fields do not trigger minimal replacement.
- Add tests for:
  - missing draft;
  - malformed root draft;
  - malformed optional nested field.

**Acceptance criteria**

- Missing draft synthesizes minimal.
- Root non-object draft synthesizes minimal if `improvedPrompt` exists.
- Malformed optional field preserves draft with field dropped.

---

## Step 11 — Remove or gate Codex assistant-text fallback

**Description**  
Make missing final tool call a real structured-output failure in the main path.

**Execution items**

- Edit `packages/prompt-workbench/model.ts`.
- Remove unconditional Codex text fallback from normal structured mode, or gate it behind explicit legacy/debug option.
- Add missing-tool test for Codex.

**Acceptance criteria**

- If Codex does not emit `prompt_workbench_output`, generation fails clearly.
- Main path does not fabricate structured output from plain assistant text.
- Legacy text-only fallback remains available only when structured output is disabled or tool setup fails by explicit policy.

---

## Step 12 — Align artifact-flow defensive behavior

**Description**  
Ensure downstream artifact extraction does not reintroduce strict rejection.

**Execution items**

- Read `packages/prompt-workbench/artifact-flow.ts`.
- Edit it to accept already-sanitized structured drafts.
- Keep defensive minimal synthesis for impossible/legacy structured outputs.
- Add artifact-flow test for sanitized draft.

**Acceptance criteria**

- Structured sanitized draft reaches normalization.
- Raw fallback remains blocked for normal generation.
- Existing artifact-flow tests pass.

---

## Step 13 — Preserve PAM strictness

**Description**  
Verify PAM behavior is unchanged.

**Execution items**

- Read `packages/pam/src/structuredOutput.ts`.
- Confirm it still validates against typed output schema.
- Do not import Prompt Workbench artifact sanitizer into PAM.
- Run PAM structured-output tests.

**Acceptance criteria**

- Invalid PAM typed output remains invalid.
- Assistant-text fallback remains schema-validated.
- Repair behavior unchanged.

---

## Step 14 — Add cross-package tests

**Description**  
Cover adapter, sanitizer, Workbench, and PAM boundaries.

**Execution items**

- Add shared adapter tests in `packages/shared/test/structured-output.test.ts`.
- Add shared artifact sanitizer tests in `packages/shared/test/prompt-artifacts.test.ts`.
- Add Prompt Workbench observed-payload tests in `packages/prompt-workbench/test/model-structured-output.test.ts`.
- Add generation policy tests in `packages/prompt-workbench/test/model-generation.test.ts`.
- Keep PAM tests unchanged except expected metadata if needed.

**Acceptance criteria**

- Tests prove the observed Codex payload preserves rich fields.
- Tests prove non-Codex fails in Workbench.
- Tests prove PAM remains strict.

---

## Step 15 — Update documentation

**Description**  
Document the new policy.

**Execution items**

- Edit `packages/prompt-workbench/README.md`.
- Edit `packages/prompt-workbench/docs/manual-validation.md`.
- Add comments/docs in shared structured-output adapter files.
- Optionally add a short design note under `docs/plans/`.

**Acceptance criteria**

- Docs state Codex-only initial support.
- Docs explain optional artifact sanitation.
- Docs distinguish Prompt Workbench from PAM.

---

## Step 16 — Run focused verification

**Description**  
Run package-level checks.

**Execution items**

- Run shared tests:
  - `cd packages/shared && bun test test/structured-output.test.ts test/prompt-artifacts.test.ts`
- Run Prompt Workbench tests:
  - `cd packages/prompt-workbench && bun test test/model-structured-output.test.ts test/model-generation.test.ts test/artifact-flow.test.ts`
- Run PAM structured-output tests:
  - `cd packages/pam && bun test test/structured-output.test.ts`
- Run available typechecks.

**Acceptance criteria**

- Focused tests pass.
- Any unrelated failures are documented with exact command/output.

---

## Step 17 — Manual validation

**Description**  
Verify behavior in an actual Pi session.

**Execution items**

- Enable `PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1`.
- Use `openai-codex-responses`.
- Run `/prompt:improve` on a prompt that causes rich artifact fields.
- Inspect debug log:
  - `payload_after`
  - `final_message`
  - `structured_extracted`
  - `structured_resolution`
- Confirm manifest metadata.

**Acceptance criteria**

- `payload_after.tool_choice` is forced.
- `final_message` contains `prompt_workbench_output`.
- Rich artifact fields are preserved.
- Malformed `contextUsageClaims` is dropped.
- User-facing UI is not noisy.

---

## Step 18 — Final cleanup review

**Description**  
Ensure architecture boundaries are clean.

**Execution items**

- Search for old direct Workbench forced-tool-choice helper usage.
- Search for Codex text fallback in normal structured path.
- Confirm shared adapters do not import Prompt Workbench or PAM.
- Confirm no `pi-ai` provider internals are imported.
- Review diagnostic wording.

**Acceptance criteria**

- Adapter architecture is isolated.
- Prompt Workbench is Codex-only initially.
- PAM remains schema-strict.
- No vendored provider logic exists.
