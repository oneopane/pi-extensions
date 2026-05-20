## Step-by-step implementation plan

### Step 1 — Inventory current structured-output paths

**Description**  
Map all existing Prompt Workbench and PAM structured-output logic before moving anything.

**Execution items**
- Read `packages/prompt-workbench/model.ts`.
- Read `packages/prompt-workbench/artifact-flow.ts`.
- Read `packages/pam/src/structuredOutput.ts`.
- Read `packages/pam/src/sdkDispatch.ts`.
- Read `packages/pam/src/core/types/runtime.ts`.
- Read relevant tests:
  - `packages/prompt-workbench/test/model-structured-output.test.ts`
  - `packages/prompt-workbench/test/artifact-flow.test.ts`
  - `packages/pam/test/structured-output.test.ts`

**Acceptance criteria**
- Clear list of local logic to replace:
  - Prompt Workbench tool-choice helpers.
  - Prompt Workbench structured tool payload extraction.
  - Prompt Workbench missing `artifactDraft` failure path.
  - PAM assistant-text JSON extraction.
- No code changes yet.

---

### Step 2 — Create shared structured-output module skeleton

**Description**  
Add a new shared package export with empty/small foundational types.

**Execution items**
- Create directory: `packages/shared/src/structured-output/`.
- Add `types.ts`.
- Add `index.ts`.
- Update `packages/shared/package.json` exports with:
  - `"./structured-output": "./src/structured-output/index.ts"`
- Export initial types:
  - `StructuredOutputDiagnostic`
  - `StructuredOutputCaptureMethod`
  - `StructuredOutputMetadata`
  - `StructuredOutputResolveResult`
  - `StructuredOutputValidator`

**Acceptance criteria**
- `bun run typecheck:shared` passes.
- New module can be imported from `@oneopane/shared/structured-output`.

---

### Step 3 — Add shared tool-choice helper

**Description**  
Move provider-specific forced tool-choice decision logic into shared.

**Execution items**
- Create `packages/shared/src/structured-output/tool-choice.ts`.
- Implement `getForcedToolChoiceForPiModel(model, toolName)`.
- Support:
  - `openai-completions`
  - `anthropic-messages`
  - `bedrock-converse-stream`
  - `mistral-conversations`
  - `google-generative-ai`
  - `google-vertex`
  - explicit unsupported for `openai-responses` / `azure-openai-responses`
  - default unsupported.
- Export from `index.ts`.
- Add tests in `packages/shared/test/structured-output.test.ts`.

**Acceptance criteria**
- Tests verify provider options for supported APIs.
- Tests verify unsupported response APIs return `supported: false`.
- `bun run typecheck:shared` and shared structured-output tests pass.

---

### Step 4 — Add shared assistant-message extraction

**Description**  
Centralize extraction of actual provider-level tool calls and assistant text.

**Execution items**
- Create `packages/shared/src/structured-output/assistant-message.ts`.
- Implement:
  - `extractNamedToolPayloads(assistantMessage, toolName)`
  - `extractAssistantText(assistantMessage)`
- Support Pi/`pi-ai` assistant shape:
  - `content: [{ type: "toolCall", name, arguments }]`
  - `content: [{ type: "text", text }]`
- Export from `index.ts`.
- Add tests for:
  - no content;
  - one matching tool;
  - multiple matching tools;
  - non-matching tools ignored;
  - text concatenation.

**Acceptance criteria**
- Shared tests pass.
- Function does not parse text as tool calls.

---

### Step 5 — Add shared JSON candidate extraction

**Description**  
Move reusable assistant-text JSON extraction into shared.

**Execution items**
- Create `packages/shared/src/structured-output/json-extraction.ts`.
- Implement `extractJsonCandidatesFromText(text, options?)`.
- Support:
  - raw JSON object/array;
  - fenced JSON;
  - balanced embedded object/array;
  - optional tool-call envelope unwrapping in resolver later.
- Use `parseJsonWithRepair()` from public `@earendil-works/pi-ai` if acceptable.
- If avoiding direct dependency, implement parser injection; default to `JSON.parse`.
- Export from `index.ts`.
- Add tests for:
  - raw JSON;
  - fenced JSON;
  - prose + embedded JSON;
  - malformed non-JSON;
  - multiple candidates.

