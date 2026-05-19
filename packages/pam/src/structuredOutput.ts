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
function balancedJsonCandidate(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence?.[1]) return fence[1].trim();
  const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter(index => index >= 0).sort((a, b) => a - b);
  for (const start of starts) {
    const open = trimmed[start];
    const close = open === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaping = false;
    for (let i = start; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (escaping) { escaping = false; continue; }
      if (ch === "\\") { if (inString) escaping = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === open) depth += 1;
      else if (ch === close) {
        depth -= 1;
        if (depth === 0) return trimmed.slice(start, i + 1);
      }
    }
  }
  return trimmed;
}
function parseAssistantJson(text: string | undefined): unknown | undefined {
  if (!text?.trim()) return undefined;
  const candidates = [text.trim(), balancedJsonCandidate(text)].filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index);
  for (const candidate of candidates) {
    try { return JSON.parse(candidate); } catch {}
  }
  return undefined;
}

export function validateStructuredOutputPayload(outputSchema: JsonSchema, payload: unknown): { ok: true; output: Json } | { ok: false; validationErrors: string[] } {
  const schema = z.jsonSchema(outputSchema);
  const result = schema.safeParse(payload);
  return result.success ? { ok: true, output: result.data as Json } : { ok: false, validationErrors: issuesToStrings((result as any).issues ?? []) };
}

export function normalizeStructuredOutputPayload(config: StructuredOutputConfig, payload: unknown): StructuredOutputResult {
  return finalizeStructuredOutput(config, { payloads: [payload] })!;
}

export function finalizeStructuredOutput(config: StructuredOutputConfig | undefined, capture: StructuredOutputCapture | undefined): StructuredOutputResult | undefined {
  if (!config) return undefined;
  const maxRepairAttempts = config.maxRepairAttempts ?? 1;
  const repairAttempts = capture?.repairAttempts ?? 0;
  if (capture?.timedOut) return { status: "output_invalid", failureKind: "timeout_before_final_output", repairAttempts };
  const payloads = capture?.payloads ?? [];
  if (!payloads.length) {
    const assistantPayload = parseAssistantJson(capture?.assistantText);
    if (assistantPayload !== undefined) {
      const fallback = validateStructuredOutputPayload(config.outputSchema, assistantPayload);
      if (fallback.ok === true) return { status: "succeeded", output: fallback.output, repairAttempts, rawFinalToolPayload: asJson(assistantPayload), captureMethod: "assistant_text_fallback", warnings: [`Model did not call ${PAM_FINAL_OUTPUT_TOOL}; accepted final assistant JSON after schema validation.`] };
    }
    return { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts };
  }
  if (payloads.length > 1) return { status: "output_invalid", failureKind: "multiple_final_outputs", repairAttempts, rawFinalToolPayload: asJson(payloads[payloads.length - 1]) };
  if (capture?.textAfterFinalOutput) return { status: "output_invalid", failureKind: "text_after_final_output", repairAttempts, rawFinalToolPayload: asJson(payloads[0]) };
  const validation = validateStructuredOutputPayload(config.outputSchema, payloads[0]);
  if (validation.ok === true) return { status: "succeeded", output: validation.output, repairAttempts, rawFinalToolPayload: asJson(payloads[0]) };
  const validationErrors = validation.validationErrors;
  const repairPayload = capture?.repairPayload;
  if (maxRepairAttempts > 0 && repairPayload !== undefined) {
    const repaired = validateStructuredOutputPayload(config.outputSchema, repairPayload);
    if (repaired.ok === true) return { status: "succeeded", output: repaired.output, repairAttempts: 1, rawFinalToolPayload: asJson(payloads[0]) };
    return { status: "output_invalid", failureKind: "repair_attempt_failed", repairAttempts: 1, rawFinalToolPayload: asJson(payloads[0]), validationErrors: repaired.validationErrors };
  }
  return { status: "output_invalid", failureKind: "tool_payload_schema_invalid", repairAttempts, rawFinalToolPayload: asJson(payloads[0]), validationErrors };
}

export function structuredOutputInstructions(): string {
  return `When finished, call ${PAM_FINAL_OUTPUT_TOOL} with your final structured result. Do not produce a final prose answer after calling ${PAM_FINAL_OUTPUT_TOOL}.`;
}
