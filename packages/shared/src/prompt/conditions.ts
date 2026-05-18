import type { Json } from "./types";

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
