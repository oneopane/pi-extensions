import { stableHash, stableStringify } from "./hash";

export type PromptArtifactRefType = "inline" | "file" | "session" | "artifact" | "context";
export type PromptArtifactTrust = "trusted" | "untrusted";
export type PromptArtifactIncludeMode = "metadata" | "content";

export interface PromptArtifactRef {
  type: PromptArtifactRefType;
  id?: string;
  path?: string;
  uri?: string;
  title?: string;
  mimeType?: string;
  sha256?: string;
  sizeBytes?: number;
  trust?: PromptArtifactTrust;
  /** Only for small inline snippets. Large content should stay external and be read through a resolver. */
  content?: string;
  maxBytes?: number;
}

export interface PromptResolvedArtifact {
  ref: PromptArtifactRef;
  content?: string;
  mimeType?: string;
  sha256?: string;
  sizeBytes?: number;
  truncated?: boolean;
}

export type PromptArtifactDraftSchemaVersion = "prompt.artifactDraft.v1";
export type PromptArtifactSchemaVersion = "prompt.artifact.v1";
export type PromptArtifactApprovalState = "draft" | "reviewed" | "approvedForExport";
export type PromptTargetProfileId =
  | "generic.prompt.v1"
  | "pi.prompt.v1"
  | "coding-agent.generic.v1"
  | "chatgpt.prompt.v1"
  | string;

export interface IntentSpec {
  objective: string;
  background?: string;
  constraints?: string[];
  scope?: string[];
  nonGoals?: string[];
  audience?: string;
}

export interface DeliverableContract {
  kind: string;
  format?: string;
  description?: string;
  requiredSections?: string[];
  outputExpectations?: string[];
}

export interface AcceptanceCriterion {
  id: string;
  text: string;
  required?: boolean;
}

export interface VerificationStep {
  id: string;
  text: string;
  required?: boolean;
}

export interface Assumption {
  id: string;
  text: string;
  confidence?: "low" | "medium" | "high";
}

export interface Ambiguity {
  id: string;
  text: string;
  blocking?: boolean;
  options?: string[];
}

export interface OpenQuestion {
  id: string;
  question: string;
  blocking?: boolean;
}

export interface ContextUsageClaim {
  sourceId: string;
  usedFor: string[];
  note?: string;
}

export interface RenderedPromptView {
  text: string;
  sha256: string;
  renderer: "promptArtifact.default.v1" | string;
  targetProfileId?: PromptTargetProfileId;
  byteLength: number;
}

export type PromptArtifactDraft = {
  schemaVersion?: PromptArtifactDraftSchemaVersion | string;
  intent?: Partial<IntentSpec>;
  objective?: string;
  background?: string;
  constraints?: string[];
  scope?: string[];
  nonGoals?: string[];
  audience?: string;
  deliverable?: Partial<DeliverableContract>;
  acceptanceCriteria?: Array<string | Partial<Omit<AcceptanceCriterion, "id"> & { id?: string }>>;
  verification?: Array<string | Partial<Omit<VerificationStep, "id"> & { id?: string }>>;
  assumptions?: Array<string | Partial<Omit<Assumption, "id"> & { id?: string }>>;
  ambiguities?: Array<string | Partial<Omit<Ambiguity, "id"> & { id?: string }>>;
  openQuestions?: Array<string | Partial<Omit<OpenQuestion, "id"> & { id?: string }>>;
  contextUsageClaims?: ContextUsageClaim[];
  finalPromptCandidate?: string;
  improvedPrompt?: string;
  workbenchNotes?: string;
  changeSummary?: string;
  /** Additional model-authored draft fields are tolerated but not trusted. */
  [key: string]: unknown;
};

export interface PromptArtifactProvenance {
  rawCaptureSha256?: string;
  correctionNotesSha256?: string;
  recipeId?: string;
  recipeRenderManifestSha256?: string;
  contextBundleSha256?: string;
  generationManifestSha256?: string;
  outputChannelUsed?: string;
  parserMode?: string;
  targetProfileId?: PromptTargetProfileId;
}

