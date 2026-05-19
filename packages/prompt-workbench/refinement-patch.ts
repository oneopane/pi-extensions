import { promptArtifactHashInput, renderPromptArtifact, validatePromptArtifactDraft, type LintDiagnostic, type PromptArtifact, type PromptArtifactDraft } from "@oneopane/shared/prompt";
import { normalizePromptArtifactDraft, type PromptArtifactExtractionResult } from "./artifact-flow";
import type { WorkbenchState } from "./types";

export type RefinementPatchOperation = "set" | "append" | "remove";

export interface RefinementPatchOperationRecord {
  op: RefinementPatchOperation;
  path: string;
  value?: unknown;
}

export interface RefinementPatch {
  schemaVersion: "prompt.refinementPatch.v1";
  baseArtifactId: string;
  baseArtifactSha256: string;
  operations: RefinementPatchOperationRecord[];
  note?: string;
}

export interface RefinementPatchValidationResult {
  ok: boolean;
  diagnostics: LintDiagnostic[];
}

const ALLOWED_SET_PATHS = new Set([
  "/intent/objective",
  "/intent/background",
  "/intent/audience",
  "/deliverable/kind",
  "/deliverable/format",
  "/deliverable/description",
  "/finalPromptCandidate",
  "/workbenchNotes",
  "/changeSummary",
]);

const ALLOWED_ARRAY_PATHS = new Set([
  "/intent/constraints",
  "/intent/scope",
  "/intent/nonGoals",
  "/deliverable/requiredSections",
  "/deliverable/outputExpectations",
  "/acceptanceCriteria",
  "/verification",
  "/assumptions",
  "/ambiguities",
  "/openQuestions",
  "/contextUsageClaims",
]);

function diag(severity: LintDiagnostic["severity"], code: string, message: string, path?: string): LintDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function artifactToDraft(artifact: PromptArtifact): PromptArtifactDraft {
  return {
    schemaVersion: "prompt.artifactDraft.v1",
    intent: clone(artifact.intent),
    deliverable: artifact.deliverable ? clone(artifact.deliverable) : undefined,
    acceptanceCriteria: clone(artifact.acceptanceCriteria),
    verification: clone(artifact.verification),
    assumptions: clone(artifact.assumptions),
    ambiguities: clone(artifact.ambiguities),
    openQuestions: clone(artifact.openQuestions),
    contextUsageClaims: clone(artifact.contextUsageClaims),
    finalPromptCandidate: artifact.finalPromptCandidate ?? artifact.renderedPrompt.text,
    workbenchNotes: artifact.workbenchNotes,
    changeSummary: artifact.changeSummary,
  };
}

export function validateRefinementPatch(patch: unknown, baseArtifact: PromptArtifact): RefinementPatchValidationResult {
  const diagnostics: LintDiagnostic[] = [];
  if (!isRecord(patch)) return { ok: false, diagnostics: [diag("error", "invalid-refinement-patch", "Refinement patch must be an object", "$")] };
  if (patch.schemaVersion !== "prompt.refinementPatch.v1") diagnostics.push(diag("error", "invalid-refinement-patch-version", "Refinement patch schemaVersion must be prompt.refinementPatch.v1", "$.schemaVersion"));
  if (patch.baseArtifactId !== baseArtifact.id) diagnostics.push(diag("error", "refinement-patch-base-mismatch", "Patch baseArtifactId does not match current artifact", "$.baseArtifactId"));
  const expectedHash = promptArtifactHashInput(baseArtifact);
  if (patch.baseArtifactSha256 !== expectedHash) diagnostics.push(diag("error", "refinement-patch-base-hash-mismatch", "Patch baseArtifactSha256 does not match current artifact", "$.baseArtifactSha256"));
  if (!Array.isArray(patch.operations) || patch.operations.length === 0) diagnostics.push(diag("error", "invalid-refinement-patch-operations", "Refinement patch operations must be a non-empty array", "$.operations"));
  else patch.operations.forEach((operation, index) => {
    const path = `$.operations[${index}]`;
    if (!isRecord(operation)) {
      diagnostics.push(diag("error", "invalid-refinement-patch-operation", "Patch operation must be an object", path));
      return;
    }
    const op = operation.op;
    const pointer = typeof operation.path === "string" ? operation.path : "";
    if (op !== "set" && op !== "append" && op !== "remove") diagnostics.push(diag("error", "invalid-refinement-patch-op", "Patch op must be set, append, or remove", `${path}.op`));
    if (!pointer.startsWith("/")) diagnostics.push(diag("error", "invalid-refinement-patch-path", "Patch path must be a JSON pointer", `${path}.path`));
    const baseArrayPath = pointer.replace(/\/\d+$/, "");
    if (op === "set" && !ALLOWED_SET_PATHS.has(pointer) && !ALLOWED_ARRAY_PATHS.has(pointer) && !ALLOWED_ARRAY_PATHS.has(baseArrayPath)) diagnostics.push(diag("error", "unsupported-refinement-patch-path", `Patch cannot set unsupported path '${pointer}'`, `${path}.path`));
    if ((op === "append" || op === "remove") && !ALLOWED_ARRAY_PATHS.has(pointer) && !ALLOWED_ARRAY_PATHS.has(baseArrayPath)) diagnostics.push(diag("error", "unsupported-refinement-patch-path", `Patch cannot ${op} unsupported path '${pointer}'`, `${path}.path`));
  });
  return { ok: diagnostics.every(item => item.severity !== "error" && item.severity !== "blocking"), diagnostics };
}

