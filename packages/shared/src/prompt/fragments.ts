import type { PromptArtifactIncludeMode, PromptArtifactRef } from "./artifacts";
import type { PromptCondition } from "./conditions";
import { validatePromptCondition } from "./conditions";

export type PromptMaterialFragment =
  | PromptTextFragment
  | PromptRefFragment
  | PromptSectionFragment
  | PromptComposeFragment
  | PromptJoinFragment
  | PromptFirstAvailableFragment
  | PromptDedupeFragment
  | PromptTruncateFragment
  | PromptArtifactFragment
  | PromptConditionalFragment;

/** Compatibility alias for callers that import from the shared prompt package explicitly. */
export type PromptFragment = PromptMaterialFragment;

export interface PromptTextFragment {
  kind: "text";
  text: string;
}

export interface PromptRefFragment {
  kind: "ref";
  id: string;
  optional?: boolean;
}

export interface PromptSectionFragment {
  kind: "section";
  title: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  fragments: PromptMaterialFragment[];
}

export interface PromptComposeFragment {
  kind: "compose";
  fragments: PromptMaterialFragment[];
  separator?: string;
}

export interface PromptJoinFragment {
  kind: "join";
  fragments: PromptMaterialFragment[];
  separator: string;
}

export interface PromptFirstAvailableFragment {
  kind: "firstAvailable";
  fragments: PromptMaterialFragment[];
}

export interface PromptDedupeFragment {
  kind: "dedupe";
  fragments: PromptMaterialFragment[];
}

export interface PromptTruncateFragment {
  kind: "truncate";
  maxBytes: number;
  marker?: string;
  fragment: PromptMaterialFragment;
}

export interface PromptArtifactFragment {
  kind: "artifact";
  ref: PromptArtifactRef;
  include?: PromptArtifactIncludeMode;
  maxBytes?: number;
}

export interface PromptConditionalFragment {
  kind: "when";
  condition: PromptCondition;
  fragment: PromptMaterialFragment;
}

export type PromptFragmentValidationCode =
  | "invalid-fragment"
  | "unsupported-fragment"
  | "invalid-condition"
  | string;

export interface PromptFragmentValidationIssue {
  severity: "error";
  code: PromptFragmentValidationCode;
  message: string;
  path: string;
}

export interface PromptFragmentValidationResult {
  ok: boolean;
  issues: PromptFragmentValidationIssue[];
}

export function validatePromptFragment(value: unknown, path = "$root"): PromptFragmentValidationResult {
  const issues: PromptFragmentValidationIssue[] = [];
  validateFragmentShape(value, path, issues, new WeakSet<object>());
  return { ok: issues.length === 0, issues };
}

function validateFragmentShape(value: unknown, path: string, issues: PromptFragmentValidationIssue[], seen: WeakSet<object>): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    issues.push(fragmentIssue("invalid-fragment", "Prompt fragment must be an object", path));
    return;
  }
  const objectValue = value as Record<string, unknown>;
  if (seen.has(objectValue)) {
    issues.push(fragmentIssue("invalid-fragment", "Prompt fragment contains a cycle", path));
    return;
  }
  seen.add(objectValue);
  try {
    if (typeof objectValue.kind !== "string") {
      issues.push(fragmentIssue("invalid-fragment", "Prompt fragment kind must be a string", `${path}.kind`));
      return;
    }

    switch (objectValue.kind) {
      case "text": {
        requireString(objectValue.text, `${path}.text`, "Text fragment text must be a string", issues);
        return;
      }
      case "ref": {
        requireNonEmptyString(objectValue.id, `${path}.id`, "Ref fragment id must be a non-empty string", issues);
        if (objectValue.optional !== undefined && typeof objectValue.optional !== "boolean") {
          issues.push(fragmentIssue("invalid-fragment", "Ref fragment optional must be a boolean", `${path}.optional`));
        }
        return;
      }
      case "section": {
        requireNonEmptyString(objectValue.title, `${path}.title`, "Section fragment title must be a non-empty string", issues);
        if (objectValue.level !== undefined && !isHeadingLevel(objectValue.level)) {
          issues.push(fragmentIssue("invalid-fragment", "Section fragment level must be an integer from 1 to 6", `${path}.level`));
        }
        validateFragmentArray(objectValue.fragments, `${path}.fragments`, issues, seen);
        return;
      }
      case "compose": {
        if (objectValue.separator !== undefined && typeof objectValue.separator !== "string") {
          issues.push(fragmentIssue("invalid-fragment", "Compose fragment separator must be a string", `${path}.separator`));
        }
        validateFragmentArray(objectValue.fragments, `${path}.fragments`, issues, seen);
        return;
      }
      case "join": {
        requireString(objectValue.separator, `${path}.separator`, "Join fragment separator must be a string", issues);
        validateFragmentArray(objectValue.fragments, `${path}.fragments`, issues, seen);
        return;
      }
      case "firstAvailable":
      case "dedupe": {
        validateFragmentArray(objectValue.fragments, `${path}.fragments`, issues, seen);
        return;
      }
      case "truncate": {
        requireNonNegativeFiniteNumber(objectValue.maxBytes, `${path}.maxBytes`, "Truncate fragment maxBytes must be a non-negative finite number", issues);
        if (objectValue.marker !== undefined && typeof objectValue.marker !== "string") {
          issues.push(fragmentIssue("invalid-fragment", "Truncate fragment marker must be a string", `${path}.marker`));
        }
        validateFragmentShape(objectValue.fragment, `${path}.fragment`, issues, seen);
        return;
      }
      case "artifact": {
        validateArtifactRef(objectValue.ref, `${path}.ref`, issues);
        if (objectValue.include !== undefined && objectValue.include !== "metadata" && objectValue.include !== "content") {
          issues.push(fragmentIssue("invalid-fragment", "Artifact fragment include must be 'metadata' or 'content'", `${path}.include`));
        }
        if (objectValue.maxBytes !== undefined) {
          requireNonNegativeFiniteNumber(objectValue.maxBytes, `${path}.maxBytes`, "Artifact fragment maxBytes must be a non-negative finite number", issues);
        }
        return;
      }
      case "when": {
        for (const conditionIssue of validatePromptCondition(objectValue.condition, `${path}.condition`).issues) {
          issues.push({ severity: "error", code: "invalid-condition", message: conditionIssue.message, path: conditionIssue.path });
        }
        validateFragmentShape(objectValue.fragment, `${path}.fragment`, issues, seen);
        return;
      }
      default:
        issues.push(fragmentIssue("unsupported-fragment", `Unsupported prompt fragment kind '${objectValue.kind}'`, `${path}.kind`));
    }
  } finally {
    seen.delete(objectValue);
  }
}