export interface TargetCompatibilityReport {
  status: "pass" | "warn" | "fail";
  targetProfileId: PromptTargetProfileId;
  diagnostics: LintDiagnostic[];
}

export interface PromptArtifact {
  schemaVersion: PromptArtifactSchemaVersion;
  id: string;
  sourceDraftSha256: string;
  intent: IntentSpec;
  deliverable?: DeliverableContract;
  acceptanceCriteria: AcceptanceCriterion[];
  verification: VerificationStep[];
  assumptions: Assumption[];
  ambiguities: Ambiguity[];
  openQuestions: OpenQuestion[];
  contextUsageClaims: ContextUsageClaim[];
  finalPromptCandidate?: string;
  workbenchNotes?: string;
  changeSummary?: string;
  renderedPrompt: RenderedPromptView;
  finalPromptSha256: string;
  approvalState: PromptArtifactApprovalState;
  lint: LintReport;
  targetCompatibility: TargetCompatibilityReport;
  diagnostics: LintDiagnostic[];
  provenance: PromptArtifactProvenance;
}

export type LintStatus = "pass" | "warn" | "fail";
export type LintDiagnosticSeverity = "info" | "warning" | "error" | "blocking";

export interface LintDiagnostic {
  severity: LintDiagnosticSeverity;
  code: string;
  message: string;
  path?: string;
  sourceId?: string;
}

export interface LintSummary {
  status: LintStatus;
  counts: Record<LintDiagnosticSeverity, number>;
}

export interface LintReport {
  status: LintStatus;
  diagnostics: LintDiagnostic[];
  summary: LintSummary;
}

export interface PromptArtifactDraftValidationResult {
  ok: boolean;
  diagnostics: LintDiagnostic[];
  sanitizedDraft?: PromptArtifactDraft;
}

const TRUSTED_MODEL_FIELDS = new Set(["id", "provenance", "renderedPrompt", "finalPromptSha256", "approvalState", "lint", "targetCompatibility", "diagnostics", "sourceDraftSha256"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function diag(severity: LintDiagnosticSeverity, code: string, message: string, path?: string): LintDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}) };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function validateStringArrayField(value: unknown, path: string, diagnostics: LintDiagnostic[]): boolean {
  if (value === undefined) return true;
  if (!isStringArray(value)) {
    diagnostics.push(diag("error", "invalid-artifact-draft-field", `${path} must be an array of strings`, path));
    return false;
  }
  return true;
}

function validateStringOrObjectArray(value: unknown, path: string, textKeys: string[], diagnostics: LintDiagnostic[]): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value)) {
    diagnostics.push(diag("error", "invalid-artifact-draft-field", `${path} must be an array`, path));
    return false;
  }
  let ok = true;
  value.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (typeof item === "string") return;
    if (!isRecord(item)) {
      diagnostics.push(diag("error", "invalid-artifact-draft-item", `${itemPath} must be a string or object`, itemPath));
      ok = false;
      return;
    }
    if (!textKeys.some(key => typeof item[key] === "string")) {
      diagnostics.push(diag("error", "invalid-artifact-draft-item", `${itemPath} must include ${textKeys.join(" or ")}`, itemPath));
      ok = false;
    }
  });
  return ok;
}

