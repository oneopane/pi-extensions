import type { Json } from "./types";
import { isJsonValue } from "./types";

export type PromptCondition =
  | { op: "optionTruthy"; key: string }
  | { op: "optionEquals"; key: string; value: Json }
  | { op: "variableTruthy"; key: string }
  | { op: "variableEquals"; key: string; value: Json }
  | { op: "not"; condition: PromptCondition }
  | { op: "all"; conditions: PromptCondition[] }
  | { op: "any"; conditions: PromptCondition[] };

export interface PromptConditionContext {
  options?: Record<string, Json>;
  variables?: Record<string, Json>;
}

export interface PromptConditionValidationIssue {
  severity: "error";
  code: "invalid-condition" | string;
  message: string;
  path: string;
}

export interface PromptConditionValidationResult {
  ok: boolean;
  issues: PromptConditionValidationIssue[];
}

function jsonEquals(left: Json | undefined, right: Json): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function evaluatePromptCondition(condition: PromptCondition, context: PromptConditionContext): boolean {
  switch (condition.op) {
    case "optionTruthy": return Boolean(context.options?.[condition.key]);
    case "optionEquals": return jsonEquals(context.options?.[condition.key], condition.value);
    case "variableTruthy": return Boolean(context.variables?.[condition.key]);
    case "variableEquals": return jsonEquals(context.variables?.[condition.key], condition.value);
    case "not": return !evaluatePromptCondition(condition.condition, context);
    case "all": return condition.conditions.every(item => evaluatePromptCondition(item, context));
    case "any": return condition.conditions.some(item => evaluatePromptCondition(item, context));
  }
}

export function validatePromptCondition(value: unknown, path = "$condition"): PromptConditionValidationResult {
  const issues: PromptConditionValidationIssue[] = [];
  validateConditionShape(value, path, issues, new WeakSet<object>());
  return { ok: issues.length === 0, issues };
}

function validateConditionShape(value: unknown, path: string, issues: PromptConditionValidationIssue[], seen: WeakSet<object>): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    issues.push(conditionIssue("Prompt condition must be an object", path));
    return;
  }

  const condition = value as Record<string, unknown>;
  if (seen.has(condition)) {
    issues.push(conditionIssue("Prompt condition contains a cycle", path));
    return;
  }
  seen.add(condition);
  try {
    switch (condition.op) {
      case "optionTruthy":
      case "variableTruthy":
        requireNonEmptyString(condition.key, `${path}.key`, "Prompt condition key must be a non-empty string", issues);
        return;
      case "optionEquals":
      case "variableEquals":
        requireNonEmptyString(condition.key, `${path}.key`, "Prompt condition key must be a non-empty string", issues);
        if (!isJsonValue(condition.value)) issues.push(conditionIssue("Prompt condition value must be JSON-serializable", `${path}.value`));
        return;
      case "not":
        validateConditionShape(condition.condition, `${path}.condition`, issues, seen);
        return;
      case "all":
      case "any":
        if (!Array.isArray(condition.conditions)) {
          issues.push(conditionIssue("Prompt condition conditions must be an array", `${path}.conditions`));
          return;
        }
        for (const [index, child] of condition.conditions.entries()) validateConditionShape(child, `${path}.conditions[${index}]`, issues, seen);
        return;
      default:
        issues.push(conditionIssue("Prompt condition op is unsupported or missing", `${path}.op`));
    }
  } finally {
    seen.delete(condition);
  }
}

function requireNonEmptyString(value: unknown, path: string, message: string, issues: PromptConditionValidationIssue[]): boolean {
  if (typeof value === "string" && value.trim()) return true;
  issues.push(conditionIssue(message, path));
  return false;
}

function conditionIssue(message: string, path: string): PromptConditionValidationIssue {
  return { severity: "error", code: "invalid-condition", message, path };
}
