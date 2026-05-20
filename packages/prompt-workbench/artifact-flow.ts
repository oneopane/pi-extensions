import {
  checkPromptTargetCompatibility,
  getPromptTargetProfile,
  lintPromptArtifact,
  promptArtifactHashInput,
  renderPromptArtifact,
  validatePromptArtifactDraft,
  type AcceptanceCriterion,
  type Ambiguity,
  type Assumption,
  type ContextUsageClaim,
  type DeliverableContract,
  type LintDiagnostic,
  type OpenQuestion,
  type PromptArtifact,
  type PromptArtifactDraft,
  type PromptRecipe,
  type PromptRecipeRenderResult,
  type PiLiveTargetSnapshot,
  type PromptTargetProfileId,
  type RenderedPromptView,
  type VerificationStep,
} from "@oneopane/shared/prompt";
import { parsePromptArtifactJsonTag, parseImproveOutputStrict } from "./parser";
import type { ContextBundle, ImproveOptions, ImproveOutputDiagnostic, StructuredImproveOutput, WorkbenchGenerationManifest } from "./types";

export type PromptArtifactExtractionResult = {
  draft?: PromptArtifactDraft;
  improvedPrompt?: string;
  outputChannel: "structuredOutputChannel" | "artifactJsonText" | "xmlImprovedPrompt" | "legacyRawManual";
  parserMode: "structured-artifact-draft" | "artifact-json-text" | "xml-improved-prompt" | "legacy-raw";
  fallbackReason?: string;
  diagnostics: ImproveOutputDiagnostic[];
};

export type NormalizePromptArtifactDraftInput = {
  draft: PromptArtifactDraft;
  rawCapture: string;
  rawModelOutput?: string;
  correctionNotes?: string[];
  recipe?: PromptRecipe;
  recipeRender?: PromptRecipeRenderResult;
  contextBundle?: ContextBundle;
  generationManifest?: WorkbenchGenerationManifest;
  targetProfileId?: PromptTargetProfileId;
  piLiveSnapshot?: PiLiveTargetSnapshot;
  options?: ImproveOptions;
  extraction: PromptArtifactExtractionResult;
};

function toImproveDiagnostic(diagnostic: LintDiagnostic): ImproveOutputDiagnostic {
  return {
    severity: diagnostic.severity === "warning" || diagnostic.severity === "info" ? "warning" : "error",
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  };
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map(item => item.trim()) : undefined;
}

function normalizeTextItems<T extends { id: string; text: string }>(items: unknown, prefix: string): T[] {
  if (!Array.isArray(items)) return [];
  const output: T[] = [];
  for (const item of items) {
    if (typeof item === "string" && item.trim()) output.push({ id: `${prefix}-${output.length + 1}`, text: item.trim() } as T);
    else if (item && typeof item === "object" && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      const itemText = text(record.text);
      if (!itemText) continue;
      output.push({ ...record, id: `${prefix}-${output.length + 1}`, text: itemText } as T);
    }
  }
  return output;
}

function normalizeQuestions(items: unknown): OpenQuestion[] {
  if (!Array.isArray(items)) return [];
  const output: OpenQuestion[] = [];
  for (const item of items) {
    if (typeof item === "string" && item.trim()) output.push({ id: `q-${output.length + 1}`, question: item.trim() });
    else if (item && typeof item === "object" && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      const question = text(record.question) ?? text(record.text);
      if (!question) continue;
      output.push({ id: `q-${output.length + 1}`, question, ...(typeof record.blocking === "boolean" ? { blocking: record.blocking } : {}) });
    }
  }
  return output;
}

function normalizeAmbiguities(items: unknown): Ambiguity[] {
  return normalizeTextItems<Ambiguity>(items, "amb").map(item => ({
    id: item.id,
    text: item.text,
    ...(typeof item.blocking === "boolean" ? { blocking: item.blocking } : {}),
    ...(Array.isArray(item.options) ? { options: item.options.filter((option): option is string => typeof option === "string") } : {}),
  }));
}

function normalizeDeliverable(draft: PromptArtifactDraft, recipe?: PromptRecipe): DeliverableContract | undefined {
  const value = draft.deliverable;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const kind = text(record.kind) ?? recipe?.deliverable?.kind ?? "prompt";
    return {
      kind,
      ...(text(record.format) ? { format: text(record.format) } : recipe?.deliverable?.format ? { format: recipe.deliverable.format } : {}),
      ...(text(record.description) ? { description: text(record.description) } : recipe?.deliverable?.description ? { description: recipe.deliverable.description } : {}),
      ...(stringArray(record.requiredSections) ? { requiredSections: stringArray(record.requiredSections) } : recipe?.deliverable?.requiredSections ? { requiredSections: recipe.deliverable.requiredSections } : {}),
      ...(stringArray(record.outputExpectations) ? { outputExpectations: stringArray(record.outputExpectations) } : recipe?.deliverable?.outputExpectations ? { outputExpectations: recipe.deliverable.outputExpectations } : {}),
    };
  }
  return recipe?.deliverable;
}