function setByPointer(root: Record<string, unknown>, pointer: string, value: unknown): void {
  const parts = pointer.split("/").slice(1);
  let cursor: any = root;
  for (const part of parts.slice(0, -1)) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isRecord(cursor[key]) && !Array.isArray(cursor[key])) cursor[key] = /^\d+$/.test(parts[parts.length - 1] ?? "") ? [] : {};
    cursor = cursor[key];
  }
  cursor[parts[parts.length - 1]!.replace(/~1/g, "/").replace(/~0/g, "~")] = value;
}

function getByPointer(root: Record<string, unknown>, pointer: string): unknown {
  return pointer.split("/").slice(1).reduce((cursor: any, raw) => cursor?.[raw.replace(/~1/g, "/").replace(/~0/g, "~")], root as any);
}

function removeByPointer(root: Record<string, unknown>, pointer: string): void {
  const parts = pointer.split("/").slice(1);
  const key = parts.pop();
  const parent = getByPointer(root, `/${parts.join("/")}`);
  if (Array.isArray(parent) && key && /^\d+$/.test(key)) parent.splice(Number(key), 1);
}

export function applyRefinementPatch(state: WorkbenchState, patch: RefinementPatch): { ok: true; artifact: PromptArtifact; diagnostics: LintDiagnostic[] } | { ok: false; diagnostics: LintDiagnostic[] } {
  const base = state.promptArtifact;
  if (!base) return { ok: false, diagnostics: [diag("error", "missing-base-artifact", "No current prompt artifact is available for patch refinement")] };
  const validation = validateRefinementPatch(patch, base);
  if (!validation.ok) return { ok: false, diagnostics: validation.diagnostics };
  const draft = artifactToDraft(base) as Record<string, unknown>;
  let finalPromptTouched = false;
  for (const operation of patch.operations) {
    if (operation.path === "/finalPromptCandidate") finalPromptTouched = true;
    if (operation.op === "set") setByPointer(draft, operation.path, operation.value);
    else if (operation.op === "append") {
      const current = getByPointer(draft, operation.path);
      if (!Array.isArray(current)) setByPointer(draft, operation.path, []);
      (getByPointer(draft, operation.path) as unknown[]).push(operation.value);
    } else if (operation.op === "remove") removeByPointer(draft, operation.path);
  }
  if (!finalPromptTouched) delete draft.finalPromptCandidate;
  const draftValidation = validatePromptArtifactDraft(draft);
  if (!draftValidation.ok) return { ok: false, diagnostics: [...validation.diagnostics, ...draftValidation.diagnostics] };
  const extraction: PromptArtifactExtractionResult = { outputChannel: "structuredOutputChannel", parserMode: "structured-artifact-draft", diagnostics: [] };
  const artifact = normalizePromptArtifactDraft({
    draft: draftValidation.sanitizedDraft ?? draft,
    rawCapture: state.rawCapture,
    correctionNotes: state.correctionNotes.map(note => note.text),
    recipe: state.recipe,
    recipeRender: state.recipeRender,
    contextBundle: state.contextBundle,
    generationManifest: state.generationManifest,
    targetProfileId: state.targetProfileId,
    piLiveSnapshot: state.piLiveTargetSnapshot,
    options: state.options,
    extraction,
  });
  artifact.renderedPrompt = renderPromptArtifact(artifact, artifact.provenance.targetProfileId);
  artifact.finalPromptSha256 = artifact.renderedPrompt.sha256;
  state.promptArtifact = artifact;
  state.currentDraft = artifact.renderedPrompt.text;
  return { ok: true, artifact, diagnostics: [...validation.diagnostics, ...draftValidation.diagnostics] };
}

export function buildRefinementPatchPrompt(artifact: PromptArtifact, correctionNote: string): string {
  return [
    "You are a Prompt Workbench artifact patch proposer.",
    "Do not execute the downstream task. Propose only a data patch against the artifact JSON.",
    "Return exactly one <refinement_patch_json>...</refinement_patch_json> block using schemaVersion prompt.refinementPatch.v1.",
    `Base artifact id: ${artifact.id}`,
    `Base artifact sha256: ${promptArtifactHashInput(artifact)}`,
    `<correction_note>${correctionNote.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</correction_note>`,
    `<artifact_json>${JSON.stringify(artifact)}</artifact_json>`,
  ].join("\n");
}

export function extractRefinementPatchFromText(text: string): RefinementPatch | undefined {
  const match = text.match(/<refinement_patch_json>\s*([\s\S]*?)\s*<\/refinement_patch_json>/i);
  if (!match) return undefined;
  try {
    return JSON.parse(match[1]!) as RefinementPatch;
  } catch {
    return undefined;
  }
}