export function validatePromptArtifactDraft(value: unknown): PromptArtifactDraftValidationResult {
  const diagnostics: LintDiagnostic[] = [];
  if (!isRecord(value)) {
    return { ok: false, diagnostics: [diag("error", "invalid-artifact-draft", "Prompt artifact draft must be an object", "$")] };
  }

  const sanitizedDraft: PromptArtifactDraft = { ...value } as PromptArtifactDraft;
  for (const field of TRUSTED_MODEL_FIELDS) {
    if (field in sanitizedDraft) {
      delete sanitizedDraft[field];
      diagnostics.push(diag("warning", "model-provided-trusted-field-ignored", `Model-provided trusted field '${field}' was ignored`, `$.${field}`));
    }
  }

  if (sanitizedDraft.schemaVersion !== undefined && typeof sanitizedDraft.schemaVersion !== "string") {
    diagnostics.push(diag("error", "invalid-artifact-draft-field", "$.schemaVersion must be a string", "$.schemaVersion"));
  }
  if (sanitizedDraft.intent !== undefined && !isRecord(sanitizedDraft.intent)) {
    diagnostics.push(diag("error", "invalid-artifact-draft-field", "$.intent must be an object", "$.intent"));
  }
  for (const [key, valueAtKey] of Object.entries({
    objective: sanitizedDraft.objective,
    background: sanitizedDraft.background,
    audience: sanitizedDraft.audience,
    finalPromptCandidate: sanitizedDraft.finalPromptCandidate,
    improvedPrompt: sanitizedDraft.improvedPrompt,
    workbenchNotes: sanitizedDraft.workbenchNotes,
    changeSummary: sanitizedDraft.changeSummary,
  })) {
    if (valueAtKey !== undefined && typeof valueAtKey !== "string") diagnostics.push(diag("error", "invalid-artifact-draft-field", `$.${key} must be a string`, `$.${key}`));
  }
  validateStringArrayField(sanitizedDraft.constraints, "$.constraints", diagnostics);
  validateStringArrayField(sanitizedDraft.scope, "$.scope", diagnostics);
  validateStringArrayField(sanitizedDraft.nonGoals, "$.nonGoals", diagnostics);
  if (sanitizedDraft.deliverable !== undefined && !isRecord(sanitizedDraft.deliverable)) {
    diagnostics.push(diag("error", "invalid-artifact-draft-field", "$.deliverable must be an object", "$.deliverable"));
  }
  validateStringOrObjectArray(sanitizedDraft.acceptanceCriteria, "$.acceptanceCriteria", ["text"], diagnostics);
  validateStringOrObjectArray(sanitizedDraft.verification, "$.verification", ["text"], diagnostics);
  validateStringOrObjectArray(sanitizedDraft.assumptions, "$.assumptions", ["text"], diagnostics);
  validateStringOrObjectArray(sanitizedDraft.ambiguities, "$.ambiguities", ["text"], diagnostics);
  validateStringOrObjectArray(sanitizedDraft.openQuestions, "$.openQuestions", ["question", "text"], diagnostics);
  if (sanitizedDraft.contextUsageClaims !== undefined) {
    if (!Array.isArray(sanitizedDraft.contextUsageClaims)) diagnostics.push(diag("error", "invalid-artifact-draft-field", "$.contextUsageClaims must be an array", "$.contextUsageClaims"));
    else sanitizedDraft.contextUsageClaims.forEach((claim, index) => {
      const path = `$.contextUsageClaims[${index}]`;
      if (!isRecord(claim) || typeof claim.sourceId !== "string" || !isStringArray(claim.usedFor)) {
        diagnostics.push(diag("error", "invalid-context-usage-claim", `${path} must include sourceId and usedFor[]`, path));
      }
    });
  }

  return { ok: !diagnostics.some(item => item.severity === "error" || item.severity === "blocking"), diagnostics, sanitizedDraft };
}

function dropArtifactField(draft: PromptArtifactDraft, key: string, diagnostics: LintDiagnostic[], message: string, path = `$.${key}`): void {
  delete draft[key];
  diagnostics.push(diag("warning", "artifact-field-dropped", message, path));
}

function artifactItemDropped(diagnostics: LintDiagnostic[], message: string, path: string): void {
  diagnostics.push(diag("warning", "artifact-item-dropped", message, path));
}

function sanitizeStringField(draft: PromptArtifactDraft, key: string, diagnostics: LintDiagnostic[]): void {
  const value = draft[key];
  if (value !== undefined && typeof value !== "string") dropArtifactField(draft, key, diagnostics, `Dropped ${key} because it must be a string`);
}

function sanitizeRecordField(draft: PromptArtifactDraft, key: string, diagnostics: LintDiagnostic[]): void {
  const value = draft[key];
  if (value !== undefined && !isRecord(value)) dropArtifactField(draft, key, diagnostics, `Dropped ${key} because it must be an object`);
}

