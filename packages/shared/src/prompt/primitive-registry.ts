import {
  createPromptPrimitiveDefinition,
  type PromptPrimitiveApplication,
  type PromptPrimitiveApplicationValidationResult,
  type PromptPrimitiveDefinition,
  type PromptPrimitiveValidationIssue,
} from "./primitive-types";
import { isJsonObject, isJsonValue, type Json, type JsonObject } from "./types";

function objectSchema(properties: Record<string, JsonObject> = {}, additionalProperties = false): JsonObject {
  return { type: "object", additionalProperties, properties };
}

function primitive(definition: Parameters<typeof createPromptPrimitiveDefinition>[0]): PromptPrimitiveDefinition {
  return createPromptPrimitiveDefinition(definition);
}

export const CORE_PROMPT_PRIMITIVES: readonly PromptPrimitiveDefinition[] = Object.freeze([
  primitive({
    id: "capture.clean",
    label: "Clean capture",
    category: "capture",
    description: "Remove filler and normalize rough capture without changing intent.",
    paramsSchema: objectSchema({ removeFiller: { type: "boolean" }, preserveMeaning: { type: "boolean" } }),
    defaultParams: { removeFiller: true, preserveMeaning: true },
    improvementGuidance: "Clean up rough capture by removing filler, duplication, and transcription artifacts while preserving the user's intended meaning.",
  }),
  primitive({
    id: "capture.resolve-chronology",
    label: "Resolve chronology",
    category: "capture",
    description: "Treat capture as chronological notes where later corrections may override earlier statements.",
    paramsSchema: objectSchema({ latestWins: { type: "boolean" } }),
    defaultParams: { latestWins: true },
    improvementGuidance: "Interpret the raw capture chronologically. Later notes and explicit corrections should override earlier conflicting notes when safe.",
  }),
  primitive({
    id: "capture.preserve-literals",
    label: "Preserve literals",
    category: "capture",
    description: "Preserve quoted text, identifiers, code symbols, paths, and literal constraints.",
    paramsSchema: objectSchema({ preserveQuotes: { type: "boolean" }, preserveIdentifiers: { type: "boolean" } }),
    defaultParams: { preserveQuotes: true, preserveIdentifiers: true },
    improvementGuidance: "Preserve quoted text, identifiers, code symbols, file paths, and literal constraints exactly unless the user explicitly revises them.",
  }),
  primitive({
    id: "capture.extract-current-intent",
    label: "Extract current intent",
    category: "capture",
    description: "Identify the user's latest actionable intent from rough notes.",
    improvementGuidance: "Extract the user's current actionable intent from the capture, ignoring superseded or exploratory notes when later intent is clear.",
  }),
  primitive({
    id: "intent.extract-objective",
    label: "Extract objective",
    category: "intent",
    description: "Identify the goal the downstream prompt should accomplish.",
    improvementGuidance: "State the downstream objective clearly and make the improved prompt optimize for that objective.",
  }),
  primitive({
    id: "intent.classify-downstream-task",
    label: "Classify downstream task",
    category: "intent",
    description: "Classify what kind of work the improved prompt will request later.",
    paramsSchema: objectSchema({ includeTaskType: { type: "boolean" } }),
    defaultParams: { includeTaskType: true },
    improvementGuidance: "Infer the downstream task type and make the improved prompt explicit about the expected kind of work.",
  }),
  primitive({
    id: "intent.define-audience",
    label: "Define audience",
    category: "intent",
    description: "Clarify the audience or consumer of the downstream response.",
    improvementGuidance: "Clarify the intended audience for the downstream response when the capture implies one; otherwise surface it as a question if important.",
    downstreamPromptGuidance: "Ask the downstream model to tailor language, assumptions, and detail level to the stated audience.",
  }),
  primitive({
    id: "intent.define-deliverable",
    label: "Define deliverable",
    category: "intent",
    description: "Clarify the concrete output the downstream model should produce.",
    improvementGuidance: "Make the expected downstream deliverable explicit, including format and completeness expectations.",
    downstreamPromptGuidance: "Specify the final deliverable clearly, including required sections or format where known.",
  }),
  primitive({
    id: "scope.define-in-out",
    label: "Define in/out of scope",
    category: "scope",
    description: "Clarify included and excluded scope.",
    improvementGuidance: "Separate in-scope work from out-of-scope work, preserving explicit exclusions and non-goals.",
    downstreamPromptGuidance: "Include explicit in-scope and out-of-scope boundaries in the downstream prompt.",
  }),
  primitive({
    id: "scope.extract-non-goals",
    label: "Extract non-goals",
    category: "scope",
    description: "Extract explicit non-goals and negative constraints.",
    improvementGuidance: "Find explicit or implied non-goals and carry them into the improved prompt as constraints.",
    downstreamPromptGuidance: "Ask the downstream model to respect listed non-goals and avoid expanding beyond them.",
  }),
  primitive({
    id: "scope.permission-mode",
    label: "Permission mode",
    category: "scope",
    description: "Clarify whether downstream work should be read-only, advisory, or mutating.",
    paramsSchema: objectSchema({ mode: { type: "string", enum: ["read-only", "advisory", "can-edit"] } }),
    defaultParams: { mode: "advisory" },
    improvementGuidance: "Make the user's intended permission mode explicit, especially when the downstream task might inspect files, edit files, or execute commands.",
    downstreamPromptGuidance: "State the allowed action mode and require confirmation before exceeding it.",
  }),
  primitive({
    id: "scope.add-safety-constraints",
    label: "Add safety constraints",
    category: "scope",
    description: "Add safety and boundary constraints appropriate to the downstream task.",
    improvementGuidance: "Include safety constraints that prevent over-execution, hidden side effects, or acting beyond the user's request.",
    downstreamPromptGuidance: "Require the downstream model to respect explicit safety and permission constraints.",
  }),
  primitive({
    id: "prompt.structure-output",
    label: "Structure output",
    category: "downstream",
    description: "Ask the downstream response to use a clear structure.",
    paramsSchema: objectSchema({ format: { type: "string" } }, true),
    improvementGuidance: "Choose a clear output structure for the improved prompt based on the user's goal.",
    downstreamPromptGuidance: "Request a structured response with appropriate headings, bullets, or sections.",
  }),
  primitive({
    id: "prompt.add-acceptance-criteria",
    label: "Add acceptance criteria",
    category: "downstream",
    description: "Include acceptance criteria in the downstream prompt when useful.",
    paramsSchema: objectSchema({ required: { type: "boolean" } }),
    defaultParams: { required: true },
    improvementGuidance: "If the task benefits from verification, include acceptance criteria in the improved prompt.",
    downstreamPromptGuidance: "Include concrete acceptance criteria or success conditions.",
  }),
  primitive({
    id: "prompt.add-verification",
    label: "Add verification",
    category: "downstream",
    description: "Ask the downstream response to include verification steps or checks.",
    improvementGuidance: "Add downstream verification expectations when correctness can be checked.",
    downstreamPromptGuidance: "Include verification steps, tests, or checks appropriate to the task.",
  }),
  primitive({
    id: "prompt.add-evidence-requirement",
    label: "Add evidence requirement",
    category: "downstream",
    description: "Require evidence, citations, or file references in the downstream response.",
    improvementGuidance: "When the downstream task involves analysis or review, require evidence-backed claims.",
    downstreamPromptGuidance: "Ask the downstream model to cite concrete evidence, files, or observations for important claims.",
  }),
  primitive({
    id: "prompt.add-downstream-response-guidance",
    label: "Add downstream response guidance",
    category: "downstream",
    description: "Make downstream response requirements explicit inside the improved prompt.",
    improvementGuidance: "Translate recipe downstream guidance into clear instructions inside the improved prompt, without executing the downstream task.",
    downstreamPromptGuidance: "Clearly state what the eventual downstream response should include and how it should be organized.",
  }),
  primitive({
    id: "reasoning.decompose",
    label: "Decompose reasoning",
    category: "reasoning",
    description: "Ask for decomposition into parts, steps, or subproblems.",
    improvementGuidance: "When the task is complex, shape the improved prompt to decompose it into clear parts or steps.",
    downstreamPromptGuidance: "Break the work into coherent steps or subproblems before producing the final answer.",
  }),
  primitive({
    id: "reasoning.compare-alternatives",
    label: "Compare alternatives",
    category: "reasoning",
    description: "Ask the downstream response to compare viable alternatives.",
    improvementGuidance: "If the user is choosing an approach, request comparison of alternatives with tradeoffs.",
    downstreamPromptGuidance: "Compare alternatives and explain tradeoffs before recommending one.",
  }),
  primitive({
    id: "reasoning.surface-risks",
    label: "Surface risks",
    category: "reasoning",
    description: "Ask the downstream response to identify risks and mitigations.",
    improvementGuidance: "Include risk-surfacing requirements when the task involves planning, design, or consequential changes.",
    downstreamPromptGuidance: "Identify important risks, assumptions, and mitigations.",
  }),
  primitive({
    id: "reasoning.generate-hypotheses",
    label: "Generate hypotheses",
    category: "reasoning",
    description: "Ask for hypotheses when investigating ambiguous problems.",
    improvementGuidance: "For ambiguous investigations, ask the downstream model to generate and test plausible hypotheses.",
    downstreamPromptGuidance: "List plausible hypotheses and evidence that would support or rule them out.",
  }),
  primitive({
    id: "review.add-rubric",
    label: "Add review rubric",
    category: "review",
    description: "Add a rubric for review or critique tasks.",
    improvementGuidance: "For review tasks, include a concise rubric that defines what good or bad looks like.",
    downstreamPromptGuidance: "Evaluate the work against an explicit rubric.",
  }),
  primitive({
    id: "review.add-severity",
    label: "Add severity",
    category: "review",
    description: "Ask review findings to include severity.",
    paramsSchema: objectSchema({ scale: { type: "string" } }, true),
    improvementGuidance: "For review prompts, request severity labels for findings when prioritization matters.",
    downstreamPromptGuidance: "Label findings by severity and explain prioritization.",
  }),
  primitive({
    id: "review.require-findings-evidence",
    label: "Require findings evidence",
    category: "review",
    description: "Require review findings to cite evidence.",
    improvementGuidance: "For review prompts, require each substantive finding to include concrete evidence.",
    downstreamPromptGuidance: "Every finding should include evidence such as file paths, excerpts, observed behavior, or reproduction steps.",
  }),
  primitive({
    id: "style.set-verbosity",
    label: "Set verbosity",
    category: "style",
    description: "Control desired level of detail.",
    paramsSchema: objectSchema({ verbosity: { type: "string", enum: ["concise", "balanced", "detailed"] } }),
    defaultParams: { verbosity: "balanced" },
    improvementGuidance: "Adjust the improved prompt to request the selected level of detail.",
    downstreamPromptGuidance: "Match the requested verbosity level.",
  }),
  primitive({
    id: "style.set-tone",
    label: "Set tone",
    category: "style",
    description: "Control desired tone.",
    paramsSchema: objectSchema({ tone: { type: "string" } }, true),
    defaultParams: { tone: "direct" },
    improvementGuidance: "Adjust wording so the improved prompt requests the selected tone.",
    downstreamPromptGuidance: "Use the requested tone while staying accurate and useful.",
  }),
  primitive({
    id: "style.preserve-user-voice",
    label: "Preserve user voice",
    category: "style",
    description: "Preserve the user's wording style where useful.",
    paramsSchema: objectSchema({ preserve: { type: "boolean" } }),
    defaultParams: { preserve: true },
    improvementGuidance: "Preserve the user's voice and phrasing where it clarifies intent, while still improving structure and specificity.",
  }),
  primitive({
    id: "style.prefer-checklist",
    label: "Prefer checklist",
    category: "style",
    description: "Prefer checklist-style downstream output where appropriate.",
    improvementGuidance: "When helpful, shape the improved prompt to request checklist-style output.",
    downstreamPromptGuidance: "Use checklist formatting for actionable requirements, tasks, or validation items.",
  }),
]);

