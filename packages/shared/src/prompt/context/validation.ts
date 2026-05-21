import type { PromptContextSourceInput } from "./types";

export interface PromptContextValidationIssue {
  severity: "error" | "warning";
  code: "invalid-context-source" | "unsupported-context-source" | string;
  message: string;
  path: string;
}

export interface PromptContextValidationResult {
  ok: boolean;
  issues: PromptContextValidationIssue[];
  sanitizedSources?: PromptContextSourceInput[];
}

export function validatePromptContextSources(value: unknown, path = "$.sources"): PromptContextValidationResult {
  const issues: PromptContextValidationIssue[] = [];
  if (!Array.isArray(value)) return { ok: false, issues: [issue("invalid-context-source", "sources must be an array", path)] };
  value.forEach((source, index) => validateSource(source, `${path}[${index}]`, issues));
  return { ok: !issues.some(item => item.severity === "error"), issues };
}

export function sanitizePromptContextSources(value: unknown, path = "$.sources"): PromptContextValidationResult {
  const issues: PromptContextValidationIssue[] = [];
  if (!Array.isArray(value)) return { ok: false, issues: [issue("invalid-context-source", "sources must be an array", path)] };
  const sanitizedSources: PromptContextSourceInput[] = [];
  value.forEach((source, index) => {
    const sourcePath = `${path}[${index}]`;
    if (!isRecord(source) || typeof source.kind !== "string") {
      issues.push(issue("invalid-context-source", "source must be an object with a kind string", sourcePath, "warning"));
      return;
    }
    if (source.kind === "file-slice" && typeof source.path === "string" && Array.isArray(source.ranges)) sanitizedSources.push(source as unknown as PromptContextSourceInput);
    else if ((source.kind === "inline-text" || source.kind === "session-snippet") && typeof source.text === "string") sanitizedSources.push(source as unknown as PromptContextSourceInput);
    else if (source.kind === "artifact-ref" && isRecord(source.artifact) && typeof source.artifact.type === "string") sanitizedSources.push(source as unknown as PromptContextSourceInput);
    else issues.push(issue("invalid-context-source", `Dropped malformed ${source.kind} source`, sourcePath, "warning"));
  });
  return { ok: true, issues, sanitizedSources };
}

function validateSource(source: unknown, path: string, issues: PromptContextValidationIssue[]): void {
  if (!isRecord(source)) {
    issues.push(issue("invalid-context-source", "source must be an object", path));
    return;
  }
  if (typeof source.kind !== "string") {
    issues.push(issue("invalid-context-source", "source.kind must be a string", `${path}.kind`));
    return;
  }
  if (source.id !== undefined && typeof source.id !== "string") issues.push(issue("invalid-context-source", "source.id must be a string", `${path}.id`));
  if (source.priority !== undefined && typeof source.priority !== "number") issues.push(issue("invalid-context-source", "source.priority must be a number", `${path}.priority`));
  if (source.maxBytes !== undefined && (typeof source.maxBytes !== "number" || !Number.isFinite(source.maxBytes) || source.maxBytes < 0)) issues.push(issue("invalid-context-source", "source.maxBytes must be a non-negative finite number", `${path}.maxBytes`));
  switch (source.kind) {
    case "file-slice":
      if (typeof source.path !== "string" || !source.path) issues.push(issue("invalid-context-source", "file-slice.path must be a non-empty string", `${path}.path`));
      if (!Array.isArray(source.ranges) || source.ranges.length === 0) issues.push(issue("invalid-context-source", "file-slice.ranges must be a non-empty array", `${path}.ranges`));
      break;
    case "inline-text":
    case "session-snippet":
      if (typeof source.text !== "string") issues.push(issue("invalid-context-source", `${source.kind}.text must be a string`, `${path}.text`));
      break;
    case "artifact-ref":
      if (!isRecord(source.artifact) || typeof source.artifact.type !== "string") issues.push(issue("invalid-context-source", "artifact-ref.artifact must be an artifact ref", `${path}.artifact`));
      break;
    default:
      issues.push(issue("unsupported-context-source", `Unsupported context source kind '${source.kind}'`, `${path}.kind`));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function issue(code: PromptContextValidationIssue["code"], message: string, path: string, severity: PromptContextValidationIssue["severity"] = "error"): PromptContextValidationIssue {
  return { severity, code, message, path };
}