function sanitizeStringArrayField(draft: PromptArtifactDraft, key: string, diagnostics: LintDiagnostic[]): void {
  const value = draft[key];
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    dropArtifactField(draft, key, diagnostics, `Dropped ${key} because it must be an array of strings`);
    return;
  }
  const kept: string[] = [];
  value.forEach((item, index) => {
    if (typeof item === "string") kept.push(item);
    else artifactItemDropped(diagnostics, `Dropped ${key}[${index}] because it must be a string`, `$.${key}[${index}]`);
  });
  draft[key] = kept;
}

function sanitizeStringOrObjectArrayField(draft: PromptArtifactDraft, key: string, textKeys: string[], diagnostics: LintDiagnostic[]): void {
  const value = draft[key];
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    dropArtifactField(draft, key, diagnostics, `Dropped ${key} because it must be an array`);
    return;
  }
  const kept: unknown[] = [];
  value.forEach((item, index) => {
    const path = `$.${key}[${index}]`;
    if (typeof item === "string") {
      kept.push(item);
      return;
    }
    if (!isRecord(item)) {
      artifactItemDropped(diagnostics, `Dropped ${key}[${index}] because it must be a string or object`, path);
      return;
    }
    if (!textKeys.some(textKey => typeof item[textKey] === "string")) {
      artifactItemDropped(diagnostics, `Dropped ${key}[${index}] because it must include ${textKeys.join(" or ")}`, path);
      return;
    }
    kept.push(item);
  });
  draft[key] = kept as PromptArtifactDraft[typeof key];
}

function sanitizeContextUsageClaimsField(draft: PromptArtifactDraft, diagnostics: LintDiagnostic[]): void {
  const value = draft.contextUsageClaims;
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    dropArtifactField(draft, "contextUsageClaims", diagnostics, "Dropped contextUsageClaims because it must be an array", "$.contextUsageClaims");
    return;
  }
  const kept: ContextUsageClaim[] = [];
  value.forEach((claim, index) => {
    const path = `$.contextUsageClaims[${index}]`;
    if (!isRecord(claim) || typeof claim.sourceId !== "string" || !Array.isArray(claim.usedFor)) {
      artifactItemDropped(diagnostics, `${path} must include sourceId and usedFor[]`, path);
      return;
    }
    const usedFor: string[] = [];
    claim.usedFor.forEach((item, usedForIndex) => {
      if (typeof item === "string") usedFor.push(item);
      else artifactItemDropped(diagnostics, `Dropped ${path}.usedFor[${usedForIndex}] because it must be a string`, `${path}.usedFor[${usedForIndex}]`);
    });
    if (usedFor.length === 0) {
      artifactItemDropped(diagnostics, `${path} must include at least one valid usedFor item`, path);
      return;
    }
    const sanitizedClaim: ContextUsageClaim = { sourceId: claim.sourceId, usedFor };
    if (claim.note !== undefined) {
      if (typeof claim.note === "string") sanitizedClaim.note = claim.note;
      else diagnostics.push(diag("warning", "artifact-field-dropped", `Dropped ${path}.note because it must be a string`, `${path}.note`));
    }
    kept.push(sanitizedClaim);
  });
  if (kept.length > 0) draft.contextUsageClaims = kept;
  else delete draft.contextUsageClaims;
}