export function listPromptPrimitives(registry: readonly PromptPrimitiveDefinition[] = CORE_PROMPT_PRIMITIVES): PromptPrimitiveDefinition[] {
  return [...registry];
}

export function getPromptPrimitive(id: string, registry: readonly PromptPrimitiveDefinition[] = CORE_PROMPT_PRIMITIVES): PromptPrimitiveDefinition | undefined {
  return registry.find(primitive => primitive.id === id);
}

export function hasPromptPrimitive(id: string, registry: readonly PromptPrimitiveDefinition[] = CORE_PROMPT_PRIMITIVES): boolean {
  return Boolean(getPromptPrimitive(id, registry));
}

export function validatePromptPrimitiveRegistry(registry: readonly PromptPrimitiveDefinition[] = CORE_PROMPT_PRIMITIVES): PromptPrimitiveValidationIssue[] {
  const issues: PromptPrimitiveValidationIssue[] = [];
  const seen = new Set<string>();
  for (const [index, primitive] of registry.entries()) {
    const path = `$[${index}]`;
    if (!primitive.id.trim()) issues.push(issue("error", "missing-primitive-id", "Primitive id is required", path));
    if (seen.has(primitive.id)) issues.push(issue("error", "duplicate-primitive-id", `Duplicate primitive id '${primitive.id}'`, path, primitive.id));
    seen.add(primitive.id);
    if (primitive.defaultParams !== undefined && !isJsonObject(primitive.defaultParams)) {
      issues.push(issue("error", "invalid-params", `Primitive '${primitive.id}' defaultParams must be a JSON object`, `${path}.defaultParams`, primitive.id));
    }
  }
  return issues;
}

