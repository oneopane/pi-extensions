import { resolveStructuredOutput, type StructuredOutputDiagnostic, type StructuredOutputResolveResult } from "@oneopane/shared/structured-output";
import type { Json, JsonSchema, StructuredOutputCapture, StructuredOutputConfig, StructuredOutputFailureKind, StructuredOutputResult } from "./types";
import { z } from "./sdk/schema";

export const PAM_FINAL_OUTPUT_TOOL = "pam_final_output";
export const STRUCTURED_OUTPUT_FAILURE_KINDS: StructuredOutputFailureKind[] = [
  "model_never_called_final_tool",
  "tool_payload_schema_invalid",
  "tool_payload_semantically_invalid",
  "tool_call_interrupted",
  "multiple_final_outputs",
  "text_after_final_output",
  "repair_attempt_failed",
  "timeout_before_final_output"
];

function issuesToStrings(issues: Array<{ path: string; message: string }>): string[] { return issues.map(issue => `${issue.path}: ${issue.message}`); }
function asJson(value: unknown): Json | undefined { return value as Json | undefined; }
function diagnosticsToStrings(diagnostics: StructuredOutputDiagnostic[]): string[] { return diagnostics.map(diagnostic => `${diagnostic.path ? `${diagnostic.path}: ` : ""}${diagnostic.message}`); }

export function validateStructuredOutputPayload(outputSchema: JsonSchema, payload: unknown): { ok: true; output: Json } | { ok: false; validationErrors: string[] } {
  const schema = z.jsonSchema(outputSchema);
  const result = schema.safeParse(payload);
  return result.success ? { ok: true, output: result.data as Json } : { ok: false, validationErrors: issuesToStrings((result as any).issues ?? []) };
}

export function normalizeStructuredOutputPayload(config: StructuredOutputConfig, payload: unknown): StructuredOutputResult {
  return finalizeStructuredOutput(config, { payloads: [payload] })!;
}

function pamFailureKind<T>(resolved: Extract<StructuredOutputResolveResult<T>, { ok: false }>, hadPayloads: boolean, hadRepairPayload: boolean): StructuredOutputFailureKind {
  switch (resolved.failureKind) {
    case "multiple_tool_calls": return "multiple_final_outputs";
    case "tool_payload_invalid": return hadRepairPayload ? "repair_attempt_failed" : "tool_payload_schema_invalid";
    case "assistant_text_json_invalid": return hadPayloads ? "tool_payload_schema_invalid" : "model_never_called_final_tool";
    case "missing_required_tool_call": return "model_never_called_final_tool";
    default: return "tool_payload_schema_invalid";
  }
}

export function finalizeStructuredOutput(config: StructuredOutputConfig | undefined, capture: StructuredOutputCapture | undefined): StructuredOutputResult | undefined {
  if (!config) return undefined;
  const maxRepairAttempts = config.maxRepairAttempts ?? 1;
  const repairAttempts = capture?.repairAttempts ?? 0;
  if (capture?.timedOut) return { status: "output_invalid", failureKind: "timeout_before_final_output", repairAttempts };
  const payloads = capture?.payloads ?? [];
  if (payloads.length > 1) return { status: "output_invalid", failureKind: "multiple_final_outputs", repairAttempts, rawFinalToolPayload: asJson(payloads[payloads.length - 1]) };
  if (capture?.textAfterFinalOutput && payloads.length) return { status: "output_invalid", failureKind: "text_after_final_output", repairAttempts, rawFinalToolPayload: asJson(payloads[0]) };

  const repairPayload = maxRepairAttempts > 0 ? capture?.repairPayload : undefined;
  const result = resolveStructuredOutput<Json>({
    toolName: PAM_FINAL_OUTPUT_TOOL,
    payloads,
    assistantText: capture?.assistantText,
    repairPayload,
    repairAttempts,
    allowAssistantTextFallback: payloads.length === 0,
    duplicateToolCallPolicy: "error",
    validate(value) {
      const validation = validateStructuredOutputPayload(config.outputSchema, value);
      if (validation.ok === true) return { ok: true, value: validation.output };
      return { ok: false, diagnostics: validation.validationErrors.map(message => ({ severity: "error", code: "schema-validation-error", message })) };
    },
  });

  if (result.ok) {
    const rawPayload = result.captureMethod === "assistant_text_json_fallback" || result.captureMethod === "repair_assistant_text_json_fallback" ? result.value : (payloads[0] ?? repairPayload);
    const captureMethod = result.captureMethod === "assistant_text_json_fallback"
      ? "assistant_text_fallback"
      : result.captureMethod === "provider_tool_call" || result.captureMethod === "provider_tool_call_synthesized"
        ? undefined
        : result.captureMethod;
    const warnings = result.captureMethod === "assistant_text_json_fallback"
      ? [`Model did not call ${PAM_FINAL_OUTPUT_TOOL}; accepted final assistant JSON after schema validation.`, ...result.warnings]
      : result.warnings.length ? result.warnings : undefined;
    return { status: "succeeded", output: result.value, repairAttempts: result.captureMethod.startsWith("repair_") ? Math.max(repairAttempts, 1) : repairAttempts, rawFinalToolPayload: asJson(rawPayload), ...(captureMethod ? { captureMethod } : {}), ...(warnings?.length ? { warnings } : {}) };
  }

  return {
    status: "output_invalid",
    failureKind: pamFailureKind(result as Extract<StructuredOutputResolveResult<Json>, { ok: false }>, payloads.length > 0, repairPayload !== undefined),
    repairAttempts: repairPayload !== undefined ? Math.max(repairAttempts, 1) : repairAttempts,
    ...(payloads[0] !== undefined ? { rawFinalToolPayload: asJson(payloads[0]) } : {}),
    ...(result.diagnostics.length ? { validationErrors: diagnosticsToStrings(result.diagnostics) } : {}),
  };
}

export function structuredOutputInstructions(): string {
  return `When finished, call ${PAM_FINAL_OUTPUT_TOOL} with your final structured result. Do not produce a final prose answer after calling ${PAM_FINAL_OUTPUT_TOOL}.`;
}
