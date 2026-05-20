# Shared structured-output support design

Add a new shared module:

```txt
packages/shared/src/structured-output/
  index.ts
  types.ts
  tool-choice.ts
  assistant-message.ts
  json-extraction.ts
  validation.ts
  resolve.ts
```

Export it from `packages/shared/package.json`:

```json
{
  "exports": {
    "./structured-output": "./src/structured-output/index.ts"
  }
}
```

## Design goals

This shared module should handle **final structured output capture**, not general tool execution.

It should support:

1. Real provider-level tool calls.
2. Provider-specific forced tool choice where available.
3. Optional assistant-text JSON fallback.
4. Zod-based or caller-provided validation.
5. Explicit metadata explaining how output was captured.
6. Extension-specific normalization/synthesis.

It should **not** execute fallback-parsed text as a tool.

---

# Core concepts

## Capture methods

```ts
export type StructuredOutputCaptureMethod =
  | "provider_tool_call"
  | "provider_tool_call_synthesized"
  | "assistant_text_json_fallback"
  | "repair_provider_tool_call"
  | "repair_assistant_text_json_fallback";
```

Meaning:

- `provider_tool_call`: model actually emitted the required tool/output-channel call.
- `provider_tool_call_synthesized`: model emitted a tool call, but caller synthesized missing optional fields from valid required fields.
- `assistant_text_json_fallback`: no tool call; assistant text contained schema-valid JSON.
- `repair_*`: same, but from a bounded repair turn.

## Diagnostics

```ts
export interface StructuredOutputDiagnostic {
  severity: "info" | "warning" | "error" | "blocking";
  code: string;
  message: string;
  path?: string;
}
```

## Resolved result

```ts
export type StructuredOutputResolveResult<T> =
  | {
      ok: true;
      value: T;
      captureMethod: StructuredOutputCaptureMethod;
      diagnostics: StructuredOutputDiagnostic[];
      warnings: string[];
      metadata: StructuredOutputMetadata;
    }
  | {
      ok: false;
      failureKind:
        | "unsupported_model"
        | "missing_required_tool_call"
        | "multiple_tool_calls"
        | "tool_payload_invalid"
        | "assistant_text_json_invalid"
        | "no_valid_structured_output";
      diagnostics: StructuredOutputDiagnostic[];
      metadata: StructuredOutputMetadata;
    };
```

## Metadata

```ts
export interface StructuredOutputMetadata {
  toolName: string;
  toolCallsFound: number;
  selectedToolCallIndex?: number;
  forcedToolChoiceAttempted: boolean;
  forcedToolChoiceMode?:
    | "named_tool"
    | "required_any"
    | "any_tool"
    | "auto"
    | "unsupported";
  assistantTextFallbackAttempted: boolean;
  assistantTextFallbackUsed: boolean;
  repairAttempts: number;
  synthesized: boolean;
  fallbackReason?: string;
}
```

This is what I meant by “fallback metadata”: provenance that says **how** we got the structured output.

---

# Tool-choice support

## API

```ts
export interface ForcedToolChoiceResult {
  supported: boolean;
  mode:
    | "named_tool"
    | "required_any"
    | "any_tool"
    | "auto"
    | "unsupported";
  providerOptions?: Record<string, unknown>;
  reason?: string;
}

export function getForcedToolChoiceForPiModel(
  model: {
    api?: string;
    provider?: string;
    id?: string;
  },
  toolName: string,
): ForcedToolChoiceResult;
```

## Behavior

For known APIs:

```ts
openai-completions:
  {
    supported: true,
    mode: "named_tool",
    providerOptions: {
      toolChoice: {
        type: "function",
        function: { name: toolName }
      }
    }
  }

anthropic-messages:
  {
    supported: true,
    mode: "named_tool",
    providerOptions: {
      toolChoice: { type: "tool", name: toolName }
    }
  }

bedrock-converse-stream:
  {
    supported: true,
    mode: "named_tool",
    providerOptions: {
      toolChoice: { type: "tool", name: toolName }
    }
  }

mistral-conversations:
  {
    supported: true,
    mode: "named_tool",
    providerOptions: {
      toolChoice: {
        type: "function",
        function: { name: toolName }
      }
    }
  }

google-generative-ai / google-vertex:
  {
    supported: true,
    mode: "any_tool",
    providerOptions: {
      toolChoice: "any"
    }
  }

openai-responses / azure-openai-responses:
  {
    supported: false,
    mode: "unsupported",
    reason: "Installed pi-ai type surface does not expose provider-specific toolChoice for responses APIs."
  }
```