**Acceptance criteria**
- Candidate extraction returns parsed values where possible.
- Does not throw on malformed text.
- Shared tests pass.

---

### Step 6 — Add shared validation adapters

**Description**  
Provide generic validation wrapper and optional Zod adapter.

**Execution items**
- Create `packages/shared/src/structured-output/validation.ts`.
- Implement:
  - `validatorFromZod(schema)`
  - helper to convert Zod issues into `StructuredOutputDiagnostic`.
- Export from `index.ts`.
- Add tests with a small Zod schema.

**Acceptance criteria**
- Valid object returns `{ ok: true, value }`.
- Invalid object returns pathful diagnostics.
- Shared tests pass.

---

### Step 7 — Implement shared resolver

**Description**  
Add the main shared function that resolves final structured output from payloads, assistant messages, assistant text, and optional repair data.

**Execution items**
- Create `packages/shared/src/structured-output/resolve.ts`.
- Implement `resolveStructuredOutput<T>(options)`.
- Resolution order:
  1. explicit `payloads`;
  2. actual tool calls from `assistantMessage`;
  3. validate selected payload;
  4. try caller `synthesize` if payload incomplete/invalid;
  5. assistant-text JSON fallback if enabled;
  6. repair payload/text if provided.
- Support duplicate policies:
  - `"error"`
  - `"first"`
  - `"last"`
- Support tool-call-envelope text:
  - `{ name: toolName, arguments: {...} }`
- Return metadata and diagnostics.
- Export from `index.ts`.
- Add tests for:
  - valid payload;
  - missing payload + fallback disabled;
  - assistant-text JSON fallback;
  - duplicate tool calls;
  - repair payload success;
  - synthesize success.

**Acceptance criteria**
- Resolver tests pass.
- No PAM or Prompt Workbench imports in shared structured-output.
- `bun run typecheck:shared` passes.

---

### Step 8 — Integrate shared tool-choice into Prompt Workbench

**Description**  
Replace Prompt Workbench’s local provider tool-choice helpers with shared helper.

**Execution items**
- Modify `packages/prompt-workbench/model.ts`.
- Import `getForcedToolChoiceForPiModel`.
- Remove local:
  - `forcedToolChoiceForModel()`
  - `providerToolChoiceMode()`
- Use shared `providerOptions` in `pi-ai.stream()` options.
- Store shared `mode` in manifest input.
- Update tests if expected mode strings change.

**Acceptance criteria**
- No local duplicated tool-choice switch remains in Prompt Workbench.
- `bun run typecheck:prompt-workbench` passes.
- Existing Prompt Workbench model tests pass.

---

### Step 9 — Integrate shared resolver into Prompt Workbench structured extraction

**Description**  
Use shared actual-tool-call extraction and validation in `model.ts`.

**Execution items**
- Modify `packages/prompt-workbench/model.ts`.
- Add Prompt Workbench top-level output validator:
  - `improvedPrompt: string`
  - optional `artifactDraft`
  - optional notes fields.
- Use existing `validatePromptArtifactDraft()` for artifact draft.
- Call `resolveStructuredOutput<StructuredImproveOutput>()` with:
  - `assistantMessage: finalMsg`
  - `toolName: prompt_workbench_output`
  - `validate`
  - `duplicateToolCallPolicy: "last"`
  - `allowAssistantTextFallback: false`
  - `forcedToolChoice`
- Convert shared diagnostics into `ImproveOutputDiagnostic`.

**Acceptance criteria**
- Existing structured-output tests pass.
- Duplicate tool-call behavior remains “use last with warning”.
- Missing tool call still fails in strict mode.

---

### Step 10 — Add Prompt Workbench synthesis for missing artifactDraft

**Description**  
Fix issue #1: structured `improvedPrompt` without `artifactDraft` should produce a minimal draft.

**Execution items**
- In `packages/prompt-workbench/model.ts` or new helper file, add `synthesizePromptWorkbenchOutput()`.
- If payload has valid `improvedPrompt` but no `artifactDraft`, return:
  - same output;
  - `artifactDraft: { schemaVersion, improvedPrompt, finalPromptCandidate }`
  - warning diagnostic.
- Pass `synthesize` into `resolveStructuredOutput`.
- Add test in `packages/prompt-workbench/test/model-structured-output.test.ts`.
- Add integration test in `packages/prompt-workbench/test/artifact-flow.test.ts` or generation test.