function validateFragmentArray(value: unknown, path: string, issues: PromptFragmentValidationIssue[], seen: WeakSet<object>): void {
  if (!Array.isArray(value)) {
    issues.push(fragmentIssue("invalid-fragment", "Prompt fragment fragments must be an array", path));
    return;
  }
  for (const [index, child] of value.entries()) validateFragmentShape(child, `${path}[${index}]`, issues, seen);
}

function validateArtifactRef(value: unknown, path: string, issues: PromptFragmentValidationIssue[]): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    issues.push(fragmentIssue("invalid-fragment", "Artifact fragment ref must be an object", path));
    return;
  }
  const ref = value as Record<string, unknown>;
  if (ref.type !== "inline" && ref.type !== "file" && ref.type !== "session" && ref.type !== "artifact" && ref.type !== "context") {
    issues.push(fragmentIssue("invalid-fragment", "Artifact ref type must be inline, file, session, artifact, or context", `${path}.type`));
  }
  if (ref.id !== undefined && typeof ref.id !== "string") issues.push(fragmentIssue("invalid-fragment", "Artifact ref id must be a string", `${path}.id`));
  if (ref.path !== undefined && typeof ref.path !== "string") issues.push(fragmentIssue("invalid-fragment", "Artifact ref path must be a string", `${path}.path`));
  if (ref.uri !== undefined && typeof ref.uri !== "string") issues.push(fragmentIssue("invalid-fragment", "Artifact ref uri must be a string", `${path}.uri`));
  if (ref.content !== undefined && typeof ref.content !== "string") issues.push(fragmentIssue("invalid-fragment", "Artifact ref content must be a string", `${path}.content`));
  if (ref.maxBytes !== undefined) requireNonNegativeFiniteNumber(ref.maxBytes, `${path}.maxBytes`, "Artifact ref maxBytes must be a non-negative finite number", issues);
}

function requireString(value: unknown, path: string, message: string, issues: PromptFragmentValidationIssue[]): boolean {
  if (typeof value === "string") return true;
  issues.push(fragmentIssue("invalid-fragment", message, path));
  return false;
}

function requireNonEmptyString(value: unknown, path: string, message: string, issues: PromptFragmentValidationIssue[]): boolean {
  if (typeof value === "string" && value.trim()) return true;
  issues.push(fragmentIssue("invalid-fragment", message, path));
  return false;
}

function requireNonNegativeFiniteNumber(value: unknown, path: string, message: string, issues: PromptFragmentValidationIssue[]): boolean {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return true;
  issues.push(fragmentIssue("invalid-fragment", message, path));
  return false;
}

function isHeadingLevel(value: unknown): value is 1 | 2 | 3 | 4 | 5 | 6 {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6;
}

function fragmentIssue(code: PromptFragmentValidationCode, message: string, path: string): PromptFragmentValidationIssue {
  return { severity: "error", code, message, path };
}