function normalizeContextClaims(value: unknown): ContextUsageClaim[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const sourceId = text(record.sourceId);
    const usedFor = stringArray(record.usedFor);
    if (!sourceId || !usedFor?.length) return [];
    return [{ sourceId, usedFor, ...(text(record.note) ? { note: text(record.note) } : {}) }];
  });
}

function synthesizeObjective(draft: PromptArtifactDraft, rawCapture: string, finalPrompt: string): string {
  return text(draft.intent?.objective) ?? text(draft.objective) ?? text(rawCapture.split(/\r?\n/).find(line => line.trim())) ?? text(finalPrompt.split(/\r?\n/).find(line => line.trim())) ?? "Prepare a downstream prompt from the captured notes.";
}

export function extractPromptArtifactDraft(params: { structuredOutput?: StructuredImproveOutput; rawText: string }): PromptArtifactExtractionResult {
  const diagnostics: ImproveOutputDiagnostic[] = [];
  const structuredDraft = params.structuredOutput?.artifactDraft ?? (params.structuredOutput?.improvedPrompt ? { schemaVersion: "prompt.artifactDraft.v1", finalPromptCandidate: params.structuredOutput.improvedPrompt, improvedPrompt: params.structuredOutput.improvedPrompt } : undefined);
  if (structuredDraft !== undefined) {
    if (!params.structuredOutput?.artifactDraft && params.structuredOutput?.improvedPrompt) diagnostics.push({ severity: "warning", code: "artifact-draft-synthesized", message: "Structured output omitted artifactDraft; synthesized a minimal draft from improvedPrompt." });
    const validation = validatePromptArtifactDraft(structuredDraft);
    diagnostics.push(...validation.diagnostics.map(toImproveDiagnostic));
    if (validation.ok && validation.sanitizedDraft) {
      return {
        draft: { ...validation.sanitizedDraft, finalPromptCandidate: validation.sanitizedDraft.finalPromptCandidate ?? params.structuredOutput?.improvedPrompt, improvedPrompt: validation.sanitizedDraft.improvedPrompt ?? params.structuredOutput?.improvedPrompt },
        improvedPrompt: params.structuredOutput?.improvedPrompt,
        outputChannel: "structuredOutputChannel",
        parserMode: "structured-artifact-draft",
        diagnostics,
      };
    }
    diagnostics.push({ severity: "warning", code: "structured-artifact-draft-invalid", message: "Structured artifactDraft was invalid; trying text fallbacks." });
  }

  const artifactJson = parsePromptArtifactJsonTag(params.rawText);
  diagnostics.push(...artifactJson.diagnostics);
  if (artifactJson.draft) {
    return {
      draft: artifactJson.draft,
      improvedPrompt: text(artifactJson.draft.improvedPrompt) ?? text(artifactJson.draft.finalPromptCandidate),
      outputChannel: "artifactJsonText",
      parserMode: "artifact-json-text",
      fallbackReason: structuredDraft ? "structured-artifact-draft-invalid" : "structured-artifact-draft-missing",
      diagnostics,
    };
  }

  const strict = parseImproveOutputStrict(params.rawText);
  diagnostics.push(...strict.diagnostics);
  if (strict.ok) {
    return {
      draft: { schemaVersion: "prompt.artifactDraft.v1", finalPromptCandidate: strict.output.improvedPrompt, improvedPrompt: strict.output.improvedPrompt, workbenchNotes: strict.output.workbenchNotes, assumptions: strict.output.assumptions ? [strict.output.assumptions] : undefined, openQuestions: strict.output.questions ? [strict.output.questions] : undefined, changeSummary: strict.output.changeLog },
      improvedPrompt: strict.output.improvedPrompt,
      outputChannel: "xmlImprovedPrompt",
      parserMode: "xml-improved-prompt",
      fallbackReason: structuredDraft ? "structured-artifact-draft-invalid" : "structured-artifact-draft-missing",
      diagnostics,
    };
  }

  diagnostics.push({ severity: "error", code: "raw-fallback-blocked", message: "Model output did not include structured artifactDraft, prompt_artifact_json, or strict improved_prompt fallback; raw fallback is blocked for normal generation." });
  return { outputChannel: "legacyRawManual", parserMode: "legacy-raw", fallbackReason: "no-valid-artifact-output", diagnostics };
}

