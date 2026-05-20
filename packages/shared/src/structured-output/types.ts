export type StructuredOutputDiagnosticSeverity = "info" | "warning" | "error" | "blocking";

export interface StructuredOutputDiagnostic {
  severity: StructuredOutputDiagnosticSeverity;
  code: string;
  message: string;
  path?: string;
}

export type StructuredOutputCaptureMethod =
  | "provider_tool_call"
  | "provider_tool_call_synthesized"
  | "assistant_text_json_fallback"
  | "repair_provider_tool_call"
  | "repair_assistant_text_json_fallback";

export interface StructuredOutputMetadata {
  toolName: string;
  toolCallsFound: number;
  selectedToolCallIndex?: number;
  forcedToolChoiceAttempted: boolean;
  forcedToolChoiceMode?: "named_tool" | "required_any" | "any_tool" | "auto" | "unsupported";
  assistantTextFallbackAttempted: boolean;
  assistantTextFallbackUsed: boolean;
  repairAttempts: number;
  synthesized: boolean;
  fallbackReason?: string;
}

export type StructuredOutputFailureKind =
  | "unsupported_model"
  | "missing_required_tool_call"
  | "multiple_tool_calls"
  | "tool_payload_invalid"
  | "assistant_text_json_invalid"
  | "no_valid_structured_output";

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
      failureKind: StructuredOutputFailureKind;
      diagnostics: StructuredOutputDiagnostic[];
      metadata: StructuredOutputMetadata;
    };

export type StructuredOutputValidationResult<T> =
  | { ok: true; value: T; diagnostics?: StructuredOutputDiagnostic[] }
  | { ok: false; diagnostics: StructuredOutputDiagnostic[] };

export type StructuredOutputValidator<T> = (value: unknown) => StructuredOutputValidationResult<T>;

export interface ForcedToolChoiceResult {
  supported: boolean;
  providerOptions: Record<string, unknown>;
  mode: StructuredOutputMetadata["forcedToolChoiceMode"];
  reason?: string;
}
