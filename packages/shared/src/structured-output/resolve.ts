import { extractAssistantText, extractNamedToolPayloads } from "./assistant-message";
import { extractJsonCandidatesFromText } from "./json-extraction";
import type { ForcedToolChoiceResult, StructuredOutputDiagnostic, StructuredOutputMetadata, StructuredOutputResolveResult, StructuredOutputValidationResult, StructuredOutputValidator } from "./types";

export interface ResolveStructuredOutputOptions<T> {
  toolName: string;
  payloads?: unknown[];
  assistantMessage?: unknown;
  assistantText?: string;
  repairPayload?: unknown;
  repairAssistantText?: string;
  repairAttempts?: number;
  validate: StructuredOutputValidator<T>;
  synthesize?: (value: unknown, diagnostics: StructuredOutputDiagnostic[]) => StructuredOutputValidationResult<T> | undefined;
  duplicateToolCallPolicy?: "error" | "first" | "last";
  allowAssistantTextFallback?: boolean;
  forcedToolChoice?: Pick<ForcedToolChoiceResult, "supported" | "mode" | "reason">;
}

function baseMetadata<T>(options: ResolveStructuredOutputOptions<T>, toolCallsFound: number): StructuredOutputMetadata {
  return {
    toolName: options.toolName,
    toolCallsFound,
    forcedToolChoiceAttempted: Boolean(options.forcedToolChoice),
    forcedToolChoiceMode: options.forcedToolChoice?.mode,
    assistantTextFallbackAttempted: false,
    assistantTextFallbackUsed: false,
    repairAttempts: options.repairAttempts ?? 0,
    synthesized: false,
  };
}

function diagnosticsToWarnings(diagnostics: StructuredOutputDiagnostic[]): string[] {
  return diagnostics.filter(diagnostic => diagnostic.severity === "warning" || diagnostic.severity === "info").map(diagnostic => diagnostic.message);
}

function tryValidateOrSynthesize<T>(value: unknown, options: ResolveStructuredOutputOptions<T>, diagnostics: StructuredOutputDiagnostic[], metadata: StructuredOutputMetadata): { ok: true; value: T; synthesized: boolean; diagnostics: StructuredOutputDiagnostic[] } | { ok: false; diagnostics: StructuredOutputDiagnostic[] } {
  const validation = options.validate(value);
  if (validation.ok) return { ok: true, value: validation.value, synthesized: false, diagnostics: [...diagnostics, ...(validation.diagnostics ?? [])] };
  const validationDiagnostics = [...diagnostics, ...validation.diagnostics];
  const synthesized = options.synthesize?.(value, validationDiagnostics);
  if (synthesized?.ok) {
    metadata.synthesized = true;
    return { ok: true, value: synthesized.value, synthesized: true, diagnostics: [...validationDiagnostics, ...(synthesized.diagnostics ?? [])] };
  }
  if (synthesized && !synthesized.ok) return { ok: false, diagnostics: [...validationDiagnostics, ...synthesized.diagnostics] };
  return { ok: false, diagnostics: validationDiagnostics };
}

function unwrapToolEnvelope(value: unknown, toolName: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  return record.name === toolName && "arguments" in record ? record.arguments : value;
}

function payloadsFromOptions<T>(options: ResolveStructuredOutputOptions<T>): Array<{ value: unknown; index: number; repair: boolean }> {
  if (options.payloads?.length) return options.payloads.map((value, index) => ({ value, index, repair: false }));
  const toolPayloads = extractNamedToolPayloads(options.assistantMessage, options.toolName);
  return toolPayloads.map((payload, index) => ({ value: payload.arguments, index, repair: false }));
}