export function validatePrimitiveApplication(
  value: unknown,
  registry: readonly PromptPrimitiveDefinition[] = CORE_PROMPT_PRIMITIVES,
  path = "$",
): PromptPrimitiveApplicationValidationResult {
  const issues: PromptPrimitiveValidationIssue[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: [issue("error", "invalid-application", "Primitive application must be an object", path)] };
  }

  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
  if (!id) issues.push(issue("error", "missing-primitive-id", "Primitive application id is required", `${path}.id`));

  const definition = id ? getPromptPrimitive(id, registry) : undefined;
  if (id && !definition) issues.push(issue("error", "unknown-primitive", `Unknown prompt primitive '${id}'`, `${path}.id`, id));

  if (candidate.enabled !== undefined && typeof candidate.enabled !== "boolean") {
    issues.push(issue("error", "invalid-enabled", "Primitive application enabled must be a boolean", `${path}.enabled`, id));
  }

  validateParamsObject(candidate.params, definition, issues, `${path}.params`, id, "params");
  validateParamsObject(candidate.userParams, definition, issues, `${path}.userParams`, id, "userParams");

  const application: PromptPrimitiveApplication | undefined = id ? {
    id,
    ...(candidate.enabled !== undefined ? { enabled: Boolean(candidate.enabled) } : {}),
    ...(isJsonObject(candidate.params) ? { params: candidate.params } : {}),
    ...(isJsonObject(candidate.userParams) ? { userParams: candidate.userParams } : {}),
  } : undefined;

  return { ok: issues.every(item => item.severity !== "error"), application, issues };
}