**Acceptance criteria**
- Tool call containing only `{ improvedPrompt: "..." }` succeeds.
- Result includes synthesized `artifactDraft`.
- Diagnostics include `artifact-draft-synthesized`.
- Normal artifact flow creates a `PromptArtifact`.

---

### Step 11 — Simplify Prompt Workbench artifact extraction fallback

**Description**  
Make `artifact-flow.ts` assume structured output already contains synthesized artifact draft when applicable.

**Execution items**
- Modify `packages/prompt-workbench/artifact-flow.ts`.
- Keep XML/text fallback logic.
- Remove redundant structured artifact validation where now performed by shared resolver, or keep as defensive validation but avoid duplicate/conflicting diagnostics.
- Ensure structured `improvedPrompt` fallback no longer reaches raw fallback.
- Update tests.

**Acceptance criteria**
- `extractPromptArtifactDraft({ structuredOutput: { improvedPrompt } })` returns synthesized draft or model layer guarantees this cannot happen.
- Raw fallback remains blocked.
- Artifact-flow tests pass.

---

### Step 12 — Add strict model support policy for Prompt Workbench

**Description**  
Optionally enforce the supported model subset for normal structured-output generation.

**Execution items**
- Add option/config constant in `packages/prompt-workbench/model.ts`:
  - e.g. `REQUIRE_FORCED_TOOL_CHOICE = true` or policy object.
- If `getForcedToolChoiceForPiModel(...).supported === false`, fail early with a clear error.
- Include current `model.api` in error.
- Add test for unsupported API.
- Confirm supported OpenAI completions path passes.

**Acceptance criteria**
- Unsupported APIs fail before model call in strict mode.
- Error explains model/API requirement.
- Supported APIs proceed.

---

### Step 13 — Update Prompt Workbench manifest metadata

**Description**  
Record shared capture metadata in generation manifests.

**Execution items**
- Modify `packages/prompt-workbench/types.ts`.
- Extend `WorkbenchGenerationManifest` with:
  - `captureMethod`
  - `forcedToolChoiceMode`
  - `assistantTextFallbackAttempted`
  - `synthesized`
  - `structuredOutputWarnings`
- Modify `packages/prompt-workbench/manifest.ts`.
- Modify `packages/prompt-workbench/model.ts` to pass resolver metadata.
- Update tests that assert manifest shape.

**Acceptance criteria**
- Manifest records whether artifact draft was synthesized.
- Manifest records forced tool-choice mode.
- Manifest records no assistant text fallback in strict path.
- Typechecks pass.

---

### Step 14 — Refactor PAM to use shared JSON extraction/resolver

**Description**  
Replace local assistant-text fallback parsing in PAM with shared resolver.

**Execution items**
- Modify `packages/pam/src/structuredOutput.ts`.
- Import `resolveStructuredOutput`.
- Keep `validateStructuredOutputPayload()` as PAM schema validator.
- Replace local:
  - `balancedJsonCandidate()`
  - `parseAssistantJson()`
- Map shared result to existing `StructuredOutputResult`.
- Preserve existing PAM failure kinds.
- Preserve existing warning text where practical.

**Acceptance criteria**
- `assistant_text_fallback` behavior remains.
- Existing PAM structured-output tests pass.
- Removed local JSON parser functions from PAM.

---

### Step 15 — Preserve PAM repair behavior with shared resolver

**Description**  
Ensure PAM repair payload/text is passed through shared resolver without moving repair orchestration into shared.

**Execution items**
- Check `packages/pam/src/sdkDispatch.ts` still records:
  - `assistantText`
  - `repairAttempts`
  - `repairPayload`
- Modify `finalizeStructuredOutput()` to pass:
  - original payloads;
  - assistant text;
  - repair payload;
  - repair attempts;
  - fallback enabled.
- Add/adjust tests:
  - repair tool payload succeeds;
  - assistant JSON fallback succeeds;
  - invalid fallback still fails.

**Acceptance criteria**
- Existing repair tests pass unchanged or with only expected metadata updates.
- Missing final tool with valid assistant JSON succeeds.
- Missing final tool with invalid text fails.

---

### Step 16 — Update PAM structured-output types only if needed

**Description**  
Align PAM runtime types with shared metadata while preserving public compatibility.