export function resolveStructuredOutput<T>(options: ResolveStructuredOutputOptions<T>): StructuredOutputResolveResult<T> {
  const diagnostics: StructuredOutputDiagnostic[] = [];
  const payloads = payloadsFromOptions(options);
  if (options.repairPayload !== undefined) payloads.push({ value: options.repairPayload, index: payloads.length, repair: true });
  const metadata = baseMetadata(options, payloads.filter(payload => !payload.repair).length);

  if (options.forcedToolChoice && options.forcedToolChoice.supported === false) {
    diagnostics.push({ severity: "error", code: "unsupported-model", message: options.forcedToolChoice.reason ?? "Model does not support forced structured-output tool choice" });
    return { ok: false, failureKind: "unsupported_model", diagnostics, metadata };
  }

  if (payloads.length > 0) {
    const nonRepairCount = payloads.filter(payload => !payload.repair).length;
    const duplicatePolicy = options.duplicateToolCallPolicy ?? "error";
    if (nonRepairCount > 1 && duplicatePolicy === "error") {
      diagnostics.push({ severity: "error", code: "multiple-tool-calls", message: `Assistant called ${options.toolName} ${nonRepairCount} times` });
      return { ok: false, failureKind: "multiple_tool_calls", diagnostics, metadata };
    }
    if (nonRepairCount > 1) diagnostics.push({ severity: "warning", code: "duplicate-tool-call", message: `Assistant called ${options.toolName} ${nonRepairCount} times; using the ${duplicatePolicy} call` });
    const candidates = payloads.filter(payload => payload.repair || !payload.repair);
    const selected = candidates.find(payload => payload.repair) ?? (duplicatePolicy === "first" ? candidates[0] : candidates[candidates.length - 1]);
    if (selected) {
      metadata.selectedToolCallIndex = selected.index;
      const resolved = tryValidateOrSynthesize(selected.value, options, diagnostics, metadata);
      if (resolved.ok) {
        return {
          ok: true,
          value: resolved.value,
          captureMethod: selected.repair ? "repair_provider_tool_call" : resolved.synthesized ? "provider_tool_call_synthesized" : "provider_tool_call",
          diagnostics: resolved.diagnostics,
          warnings: diagnosticsToWarnings(resolved.diagnostics),
          metadata,
        };
      }
      if (!options.allowAssistantTextFallback) return { ok: false, failureKind: "tool_payload_invalid", diagnostics: resolved.diagnostics, metadata };
      diagnostics.push({ severity: "warning", code: "tool-payload-invalid-trying-text-fallback", message: `Structured tool payload was invalid; trying assistant-text JSON fallback` });
    }
  }

  if (options.allowAssistantTextFallback) {
    metadata.assistantTextFallbackAttempted = true;
    const textInputs = [
      { text: options.assistantText ?? extractAssistantText(options.assistantMessage), repair: false },
      { text: options.repairAssistantText, repair: true },
    ].filter((item): item is { text: string; repair: boolean } => Boolean(item.text?.trim()));
    for (const item of textInputs) {
      const candidates = extractJsonCandidatesFromText(item.text);
      for (const candidate of candidates) {
        if (!candidate.ok) continue;
        const resolved = tryValidateOrSynthesize(unwrapToolEnvelope(candidate.value, options.toolName), options, diagnostics, metadata);
        if (resolved.ok) {
          metadata.assistantTextFallbackUsed = true;
          metadata.fallbackReason = payloads.length ? "tool_payload_invalid" : "missing_required_tool_call";
          return { ok: true, value: resolved.value, captureMethod: item.repair ? "repair_assistant_text_json_fallback" : "assistant_text_json_fallback", diagnostics: resolved.diagnostics, warnings: diagnosticsToWarnings(resolved.diagnostics), metadata };
        }
      }
    }
    diagnostics.push({ severity: "error", code: "assistant-text-json-invalid", message: "Assistant text did not contain schema-valid JSON structured output" });
    return { ok: false, failureKind: payloads.length ? "assistant_text_json_invalid" : "missing_required_tool_call", diagnostics, metadata };
  }

  diagnostics.push({ severity: "error", code: "missing-required-tool-call", message: `Assistant did not call ${options.toolName}` });
  return { ok: false, failureKind: "missing_required_tool_call", diagnostics, metadata };
}