function validateParamsObject(
  value: unknown,
  definition: PromptPrimitiveDefinition | undefined,
  issues: PromptPrimitiveValidationIssue[],
  path: string,
  primitiveId: string,
  field: "params" | "userParams",
): void {
  if (value === undefined) return;
  if (!isJsonObject(value)) {
    issues.push(issue("error", "invalid-params", `Primitive application ${field} must be a JSON object`, path, primitiveId));
    return;
  }
  if (!definition?.paramsSchema) return;
  validateParamsAgainstSchema(value, definition.paramsSchema, issues, path, primitiveId);
}

function validateParamsAgainstSchema(
  params: Record<string, Json>,
  schema: Json,
  issues: PromptPrimitiveValidationIssue[],
  path: string,
  primitiveId: string,
): void {
  if (!isJsonObject(schema)) return;
  const properties = isJsonObject(schema.properties) ? schema.properties : undefined;
  const additionalProperties = schema.additionalProperties;
  if (properties && additionalProperties === false) {
    for (const key of Object.keys(params)) {
      if (!(key in properties)) issues.push(issue("warning", "unknown-param", `Unknown param '${key}' for primitive '${primitiveId}'`, `${path}.${key}`, primitiveId, key));
    }
  }
  if (!properties) return;
  for (const [key, paramSchema] of Object.entries(properties)) {
    if (!(key in params) || !isJsonObject(paramSchema)) continue;
    validateJsonSchemaishValue(params[key], paramSchema, issues, `${path}.${key}`, primitiveId, key);
  }
}

function validateJsonSchemaishValue(
  value: Json,
  schema: JsonObject,
  issues: PromptPrimitiveValidationIssue[],
  path: string,
  primitiveId: string,
  param: string,
): void {
  const expectedType = typeof schema.type === "string" ? schema.type : undefined;
  if (expectedType && !matchesType(value, expectedType)) {
    issues.push(issue("error", "invalid-params", `Param '${param}' for primitive '${primitiveId}' must be ${expectedType}`, path, primitiveId, param));
  }
  if (Array.isArray(schema.enum) && !schema.enum.some(item => isJsonValue(item) && JSON.stringify(item) === JSON.stringify(value))) {
    issues.push(issue("error", "invalid-params", `Param '${param}' for primitive '${primitiveId}' must be one of the declared enum values`, path, primitiveId, param));
  }
}

function matchesType(value: Json, expectedType: string): boolean {
  switch (expectedType) {
    case "array": return Array.isArray(value);
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "number": return typeof value === "number";
    case "object": return isJsonObject(value);
    case "string": return typeof value === "string";
    case "null": return value === null;
    default: return true;
  }
}

function issue(
  severity: "warning" | "error",
  code: PromptPrimitiveValidationIssue["code"],
  message: string,
  path?: string,
  primitiveId?: string,
  param?: string,
): PromptPrimitiveValidationIssue {
  return { severity, code, message, path, primitiveId, param };
}