Prompt Workbench can choose to reject unsupported APIs.

PAM can choose to allow fallback because it may be running through agent-session paths where provider options are less direct.

---

# Assistant message extraction

## API

```ts
export interface AssistantToolCallLike {
  type: "toolCall";
  id?: string;
  name: string;
  arguments: unknown;
}

export function extractNamedToolPayloads(
  assistantMessage: unknown,
  toolName: string,
): AssistantToolCallLike[];

export function extractAssistantText(
  assistantMessage: unknown,
): string;
```

This just extracts actual Pi/`pi-ai` assistant content blocks. It does not parse text into fake tool calls.

---

# JSON text extraction

## API

```ts
export interface JsonCandidate {
  source:
    | "raw_json"
    | "fenced_json"
    | "balanced_json"
    | "tool_call_envelope";
  text: string;
  parsed?: unknown;
  diagnostics: StructuredOutputDiagnostic[];
}

export function extractJsonCandidatesFromText(text: string): JsonCandidate[];
```

Supported forms:

```json
{ "summary": "done" }
```

````md
```json
{ "summary": "done" }
```
````

```txt
Here is the result:

{
  "summary": "done"
}
```

Optional tool-call-shaped fallback:

```json
{
  "name": "pam_final_output",
  "arguments": {
    "summary": "done"
  }
}
```

For parsing, we can use public `@earendil-works/pi-ai` helpers if we add the dependency:

```ts
import { parseJsonWithRepair } from "@earendil-works/pi-ai";
```

If we want to avoid that dependency in shared, make parser injection possible:

```ts
parseJson?: (text: string) => unknown;
```

My preference: add `@earendil-works/pi-ai` as a direct shared dependency if package policy allows it.

---

# Validation

## Generic validator interface

```ts
export type StructuredOutputValidator<T> = (
  value: unknown,
) =>
  | {
      ok: true;
      value: T;
      diagnostics?: StructuredOutputDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: StructuredOutputDiagnostic[];
    };
```

## Zod adapter

```ts
import type { z } from "zod";

export function validatorFromZod<T>(
  schema: z.ZodType<T>,
): StructuredOutputValidator<T>;
```

This answers the Zod question: yes, shared should support Zod directly.

But it should also allow custom validators because Prompt Workbench has semantic validation/stripping behavior, and PAM currently has JSON-schema-shaped typed outputs.

---

# Main resolver

## API

```ts
export interface ResolveStructuredOutputOptions<T> {
  toolName: string;
  assistantMessage?: unknown;
  assistantText?: string;
  payloads?: unknown[];

  validate: StructuredOutputValidator<T>;

  allowAssistantTextFallback?: boolean;
  allowToolCallEnvelopeInText?: boolean;

  duplicateToolCallPolicy?: "error" | "first" | "last";

  synthesize?: (input: {
    payload: unknown;
    diagnostics: StructuredOutputDiagnostic[];
  }) =>
    | {
        ok: true;
        value: T;
        diagnostics?: StructuredOutputDiagnostic[];
        warning?: string;
      }
    | {
        ok: false;
      };

  repairAttempts?: number;
  repairPayload?: unknown;
  repairAssistantText?: string;

  forcedToolChoice?: ForcedToolChoiceResult;
}

export function resolveStructuredOutput<T>(
  options: ResolveStructuredOutputOptions<T>,
): StructuredOutputResolveResult<T>;
```

## Resolution order

1. Use explicitly supplied `payloads`, if provided.
2. Else extract actual provider tool calls from `assistantMessage`.
3. Validate selected tool payload.
4. If validation fails, optionally try caller-provided `synthesize`.
5. If no valid tool payload and assistant fallback is allowed:
   - extract JSON candidates from assistant text;
   - unwrap `{ name, arguments }` envelopes if configured;
   - validate candidates.
6. If repair data exists, repeat with repair payload/text.
7. Return success/failure with metadata.

---

# Prompt Workbench usage

## Current bug

Prompt Workbench schema says:

```ts
{
  improvedPrompt: string;
  artifactDraft?: PromptArtifactDraft;
}
```

But generation currently fails if `artifactDraft` is absent.

The new behavior should be:

- if `prompt_workbench_output` tool call exists;
- and `improvedPrompt` is valid;
- but `artifactDraft` is missing;
- synthesize a minimal artifact draft.

## Prompt Workbench validator