export function sanitizePromptArtifactDraft(value: unknown): PromptArtifactDraftValidationResult {
  const diagnostics: LintDiagnostic[] = [];
  if (!isRecord(value)) {
    return { ok: false, diagnostics: [diag("error", "invalid-artifact-draft", "Prompt artifact draft must be an object", "$")] };
  }

  const sanitizedDraft: PromptArtifactDraft = { ...value } as PromptArtifactDraft;
  for (const field of TRUSTED_MODEL_FIELDS) {
    if (field in sanitizedDraft) {
      delete sanitizedDraft[field];
      diagnostics.push(diag("warning", "model-provided-trusted-field-ignored", `Model-provided trusted field '${field}' was ignored`, `$.${field}`));
    }
  }

  sanitizeStringField(sanitizedDraft, "schemaVersion", diagnostics);
  sanitizeRecordField(sanitizedDraft, "intent", diagnostics);
  for (const key of ["objective", "background", "audience", "finalPromptCandidate", "improvedPrompt", "workbenchNotes", "changeSummary"]) {
    sanitizeStringField(sanitizedDraft, key, diagnostics);
  }
  for (const key of ["constraints", "scope", "nonGoals"]) {
    sanitizeStringArrayField(sanitizedDraft, key, diagnostics);
  }
  sanitizeRecordField(sanitizedDraft, "deliverable", diagnostics);
  sanitizeStringOrObjectArrayField(sanitizedDraft, "acceptanceCriteria", ["text"], diagnostics);
  sanitizeStringOrObjectArrayField(sanitizedDraft, "verification", ["text"], diagnostics);
  sanitizeStringOrObjectArrayField(sanitizedDraft, "assumptions", ["text"], diagnostics);
  sanitizeStringOrObjectArrayField(sanitizedDraft, "ambiguities", ["text"], diagnostics);
  sanitizeStringOrObjectArrayField(sanitizedDraft, "openQuestions", ["question", "text"], diagnostics);
  sanitizeContextUsageClaimsField(sanitizedDraft, diagnostics);

  return { ok: true, diagnostics, sanitizedDraft };
}

function cleanLines(values: Array<string | undefined> | undefined): string[] {
  return (values ?? []).map(value => value?.trim() ?? "").filter(Boolean);
}

export function renderPromptArtifact(artifact: Pick<PromptArtifact, "intent" | "deliverable" | "acceptanceCriteria" | "verification" | "finalPromptCandidate">, targetProfileId: PromptTargetProfileId = "generic.prompt.v1"): RenderedPromptView {
  const candidate = artifact.finalPromptCandidate?.trim();
  if (candidate) {
    return {
      text: candidate,
      sha256: stableHash(candidate),
      renderer: "promptArtifact.default.v1",
      targetProfileId,
      byteLength: new TextEncoder().encode(candidate).byteLength,
    };
  }

  const parts: string[] = [];
  const objective = artifact.intent.objective.trim();
  if (objective) parts.push(`# Objective\n\n${objective}`);
  const context = cleanLines([artifact.intent.background]);
  if (context.length) parts.push(`## Context / background\n\n${context.join("\n\n")}`);
  const constraints = cleanLines([...(artifact.intent.scope ?? []), ...(artifact.intent.constraints ?? []), ...(artifact.intent.nonGoals ?? []).map(item => `Non-goal: ${item}`)]);
  if (constraints.length) parts.push(`## Constraints / scope\n\n${constraints.map(item => `- ${item}`).join("\n")}`);
  if (artifact.deliverable) {
    const deliverableLines = cleanLines([
      artifact.deliverable.description,
      artifact.deliverable.kind ? `Kind: ${artifact.deliverable.kind}` : undefined,
      artifact.deliverable.format ? `Format: ${artifact.deliverable.format}` : undefined,
      ...(artifact.deliverable.requiredSections ?? []).map(section => `Required section: ${section}`),
    ]);
    if (deliverableLines.length) parts.push(`## Deliverable\n\n${deliverableLines.map(item => `- ${item}`).join("\n")}`);
  }
  if (artifact.acceptanceCriteria.length) parts.push(`## Acceptance criteria\n\n${artifact.acceptanceCriteria.map(item => `- ${item.text}`).join("\n")}`);
  if (artifact.verification.length) parts.push(`## Verification\n\n${artifact.verification.map(item => `- ${item.text}`).join("\n")}`);
  if (artifact.deliverable?.outputExpectations?.length) parts.push(`## Output expectations\n\n${artifact.deliverable.outputExpectations.map(item => `- ${item}`).join("\n")}`);

  const text = (parts.length ? parts.join("\n\n") : candidate ?? "").trim();
  return {
    text,
    sha256: stableHash(text),
    renderer: "promptArtifact.default.v1",
    targetProfileId,
    byteLength: new TextEncoder().encode(text).byteLength,
  };
}