**Execution items**
- Review `packages/pam/src/core/types/runtime.ts`.
- If needed, add:
  - `captureMethod?: "assistant_text_fallback" | "provider_tool_call" | ...`
  - `warnings?: string[]`
- Avoid breaking existing consumers.
- Update any projections/renderers only if type errors occur.

**Acceptance criteria**
- PAM typecheck passes.
- Existing serialized runtime records remain compatible.
- UI/renderers do not break.

---

### Step 17 — Delete or mark legacy duplicated code

**Description**  
Remove duplicated legacy implementation now covered by shared.

**Execution items**
- Delete Prompt Workbench local tool-choice helpers.
- Delete PAM local assistant JSON parser helpers.
- Search:
  - `balancedJsonCandidate`
  - `parseAssistantJson`
  - `forcedToolChoiceForModel`
  - `providerToolChoiceMode`
- Ensure no unused imports remain.
- If any legacy XML fallback remains in Prompt Workbench, keep it intentionally and comment as text-provider compatibility.

**Acceptance criteria**
- Search confirms deleted duplicated functions are gone.
- No dead code or unused imports.
- Typechecks pass.

---

### Step 18 — Add cross-package regression tests

**Description**  
Add tests specifically proving the shared module fixes both integrations.

**Execution items**
- Shared tests:
  - tool choice;
  - tool extraction;
  - JSON fallback;
  - resolver synthesis.
- Prompt Workbench tests:
  - OpenAI tool choice mode;
  - structured output without artifactDraft succeeds;
  - unsupported model strict failure.
- PAM tests:
  - assistant JSON fallback still succeeds;
  - repair still succeeds;
  - invalid fallback still fails.

**Acceptance criteria**
- All new tests pass.
- No test depends on live model calls.

---

### Step 19 — Update docs/comments

**Description**  
Document the new strict/fallback policy.

**Execution items**
- Update `packages/prompt-workbench/README.md`.
- Update `packages/prompt-workbench/docs/manual-validation.md`.
- Add short documentation comment in shared `structured-output/index.ts`.
- Update PAM docs if there is a structured-output section.
- Mention:
  - provider tool calls are primary;
  - assistant text fallback is non-executing;
  - Prompt Workbench synthesizes minimal artifact draft from `improvedPrompt`;
  - unsupported APIs may be rejected by Prompt Workbench strict mode.

**Acceptance criteria**
- Docs describe behavior accurately.
- Manual validation includes a structured-output failure/fallback check.

---

### Step 20 — Run focused validation

**Description**  
Run package-specific checks after integration.

**Execution items**
- Run:
  - `bun run typecheck:shared`
  - `bun run typecheck:test:shared`
  - `cd packages/shared && bun test test/structured-output.test.ts`
  - `bun run typecheck:prompt-workbench`
  - `bun run test:prompt-workbench`
  - `bun run typecheck:pam`
  - `cd packages/pam && bun test test/structured-output.test.ts`
- If possible, run broader tests:
  - `bun run test:shared`
  - relevant PAM test subset.

**Acceptance criteria**
- Focused checks pass.
- Any unrelated failures are documented with exact error and reason.

---

### Step 21 — Manual validation plan

**Description**  
Verify behavior manually with fake or controlled model outputs.

**Execution items**
- Prompt Workbench:
  - simulate actual `prompt_workbench_output` with full artifact draft;
  - simulate actual `prompt_workbench_output` with only `improvedPrompt`;
  - simulate unsupported model API.
- PAM:
  - simulate `pam_final_output` call;
  - simulate missing tool but valid assistant JSON;
  - simulate missing tool and invalid text.

**Acceptance criteria**
- Prompt Workbench no longer fails on missing optional artifact draft.
- PAM fallback behavior remains unchanged from user perspective.
- Metadata clearly identifies synthesis/fallback.

---

### Step 22 — Final cleanup and review

**Description**  
Do final consistency pass.

**Execution items**
- Search for duplicate structured-output utilities.
- Search for stale references in comments/tests.
- Confirm shared module has no PAM or Prompt Workbench imports.
- Confirm Prompt Workbench does not invoke PAM.
- Confirm fallback-parsed text is never executed as a tool.
- Review diagnostics wording.

**Acceptance criteria**
- Shared module is dependency-clean.
- Legacy duplicated parsing/tool-choice code removed.
- Final behavior matches design.
- Ready to commit.
