import type { z } from "zod";
import type { StructuredOutputDiagnostic, StructuredOutputValidator } from "./types";

function pathToString(path: PropertyKey[]): string {
  if (!path.length) return "$";
  return `$${path.map(part => typeof part === "number" ? `[${part}]` : `.${String(part)}`).join("")}`;
}

export function zodIssuesToDiagnostics(issues: Array<{ path: PropertyKey[]; message: string; code?: string }>): StructuredOutputDiagnostic[] {
  return issues.map(issue => ({
    severity: "error",
    code: issue.code ? `zod-${issue.code}` : "validation-error",
    message: issue.message,
    path: pathToString(issue.path),
  }));
}

export function validatorFromZod<T>(schema: z.ZodType<T>): StructuredOutputValidator<T> {
  return (value: unknown) => {
    const result = schema.safeParse(value);
    if (result.success) return { ok: true, value: result.data };
    return { ok: false, diagnostics: zodIssuesToDiagnostics(result.error.issues) };
  };
}
