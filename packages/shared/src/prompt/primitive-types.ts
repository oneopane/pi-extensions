import { PROMPT_PRIMITIVE_SCHEMA_VERSION, type Json, type PromptPrimitiveSchemaVersion, isJsonObject } from "./types";

export type PromptPrimitiveCategory =
  | "capture"
  | "intent"
  | "scope"
  | "downstream"
  | "reasoning"
  | "review"
  | "style";

export interface PromptPrimitiveDefinition {
  schemaVersion: PromptPrimitiveSchemaVersion;
  id: string;
  label: string;
  category: PromptPrimitiveCategory;
  description: string;
  /** JSON Schema-ish object. Shared v1 only performs shallow validation against it. */
  paramsSchema?: Json;
  defaultParams?: Record<string, Json>;
  improvementGuidance: string;
  downstreamPromptGuidance?: string;
  tags?: string[];
  optionDependencies?: string[];
  repeatable?: boolean;
}

export interface PromptPrimitiveApplication {
  id: string;
  enabled?: boolean;
  params?: Record<string, Json>;
  userParams?: Record<string, Json>;
}

export type PromptPrimitiveValidationSeverity = "warning" | "error";

export type PromptPrimitiveValidationCode =
  | "invalid-application"
  | "missing-primitive-id"
  | "unknown-primitive"
  | "invalid-enabled"
  | "invalid-params"
  | "unknown-param"
  | "duplicate-primitive-id"
  | string;

export interface PromptPrimitiveValidationIssue {
  severity: PromptPrimitiveValidationSeverity;
  code: PromptPrimitiveValidationCode;
  message: string;
  path?: string;
  primitiveId?: string;
  param?: string;
}

export interface PromptPrimitiveApplicationValidationResult {
  ok: boolean;
  application?: PromptPrimitiveApplication;
  issues: PromptPrimitiveValidationIssue[];
}

export function createPromptPrimitiveDefinition(
  definition: Omit<PromptPrimitiveDefinition, "schemaVersion"> & { schemaVersion?: PromptPrimitiveSchemaVersion },
): PromptPrimitiveDefinition {
  return { ...definition, schemaVersion: definition.schemaVersion ?? PROMPT_PRIMITIVE_SCHEMA_VERSION };
}

export function mergePrimitiveParams(
  definition: Pick<PromptPrimitiveDefinition, "defaultParams">,
  application: Pick<PromptPrimitiveApplication, "params" | "userParams"> = {},
): Record<string, Json> {
  return {
    ...(definition.defaultParams ?? {}),
    ...(application.params ?? {}),
    ...(application.userParams ?? {}),
  };
}

export function isPromptPrimitiveApplication(value: unknown): value is PromptPrimitiveApplication {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === "string"
    && (candidate.enabled === undefined || typeof candidate.enabled === "boolean")
    && (candidate.params === undefined || isJsonObject(candidate.params))
    && (candidate.userParams === undefined || isJsonObject(candidate.userParams));
}
