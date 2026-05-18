export type PromptRenderDiagnosticSeverity = "info" | "warning" | "error";

export type PromptRenderDiagnosticCode =
  | "unknown-ref"
  | "cycle-detected"
  | "invalid-primitive-params"
  | "budget-exceeded"
  | "artifact-unavailable"
  | "content-truncated"
  | "disabled-primitive"
  | "unsupported-fragment"
  | string;

export interface PromptRenderDiagnostic {
  severity: PromptRenderDiagnosticSeverity;
  code: PromptRenderDiagnosticCode;
  message: string;
  path?: string;
  refId?: string;
}

export function promptDiagnostic(
  severity: PromptRenderDiagnosticSeverity,
  code: PromptRenderDiagnosticCode,
  message: string,
  details: Pick<PromptRenderDiagnostic, "path" | "refId"> = {},
): PromptRenderDiagnostic {
  return { severity, code, message, ...details };
}