export function lintPromptArtifact(artifact: Pick<PromptArtifact, "intent" | "deliverable" | "acceptanceCriteria" | "verification" | "ambiguities" | "openQuestions" | "contextUsageClaims" | "provenance" | "renderedPrompt" | "workbenchNotes">, options: { requireAcceptanceCriteria?: boolean; requireVerification?: boolean; targetMaxBytes?: number; contextSourceIds?: string[]; omittedContextSourceIds?: string[] } = {}): LintReport {
  const diagnostics: LintDiagnostic[] = [];
  if (!artifact.intent.objective.trim()) diagnostics.push(diag("blocking", "missing-objective", "Artifact is missing an objective", "$.intent.objective"));
  if (!artifact.deliverable) diagnostics.push(diag("warning", "missing-deliverable", "Artifact is missing a deliverable contract", "$.deliverable"));
  if (options.requireAcceptanceCriteria && artifact.acceptanceCriteria.length === 0) diagnostics.push(diag("error", "missing-required-acceptance-criteria", "Recipe/options require acceptance criteria", "$.acceptanceCriteria"));
  if (options.requireVerification && artifact.verification.length === 0) diagnostics.push(diag("error", "missing-required-verification", "Recipe/options require verification steps", "$.verification"));
  if (artifact.ambiguities.some(item => item.blocking) || artifact.openQuestions.some(item => item.blocking)) diagnostics.push(diag("blocking", "blocking-ambiguity", "Artifact contains blocking ambiguities or open questions", "$.ambiguities"));
  const maxBytes = options.targetMaxBytes;
  if (maxBytes && artifact.renderedPrompt.byteLength > maxBytes) diagnostics.push(diag("error", "target-byte-budget-exceeded", `Rendered prompt is ${artifact.renderedPrompt.byteLength} bytes, above target budget ${maxBytes}`, "$.renderedPrompt.byteLength"));
  const knownSources = new Set(options.contextSourceIds ?? []);
  if (knownSources.size > 0) {
    const omittedSources = new Set(options.omittedContextSourceIds ?? []);
    for (const claim of artifact.contextUsageClaims) {
      if (!knownSources.has(claim.sourceId)) diagnostics.push({ ...diag("warning", "missing-source-ref", `Context usage claim references unknown source '${claim.sourceId}'`, "$.contextUsageClaims"), sourceId: claim.sourceId });
      else if (omittedSources.has(claim.sourceId)) diagnostics.push({ ...diag("warning", "omitted-source-ref", `Context usage claim references omitted source '${claim.sourceId}'`, "$.contextUsageClaims"), sourceId: claim.sourceId });
    }
  }
  if (options.omittedContextSourceIds?.length) {
    diagnostics.push(diag("info", "context-source-omitted", `${options.omittedContextSourceIds.length} context source(s) were omitted due to budget, configuration, or empty content`, "$.context"));
  }
  if (!artifact.provenance.rawCaptureSha256) diagnostics.push(diag("warning", "provenance-gap", "Artifact provenance is missing the raw capture hash", "$.provenance.rawCaptureSha256"));
  if (!artifact.provenance.generationManifestSha256) diagnostics.push(diag("warning", "provenance-gap", "Artifact provenance is missing the generation manifest hash", "$.provenance.generationManifestSha256"));
  if (/workbench notes?|internal prompt workbench|compiler note/i.test(artifact.renderedPrompt.text)) diagnostics.push(diag("warning", "workbench-note-leakage", "Rendered prompt may contain Workbench-only notes", "$.renderedPrompt.text"));

  const status: LintStatus = diagnostics.some(item => item.severity === "blocking" || item.severity === "error") ? "fail" : diagnostics.some(item => item.severity === "warning") ? "warn" : "pass";
  const counts: Record<LintDiagnosticSeverity, number> = { info: 0, warning: 0, error: 0, blocking: 0 };
  for (const item of diagnostics) counts[item.severity] += 1;
  return { status, diagnostics, summary: { status, counts } };
}

export function promptArtifactHashInput(value: unknown): string {
  return stableHash(stableStringify(value));
}