export function normalizePromptArtifactDraft(input: NormalizePromptArtifactDraftInput): PromptArtifact {
  const validation = validatePromptArtifactDraft(input.draft);
  const draft = validation.sanitizedDraft ?? input.draft;
  const targetProfileId = input.targetProfileId ?? input.recipe?.target?.defaultProfile ?? "generic.prompt.v1";
  const targetProfile = getPromptTargetProfile(targetProfileId);
  const finalPrompt = text(draft.finalPromptCandidate) ?? text(draft.improvedPrompt) ?? input.extraction.improvedPrompt ?? "";
  const intent = {
    objective: synthesizeObjective(draft, input.rawCapture, finalPrompt),
    ...(text(draft.intent?.background) ?? text(draft.background) ? { background: text(draft.intent?.background) ?? text(draft.background) } : {}),
    ...(stringArray(draft.intent?.constraints) ?? stringArray(draft.constraints) ? { constraints: stringArray(draft.intent?.constraints) ?? stringArray(draft.constraints) } : {}),
    ...(stringArray(draft.intent?.scope) ?? stringArray(draft.scope) ? { scope: stringArray(draft.intent?.scope) ?? stringArray(draft.scope) } : {}),
    ...(stringArray(draft.intent?.nonGoals) ?? stringArray(draft.nonGoals) ? { nonGoals: stringArray(draft.intent?.nonGoals) ?? stringArray(draft.nonGoals) } : {}),
    ...(text(draft.intent?.audience) ?? text(draft.audience) ? { audience: text(draft.intent?.audience) ?? text(draft.audience) } : {}),
  };
  const artifactBase = {
    intent,
    deliverable: normalizeDeliverable(draft, input.recipe),
    acceptanceCriteria: normalizeTextItems<AcceptanceCriterion>(draft.acceptanceCriteria, "ac"),
    verification: normalizeTextItems<VerificationStep>(draft.verification, "verify"),
    assumptions: normalizeTextItems<Assumption>(draft.assumptions, "asm"),
    ambiguities: normalizeAmbiguities(draft.ambiguities),
    openQuestions: normalizeQuestions(draft.openQuestions),
    contextUsageClaims: normalizeContextClaims(draft.contextUsageClaims),
    ...(finalPrompt ? { finalPromptCandidate: finalPrompt } : {}),
  };
  const renderedPrompt: RenderedPromptView = renderPromptArtifact(artifactBase, targetProfileId);
  const provenance = {
    rawCaptureSha256: promptArtifactHashInput(input.rawCapture),
    ...(input.correctionNotes ? { correctionNotesSha256: promptArtifactHashInput(input.correctionNotes) } : {}),
    ...(input.recipe ? { recipeId: input.recipe.id } : {}),
    ...(input.recipeRender ? { recipeRenderManifestSha256: promptArtifactHashInput(input.recipeRender.manifest) } : {}),
    ...(input.contextBundle ? { contextBundleSha256: promptArtifactHashInput(input.contextBundle) } : {}),
    ...(input.generationManifest ? { generationManifestSha256: promptArtifactHashInput(input.generationManifest) } : {}),
    outputChannelUsed: input.extraction.outputChannel,
    parserMode: input.extraction.parserMode,
    targetProfileId,
  };
  const lintInput = {
    ...artifactBase,
    renderedPrompt,
    workbenchNotes: text(draft.workbenchNotes),
    provenance,
  };
  const lint = lintPromptArtifact(lintInput, {
    requireAcceptanceCriteria: input.options?.acceptanceCriteria === "required",
    requireVerification: input.options?.acceptanceCriteria === "required",
    targetMaxBytes: input.recipe?.target?.maxPromptBytes ?? targetProfile.maxPromptBytes,
    contextSourceIds: [...(input.contextBundle?.sources.map(source => source.id) ?? []), ...(input.contextBundle?.omittedSources.map(source => source.id) ?? [])],
    omittedContextSourceIds: input.contextBundle?.omittedSources.map(source => source.id),
  });
  const compatibility = checkPromptTargetCompatibility({
    artifact: { ...artifactBase, renderedPrompt, provenance },
    profile: targetProfile,
    profileId: targetProfileId,
    recipeCompatibleProfiles: input.recipe?.target?.compatibleProfiles,
    recipeMaxPromptBytes: input.recipe?.target?.maxPromptBytes,
    piLiveSnapshot: input.piLiveSnapshot,
  });
  const extractionDiagnostics: LintDiagnostic[] = input.extraction.diagnostics.map((diagnostic): LintDiagnostic => ({
    severity: diagnostic.severity === "warning" ? "warning" : "error",
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  }));
  const diagnostics: LintDiagnostic[] = [...validation.diagnostics, ...extractionDiagnostics, ...lint.diagnostics];
  return {
    schemaVersion: "prompt.artifact.v1",
    id: `prompt-artifact-${promptArtifactHashInput({ draft, provenance }).slice(0, 16)}`,
    sourceDraftSha256: promptArtifactHashInput(draft),
    ...artifactBase,
    ...(text(draft.workbenchNotes) ? { workbenchNotes: text(draft.workbenchNotes) } : {}),
    ...(text(draft.changeSummary) ? { changeSummary: text(draft.changeSummary) } : {}),
    renderedPrompt,
    finalPromptSha256: renderedPrompt.sha256,
    approvalState: "draft",
    lint,
    targetCompatibility: compatibility,
    diagnostics: [...diagnostics, ...compatibility.diagnostics],
    provenance,
  };
}