```ts
const PromptWorkbenchOutputSchema = z.object({
  improvedPrompt: z.string().min(1),
  artifactDraft: z.unknown().optional(),
  workbenchNotes: z.string().optional(),
  assumptions: z.string().optional(),
  questions: z.string().optional(),
  changeLog: z.string().optional(),
});

type PromptWorkbenchOutput = z.infer<typeof PromptWorkbenchOutputSchema>;
```

Then wrap artifact validation:

```ts
function validatePromptWorkbenchOutput(value: unknown) {
  const top = PromptWorkbenchOutputSchema.safeParse(value);
  if (!top.success) {
    return zodFailureToStructuredDiagnostics(top);
  }

  const output = top.data;

  if (output.artifactDraft !== undefined) {
    const draft = validatePromptArtifactDraft(output.artifactDraft);
    if (!draft.ok || !draft.sanitizedDraft) {
      return {
        ok: false,
        diagnostics: draft.diagnostics,
      };
    }

    return {
      ok: true,
      value: {
        ...output,
        artifactDraft: draft.sanitizedDraft,
      },
      diagnostics: draft.diagnostics,
    };
  }

  return {
    ok: true,
    value: output,
    diagnostics: [],
  };
}
```

## Prompt Workbench synthesis

```ts
function synthesizePromptWorkbenchArtifactDraft({ payload }) {
  const parsed = PromptWorkbenchOutputSchema.safeParse(payload);
  if (!parsed.success) return { ok: false };

  if (parsed.data.artifactDraft) return { ok: false };

  const improvedPrompt = parsed.data.improvedPrompt.trim();
  if (!improvedPrompt) return { ok: false };

  return {
    ok: true,
    value: {
      ...parsed.data,
      artifactDraft: {
        schemaVersion: "prompt.artifactDraft.v1",
        improvedPrompt,
        finalPromptCandidate: improvedPrompt,
      },
    },
    warning:
      "Structured output omitted artifactDraft; synthesized minimal artifact draft from improvedPrompt.",
    diagnostics: [
      {
        severity: "warning",
        code: "artifact-draft-synthesized",
        message:
          "Structured output omitted artifactDraft; synthesized minimal artifact draft from improvedPrompt.",
        path: "$.artifactDraft",
      },
    ],
  };
}
```

## Prompt Workbench model call

Replace local tool-choice logic in `packages/prompt-workbench/model.ts` with shared:

```ts
const toolChoice = getForcedToolChoiceForPiModel(
  ctx.model,
  PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
);

if (!toolChoice.supported && strictStructuredOutputModelsOnly) {
  throw new Error(
    `Prompt Workbench structured output requires a model/API with forced tool choice. Current API: ${ctx.model.api}`,
  );
}

const s = stream(
  model,
  {
    systemPrompt,
    messages,
    tools: [PROMPT_WORKBENCH_OUTPUT_TOOL],
  },
  {
    apiKey,
    headers,
    signal,
    reasoningEffort,
    ...toolChoice.providerOptions,
  },
);
```

## Prompt Workbench final extraction

```ts
const resolved = resolveStructuredOutput<StructuredImproveOutput>({
  toolName: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
  assistantMessage: finalMsg,
  validate: validatePromptWorkbenchOutput,
  synthesize: synthesizePromptWorkbenchArtifactDraft,
  allowAssistantTextFallback: false, // default strict path
  duplicateToolCallPolicy: "last",
  forcedToolChoice: toolChoice,
});

if (!resolved.ok) {
  throw new Error(formatStructuredOutputFailure(resolved));
}

const structuredOutput = resolved.value;
```

For legacy/debug mode:

```ts
allowAssistantTextFallback: true
```

But for the main Prompt Workbench path, I’d keep text fallback behind explicit compatibility mode.

## Prompt Workbench manifest changes

Record:

```ts
manifest.outputChannel = {
  attempted: true,
  used: resolved.captureMethod.includes("tool_call"),
  outputChannelUsed: resolved.captureMethod,
  providerToolChoiceMode: resolved.metadata.forcedToolChoiceMode,
};

manifest.structuredOutputDiagnostics = resolved.diagnostics;
manifest.structuredOutputWarnings = resolved.warnings;
manifest.artifactDraftSource =
  resolved.metadata.synthesized
    ? "synthesized_from_improvedPrompt"
    : "model_artifactDraft";
```

---

# PAM usage

PAM has two concerns:

1. Capture actual `pam_final_output` calls.
2. If missing, accept schema-valid assistant JSON fallback.

PAM’s repair follow-up remains PAM-owned.

## Replace local JSON extraction

Remove from `packages/pam/src/structuredOutput.ts`:

```ts
balancedJsonCandidate()
parseAssistantJson()
```

