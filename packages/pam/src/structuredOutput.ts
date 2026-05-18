import type { Json, JsonSchema, StructuredOutputCapture, StructuredOutputConfig, StructuredOutputFailureKind, StructuredOutputResult } from "./types";
import { normalizeSchema } from "./sdk/schema";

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

export function validateStructuredOutputPayload(outputSchema: JsonSchema, payload: unknown): { ok: true; output: Json } | { ok: false; validationErrors: string[] } {
  const schema = normalizeSchema<Json>(outputSchema);
  const result = schema.safeParse(payload);
  return result.ok ? { ok: true, output: result.value as Json } : { ok: false, validationErrors: issuesToStrings(result.issues) };
}

export function normalizeStructuredOutputPayload(config: StructuredOutputConfig, payload: unknown): StructuredOutputResult {
  return finalizeStructuredOutput(config, { payloads: [payload] })!;
}

export function finalizeStructuredOutput(config: StructuredOutputConfig | undefined, capture: StructuredOutputCapture | undefined): StructuredOutputResult | undefined {
  if (!config) return undefined;
  const maxRepairAttempts = config.maxRepairAttempts ?? 1;
  if (capture?.timedOut) return { status: "output_invalid", failureKind: "timeout_before_final_output", repairAttempts: 0 };
  const payloads = capture?.payloads ?? [];
  if (!payloads.length) return { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts: 0 };
  if (payloads.length > 1) return { status: "output_invalid", failureKind: "multiple_final_outputs", repairAttempts: 0, rawFinalToolPayload: asJson(payloads[payloads.length - 1]) };
  if (capture?.textAfterFinalOutput) return { status: "output_invalid", failureKind: "text_after_final_output", repairAttempts: 0, rawFinalToolPayload: asJson(payloads[0]) };
  const validation = validateStructuredOutputPayload(config.outputSchema, payloads[0]);
  if (validation.ok === true) return { status: "succeeded", output: validation.output, repairAttempts: 0, rawFinalToolPayload: asJson(payloads[0]) };
  const validationErrors = validation.validationErrors;
  const repairPayload = capture?.repairPayload;
  if (maxRepairAttempts > 0 && repairPayload !== undefined) {
    const repaired = validateStructuredOutputPayload(config.outputSchema, repairPayload);
    if (repaired.ok === true) return { status: "succeeded", output: repaired.output, repairAttempts: 1, rawFinalToolPayload: asJson(payloads[0]) };
    return { status: "output_invalid", failureKind: "repair_attempt_failed", repairAttempts: 1, rawFinalToolPayload: asJson(payloads[0]), validationErrors: repaired.validationErrors };
  }
  return { status: "output_invalid", failureKind: "tool_payload_schema_invalid", repairAttempts: 0, rawFinalToolPayload: asJson(payloads[0]), validationErrors };
}

export function structuredOutputInstructions(): string {
  return `When finished, call ${PAM_FINAL_OUTPUT_TOOL} with your final structured result. Do not produce a final prose answer after calling ${PAM_FINAL_OUTPUT_TOOL}.`;
}
