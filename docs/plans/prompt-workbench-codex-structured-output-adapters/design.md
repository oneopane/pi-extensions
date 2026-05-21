# Prompt Workbench Structured Output Architecture Design

## 1. Status / decision summary

Prompt Workbench should move to a **Codex-first, adapter-capable structured-output architecture**.

Decisions:

- Use an adapter registry so provider support can expand later.
- Initially support **only** `openai-codex-responses` in Prompt Workbench.
- Keep using `pi-ai.stream()` as-is.
- Do not vendor or copy Pi / `pi-ai` provider implementations.
- For Codex, force the final output channel through `onPayload`:

```ts
payload.tool_choice = {
  type: "function",
  name: "prompt_workbench_output",
};
```

- The observed failure is **not** that Codex fails to call `prompt_workbench_output`.
- The real failure is local validation being too strict about malformed optional nested artifact fields, especially:

```ts
artifactDraft.contextUsageClaims: string[]
```

when local validation expects:

```ts
Array<{ sourceId: string; usedFor: string[]; note?: string }>
```

Prompt Workbench should preserve valid artifact fields and sanitize/drop malformed optional fields. PAM should remain strict.

---

## 2. Background

Prompt Workbench asks a model to transform rough prompt capture into:

- a user-facing improved prompt;
- a semantic `PromptArtifactDraft`;
- optional Workbench notes.

The output channel is a side-effect-free final tool call:

```ts
prompt_workbench_output
```

PAM has a related but stricter need: typed final agent outputs must validate against a declared output schema and be durable in runtime records.

---

## 3. Current behavior diagnosis

### Current relevant code

- Shared structured-output resolver:
  - `packages/shared/src/structured-output/*`
- Prompt artifact validation:
  - `packages/shared/src/prompt/artifacts.ts`
- Prompt Workbench model path:
  - `packages/prompt-workbench/model.ts`
  - `packages/prompt-workbench/artifact-flow.ts`
- PAM structured output:
  - `packages/pam/src/structuredOutput.ts`
  - `packages/pam/src/sdkDispatch.ts`

### Observed debug evidence

Debug logs show:

- `payload_after` contains the expected Codex forced tool choice:

```json
"tool_choice": { "type": "function", "name": "prompt_workbench_output" }
```

- `final_message` contains an actual provider tool call:

```json
{ "type": "toolCall", "name": "prompt_workbench_output" }
```

- Codex returns rich `artifactDraft` fields:
  - `objective`
  - `deliverable`
  - `acceptanceCriteria`
  - `verification`
  - `assumptions`
  - `ambiguities`
  - `openQuestions`
  - `finalPromptCandidate`

- But it also returns malformed optional context claims:

```json
"contextUsageClaims": [
  "Used raw capture as the sole source of task intent.",
  "No external context was used."
]
```

### Actual failure path

Current flow:

1. `runPromptGenerationStream()` gets final assistant message.
2. `extractPromptWorkbenchStructuredOutput()` calls shared `resolveStructuredOutput()`.
3. `validatePromptWorkbenchOutput()` calls `validatePromptArtifactDraft()`.
4. `validatePromptArtifactDraft()` marks malformed `contextUsageClaims` as errors.
5. Because any artifact validation error makes the whole draft invalid, Prompt Workbench calls `synthesizePromptWorkbenchOutput()`.
6. Synthesis creates a minimal artifact draft from `improvedPrompt`.
7. Rich valid artifact fields are discarded.

Current synthesized result resembles:

```ts
{
  schemaVersion: "prompt.artifactDraft.v1",
  improvedPrompt,
  finalPromptCandidate: improvedPrompt,
}
```

The bug is therefore **over-broad artifact draft rejection**, not Codex tool-call failure.

---

## 4. Why Codex-only first

Codex is the only provider we need to verify now because:

- The active model path is `openai-codex-responses`.
- `pi-ai` Codex Responses exposes `onPayload`, which is enough to force the final tool.
- Debug logs prove the payload hook works.
- Debug logs prove the final `toolCall` shape is extractable by current shared helpers.
- Supporting more providers now increases test surface and policy ambiguity without fixing the current issue.

Prompt Workbench should fail clearly for non-Codex structured mode:

```txt
Prompt Workbench structured output currently supports OpenAI Codex Responses only.
```

---

## 5. Why adapter architecture anyway

Even with Codex-only support, provider behavior differs across APIs:

- Some support named tool choice natively.
- Some support only “any required tool.”
- Some expose payload hooks but no typed option.
- Some require provider-specific schema conversion.
- Some are better treated as unsupported.

An adapter boundary prevents hard-coding these differences into Prompt Workbench model logic.

---

## 6. Pi / pi-ai packaging findings

Relevant `pi-ai` findings:

- `@earendil-works/pi-ai` exports:
  - provider modules;
  - `stream()` / `complete()` APIs;
  - provider option types;
  - `onPayload`;
  - JSON parse helpers.
- It does **not** expose a provider-independent structured-output capability resolver.
- `StreamOptions` includes `onPayload`, a stable enough public hook for Codex.
- `openai-codex-responses` currently builds Responses payloads with:
  - `tool_choice: "auto"`;
  - `tools = convertResponsesTools(context.tools, { strict: null })`;
  - `onPayload` after request body construction.
- `openai-responses` and `azure-openai-responses` support tools and `onPayload`, but their public option types do not expose typed named `toolChoice`.
- `openai-responses-shared.js` reveals the assistant `toolCall` extraction shape, but it is not a stable public architecture surface.
- `buildBaseOptions()` drops arbitrary provider-specific options except known fields like `onPayload`, so adapters should be used with `stream()`, not assumed safe through every simple-options path.
- We should encode only small adapter knowledge, not copy provider implementations.

---

## 7. Provider capability model

```ts
export type StructuredOutputAdapterStrategy =
  | "payload_hook_named_tool_choice"
  | "native_named_tool_choice"
  | "native_required_any_tool"
  | "text_json_fallback"
  | "unsupported";

export interface StructuredOutputAdapter {
  id: string;
  strategy: StructuredOutputAdapterStrategy;
  confidence: "verified" | "experimental" | "unsupported";

  matches(model: { api?: string; provider?: string; id?: string }): boolean;

  buildProviderOptions(input: {
    toolName: string;
  }): {
    providerOptions: Record<string, unknown>;
    diagnostics?: StructuredOutputDiagnostic[];
  };
}
```

Initial capability table:

| API | Initial PW support | Strategy | Confidence |
|---|---:|---|---|
| `openai-codex-responses` | yes | `payload_hook_named_tool_choice` | verified |
| `openai-completions` | no | future `native_named_tool_choice` | experimental |
| `anthropic-messages` | no | future `native_named_tool_choice` | experimental |
| `mistral-conversations` | no | future `native_named_tool_choice` | experimental |
| `bedrock-converse-stream` | no | future `native_named_tool_choice` | experimental |
| `google-generative-ai` | no | future `native_required_any_tool` | experimental |
| `google-vertex` | no | future `native_required_any_tool` | experimental |
| `openai-responses` | no | future payload hook possible | unsupported initially |
| `azure-openai-responses` | no | future payload hook possible | unsupported initially |

---

## 8. Architecture

Proposed shared structure:

```txt
packages/shared/src/structured-output/
  adapters/
    types.ts
    registry.ts
    codex-responses.ts
  index.ts
  resolve.ts
  assistant-message.ts
  validation.ts
  json-extraction.ts
```

Prompt Workbench owns policy:

```ts
const adapter = resolveStructuredOutputAdapter(model, {
  allowedAdapterIds: ["openai-codex-responses"],
});

if (!adapter.ok) {
  throw new Error(
    "Prompt Workbench structured output currently supports OpenAI Codex Responses only."
  );
}
```

Shared owns reusable mechanics:

- adapter selection;
- assistant tool-call extraction;
- resolver metadata;
- generic diagnostics.

Prompt artifact code owns semantic artifact sanitization.

---

## 9. Initial Codex adapter design

```ts
export const codexResponsesStructuredOutputAdapter: StructuredOutputAdapter = {
  id: "openai-codex-responses",
  strategy: "payload_hook_named_tool_choice",
  confidence: "verified",

  matches(model) {
    return model.api === "openai-codex-responses";
  },

  buildProviderOptions({ toolName }) {
    return {
      providerOptions: {
        onPayload(payload: unknown) {
          if (payload && typeof payload === "object") {
            (payload as { tool_choice?: unknown }).tool_choice = {
              type: "function",
              name: toolName,
            };
          }
          return payload;
        },
      },
    };
  },
};
```

Important details:

- The adapter does not build the tool schema.
- The adapter does not stream.
- The adapter does not parse provider internals.
- It only adds the minimal Codex Responses payload override.

---

## 10. Prompt Workbench flow

```txt
User runs /prompt:improve
  ↓
Prompt Workbench builds compiler prompt
  ↓
Adapter registry selects openai-codex-responses
  ↓
pi-ai.stream(model, context, providerOptions)
  ↓
Codex payload hook forces tool_choice
  ↓
Provider returns assistant content with toolCall
  ↓
Shared resolver extracts prompt_workbench_output
  ↓
Prompt Workbench validator:
    - validates top-level output
    - sanitizes artifactDraft optional fields
    - derives improvedPrompt if needed
    - synthesizes minimal draft only if draft is absent/unusable
  ↓
Artifact flow normalizes PromptArtifact
  ↓
Manifest records adapter/capture/sanitization metadata
```

Critical success requirements:

- actual `prompt_workbench_output` tool call exists;
- `improvedPrompt` is usable or derivable;
- artifact draft is preserved where valid.

---

## 11. PAM flow

PAM remains stricter:

```txt
Typed PAM agent invocation
  ↓
SDK registers pam_final_output custom tool
  ↓
Model calls final tool, or PAM attempts bounded repair/fallback
  ↓
PAM validates payload against declared output schema
  ↓
Only schema-valid output is durable
```

PAM should not adopt Prompt Workbench’s permissive artifact sanitation policy. PAM output is typed final execution data; malformed schema fields must remain invalid unless the declared schema permits them.

---

## 12. Validation and sanitization policy

### Prompt Workbench critical fields

Blocking:

- payload must be an object;
- actual `prompt_workbench_output` tool call must exist;
- `improvedPrompt` must exist or be derivable from:
  - `artifactDraft.finalPromptCandidate`;
  - `artifactDraft.improvedPrompt`;
- if artifact draft is wholly missing or unusable, minimal synthesis is allowed.

### Prompt Workbench non-critical fields

Best effort:

- `artifactDraft.contextUsageClaims`
- `acceptanceCriteria`
- `verification`
- `assumptions`
- `ambiguities`
- `openQuestions`
- `deliverable`
- `workbenchNotes`
- `changeSummary`
- other semantic draft fields

### Malformed optional fields

Policy:

- preserve valid siblings;
- drop malformed optional fields or malformed items;
- record diagnostics in debug/manifest;
- do not show scary user-facing warnings.

For observed Codex payload:

```ts
contextUsageClaims: string[]
```

Recommended behavior:

- drop `contextUsageClaims`;
- preserve:
  - `objective`;
  - `deliverable`;
  - `acceptanceCriteria`;
  - `verification`;
  - `assumptions`;
  - `ambiguities`;
  - `openQuestions`;
  - `finalPromptCandidate`.

### Minimal synthesis

Only when draft is absent or root-unusable:

```ts
{
  schemaVersion: "prompt.artifactDraft.v1",
  improvedPrompt,
  finalPromptCandidate: improvedPrompt,
}
```

---

## 13. Error / warning UX policy

User-visible errors:

- unsupported model/API;
- missing required final tool call;
- no usable improved prompt;
- artifact normalization cannot produce a usable prompt.

Not normally user-visible:

- dropped optional `contextUsageClaims`;
- malformed optional artifact item removed;
- trusted model-authored provenance fields ignored;
- internal duplicate-call compatibility warning, unless it affects output.

Suggested unsupported message:

```txt
Prompt Workbench structured output currently supports OpenAI Codex Responses only.
Current model API: <api>.
```

---

## 14. Debug / manifest metadata policy

Manifest should record:

```ts
outputChannel: {
  attempted: true,
  used: true,
  adapterId: "openai-codex-responses",
  adapterStrategy: "payload_hook_named_tool_choice",
  adapterConfidence: "verified",
  forcedToolChoiceMode: "named_tool",
  captureMethod: "provider_tool_call",
  toolCallsFound: 1,
  selectedToolCallIndex: 0,
  assistantTextFallbackAttempted: false,
  synthesized: false,
  sanitizedArtifactFields: ["$.artifactDraft.contextUsageClaims"],
}
```

Debug JSONL should keep opt-in detail:

- `adapter_selected`
- `payload_before`
- `payload_after`
- `final_message`
- `structured_extracted`
- `structured_resolution`

Diagnostics should distinguish:

- `artifact-field-dropped`
- `artifact-item-dropped`
- `artifact-draft-synthesized`
- `missing-structured-tool-call`
- `unsupported-structured-output-adapter`

---

## 15. Tests

Key tests to add or update:

- Codex adapter:
  - matches `openai-codex-responses`;
  - sets `payload.tool_choice`;
  - leaves non-object payload safe;
  - returns verified metadata.
- Prompt Workbench:
  - observed Codex payload with `contextUsageClaims: string[]` succeeds;
  - valid artifact fields are preserved;
  - malformed `contextUsageClaims` is dropped;
  - no `artifact-draft-synthesized` when draft is otherwise valid;
  - missing artifact draft synthesizes minimal draft;
  - missing tool call fails;
  - non-Codex API fails with Codex-only message.
- Manifest:
  - adapter id/strategy recorded;
  - sanitized fields recorded;
  - assistant-text fallback not attempted.
- PAM:
  - existing strict schema validation tests continue passing;
  - invalid schema payload remains invalid;
  - assistant JSON fallback remains schema-validated.

---

## 16. Documentation updates

Update:

- `packages/prompt-workbench/README.md`
  - Codex-only structured output support.
  - Adapter-capable design.
  - Optional artifact field sanitation.
- `packages/prompt-workbench/docs/manual-validation.md`
  - Codex forced tool-choice check.
  - malformed optional artifact field check.
  - unsupported provider check.
- Shared structured-output module docs/comments
  - adapter registry role;
  - fallback text is not tool execution.
- PAM docs only if needed
  - clarify PAM remains schema-strict.

---

## 17. Risks / tradeoffs

- Codex payload hook relies on provider-specific Responses payload shape.
- `onPayload` is public, but the exact payload schema is provider-specific.
- Codex-only support narrows model compatibility short term.
- Sanitizing optional fields can hide model quality issues unless diagnostics are preserved.
- Dropping malformed `contextUsageClaims` loses some provenance claims, but preserves the artifact.
- Future adapters may require provider-specific semantics that cannot be inferred from `api` alone.
- Avoiding `pi-ai` internals is safer but means duplicating small capability facts in our registry.

---

## 18. Open questions

1. Should `contextUsageClaims: string[]` ever be normalized instead of dropped?
   - Recommendation: drop initially because `sourceId` cannot be safely inferred.
2. Should shared artifact validation change globally or expose a new permissive sanitizer?
   - Recommendation: add explicit sanitizer mode/API so stricter callers are not surprised.
3. Should future non-Codex adapters live in shared immediately as `experimental`?
   - Recommendation: registry type supports them, but Prompt Workbench allowlist should include only Codex now.

---