Use shared:

```ts
import {
  resolveStructuredOutput,
  extractJsonCandidatesFromText,
  type StructuredOutputValidator,
} from "@oneopane/shared/structured-output";
```

## PAM validator

PAM can keep its current JSON schema validator:

```ts
const validatePamOutput: StructuredOutputValidator<Json> = (value) => {
  const result = validateStructuredOutputPayload(config.outputSchema, value);
  if (result.ok) {
    return { ok: true, value: result.output };
  }

  return {
    ok: false,
    diagnostics: result.validationErrors.map(message => ({
      severity: "error",
      code: "schema-validation-error",
      message,
    })),
  };
};
```

Later, if PAM wants direct Zod:

```ts
const validatePamOutput = validatorFromZod(z.jsonSchema(config.outputSchema));
```

But we don’t have to force that migration immediately.

## PAM finalization

Current logic:

```ts
if (!payloads.length) {
  const assistantPayload = parseAssistantJson(capture?.assistantText);
  ...
}
```

New logic:

```ts
const resolved = resolveStructuredOutput<Json>({
  toolName: PAM_FINAL_OUTPUT_TOOL,
  payloads: capture?.payloads,
  assistantText: capture?.assistantText,
  validate: validatePamOutput,
  allowAssistantTextFallback: true,
  allowToolCallEnvelopeInText: true,
  repairAttempts: capture?.repairAttempts ?? 0,
  repairPayload: capture?.repairPayload,
  duplicateToolCallPolicy: "error",
});

if (resolved.ok) {
  return {
    status: "succeeded",
    output: resolved.value,
    repairAttempts,
    rawFinalToolPayload: asJson(...),
    captureMethod:
      resolved.captureMethod === "assistant_text_json_fallback"
        ? "assistant_text_fallback"
        : undefined,
    warnings: resolved.warnings,
  };
}
```

PAM keeps its existing failure kinds, mapping shared failure to PAM-specific names:

```ts
missing_required_tool_call -> model_never_called_final_tool
tool_payload_invalid -> tool_payload_schema_invalid
no_valid_structured_output -> model_never_called_final_tool
```

## PAM repair

Repair orchestration remains in `sdkDispatch.ts`.

Flow:

1. First agent response.
2. If no `pam_final_output`, send one repair follow-up.
3. Capture repair payload/text.
4. Pass both original and repair capture into shared resolver.

Shared should not know how to send repair turns.

---

# Policy differences between Prompt Workbench and PAM

## Prompt Workbench policy

Strict by default:

```ts
{
  requireSupportedForcedToolChoiceModel: true,
  allowAssistantTextFallback: false,
  allowSynthesisFromImprovedPrompt: true,
  maxRepairAttempts: 0 initially,
}
```

Why:

- direct `pi-ai.stream()` path can pass provider-specific tool choice;
- output is a local output channel;
- missing `artifactDraft` can be fixed deterministically;
- assistant text fallback is legacy/debug, not primary.

## PAM policy

More tolerant:

```ts
{
  requireSupportedForcedToolChoiceModel: false,
  allowAssistantTextFallback: true,
  allowToolCallEnvelopeInText: true,
  maxRepairAttempts: 1,
}
```

Why:

- PAM runs through SDK/agent-session paths;
- provider-specific forced tool choice may not be available there;
- typed agents may produce useful JSON text;
- fallback is safe because it validates against typed output schema and does not execute anything.

---

# What this replaces

## In Prompt Workbench

Replace:

- local `forcedToolChoiceForModel()`
- local `providerToolChoiceMode()`
- parts of `extractPromptWorkbenchStructuredOutput()`
- issue #1 behavior in `extractPromptArtifactDraft()`

Keep:

- artifact normalization;
- `validatePromptArtifactDraft()`;
- manifest creation;
- compliance checks.

## In PAM

Replace:

- local assistant JSON extraction/parsing;
- ad hoc assistant text fallback logic.

Keep:

- `pam_final_output` tool definition;
- SDK repair follow-up;
- PAM-specific failure kinds;
- typed output schema validation;
- durable invocation metadata.

---

# Final shape

The shared module becomes a small structured-output capture toolkit:

```txt
provider forced tool choice
+ provider tool-call payload extraction
+ assistant text JSON extraction
+ Zod/custom validation adapter
+ capture metadata/warnings
```

Prompt Workbench uses it as a **strict output-channel resolver**.

PAM uses it as a **typed final-output fallback resolver**.

Neither system treats assistant text as executable tools. The fallback remains explicitly “validated final output text,” with warnings and provenance.
