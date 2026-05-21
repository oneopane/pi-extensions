import type { PiLiveTargetSnapshot, PromptArtifact, PromptArtifactDraft, PromptRecipe, PromptRecipeRenderResult, PromptTargetProfileId } from "@oneopane/shared/prompt";
import type { CompactPromptArtifactManifestEntry } from "./persistence";

export type CaptureSource = "command-args" | "selected-text" | "active-editor" | "modal-editor";

export type CaptureResult = {
  source: CaptureSource;
  text: string;
};

export type OutputStructure = "structured-sections" | "concise-paragraph" | "checklist" | "questions-only";
export type Verbosity = "concise" | "balanced" | "detailed";
export type Tone = "direct" | "collaborative" | "strict" | "neutral";
export type AssumptionsPolicy = "include" | "omit" | "only-if-needed";
export type QuestionsPolicy = "include-in-output" | "omit" | "max-3" | "max-5";
export type AcceptanceCriteriaPolicy = "none" | "add-if-useful" | "required";
export type ContextPolicy = "raw-only" | "raw-plus-session-tail" | "custom";
export type FinalPromptBehavior = "replace-editor" | "copy-only";

export type ImproveOptions = {
  outputStructure: OutputStructure;
  verbosity: Verbosity;
  tone: Tone;
  assumptionsPolicy: AssumptionsPolicy;
  questionsPolicy: QuestionsPolicy;
  acceptanceCriteria: AcceptanceCriteriaPolicy;
  contextPolicy: ContextPolicy;
  finalPromptBehavior: FinalPromptBehavior;
  preserveUserVoice: boolean;
  resolveContradictions: boolean;
  latestNoteWins: boolean;
};

export type ContextSource =
  | {
      id: string;
      type: "session-tail";
      enabled: boolean;
      maxMessages: number;
      maxChars: number;
      includeToolCalls: boolean;
    }
  | {
      id: string;
      type: "last-assistant-message";
      enabled: boolean;
      maxChars: number;
    }
  | {
      id: string;
      type: "manual-snippet";
      enabled: boolean;
      title: string;
      text: string;
    };

export type ContextTrustLabel = "untrusted" | "user-provided" | "session-derived";
export type ContextPrivacyClass = "normal" | "sensitive" | "unknown";

export type ContextSourceRecord = {
  id: string;
  type: ContextSource["type"];
  title: string;
  trust: ContextTrustLabel;
  priority: number;
  privacyClass: ContextPrivacyClass;
  text: string;
  sha256: string;
  originalChars: number;
  renderedChars: number;
  truncated: boolean;
  omitted: boolean;
  omitReason?: string;
};

export type ContextBundle = {
  schemaVersion: "prompt-workbench.contextBundle.v1";
  trust: "untrusted";
  totalBudgetChars: number;
  renderedChars: number;
  sources: ContextSourceRecord[];
  omittedSources: ContextSourceRecord[];
};

export type PromptTemplate = {
  id: string;
  label: string;
  description: string;
  defaultOptions: Partial<ImproveOptions>;
  selectionHints: string[];
  body: string;
  sourcePath: string;
};

export type CorrectionNote = {
  id: string;
  text: string;
  createdAt: number;
};

export type ArtifactExtractionInfo = {
  outputChannel: "structuredOutputChannel" | "artifactJsonText" | "xmlImprovedPrompt" | "legacyRawManual";
  parserMode: "structured-artifact-draft" | "artifact-json-text" | "xml-improved-prompt" | "legacy-raw";
  fallbackReason?: string;
  diagnostics: ImproveOutputDiagnostic[];
};

export type ParsedImproveOutput = {
  improvedPrompt: string;
  workbenchNotes?: string;
  assumptions?: string;
  questions?: string;
  changeLog?: string;
  raw: string;
  sections: MarkdownSection[];
  complianceDiagnostics?: ImproveOutputDiagnostic[];
  artifactDraft?: PromptArtifactDraft;
  artifact?: PromptArtifact;
  artifactExtraction?: ArtifactExtractionInfo;
};

export type StructuredImproveOutput = {
  improvedPrompt: string;
  artifactDraft?: PromptArtifactDraft;
  workbenchNotes?: string;
  assumptions?: string;
  questions?: string;
  changeLog?: string;
};

export type ImproveOutputDiagnostic = {
  severity: "warning" | "error";
  code: string;
  message: string;
  tag?: string;
  path?: string;
};

export type ImproveOutputParseResult =
  | { ok: true; output: ParsedImproveOutput; diagnostics: ImproveOutputDiagnostic[] }
  | { ok: false; raw: string; diagnostics: ImproveOutputDiagnostic[] };

export type MarkdownSection = {
  index: number;
  heading: string;
  level: number;
  startLine: number;
  endLine: number;
  text: string;
};

export type WorkbenchState = {
  id: string;
  rawCapture: string;
  captureSource: CaptureSource;
  templateId: string;
  template: PromptTemplate;
  recipeId?: string;
  recipe?: PromptRecipe;
  recipeRender?: PromptRecipeRenderResult;
  options: ImproveOptions;
  contextSources: ContextSource[];
  currentDraft?: string;
  parsedOutput?: ParsedImproveOutput;
  promptArtifact?: PromptArtifact;
  targetProfileId?: PromptTargetProfileId;
  piLiveTargetSnapshot?: PiLiveTargetSnapshot;
  contextBundle?: ContextBundle;
  generationManifest?: WorkbenchGenerationManifest;
  persistedArtifactManifest?: CompactPromptArtifactManifestEntry;
  correctionNotes: CorrectionNote[];
  createdAt: number;
  updatedAt: number;
};

export type CompletionDebug = {
  stopReason?: string;
  errorMessage?: string;
  provider?: string;
  model?: string;
  api?: string;
};

export type WorkbenchGenerationManifest = {
  schemaVersion: "prompt-workbench.generationManifest.v1";
  generatedAt: string;
  hashes: {
    internalPromptSha256: string;
    compilerSystemPromptSha256: string;
    rawCaptureSha256?: string;
    correctionNotesSha256?: string;
    optionsSha256?: string;
    contextBundleSha256?: string;
    modelOutputSha256?: string;
    outputSchemaSha256?: string;
  };
  model: {
    provider?: string;
    model?: string;
    api?: string;
  };
  stopReason?: string;
  outputChannel: {
    attempted: boolean;
    used: boolean;
    outputChannelUsed?: "structuredOutputChannel" | "artifactJsonText" | "xmlImprovedPrompt" | "legacyRawManual";
    providerToolChoiceMode?: string;
    captureMethod?: string;
    forcedToolChoiceMode?: string;
    adapterId?: string;
    adapterStrategy?: string;
    adapterConfidence?: string;
    toolCallsFound?: number;
    selectedToolCallIndex?: number;
    assistantTextFallbackAttempted?: boolean;
    assistantTextFallbackUsed?: boolean;
    synthesized?: boolean;
    sanitizedArtifactFields?: string[];
    structuredOutputWarnings?: string[];
  };
  fallbackReason?: string;
  parserMode?: string;
  diagnostics: ImproveOutputDiagnostic[];
  streamingPreview: {
    enabled: boolean;
    mode?: string;
  };
  compilerReasoningMode: string;
};

export type GenerationResult = {
  text: string;
  debug: CompletionDebug;
  status: "done" | "error" | "aborted";
  outputMode?: "structured-tool" | "text";
  structuredOutput?: StructuredImproveOutput;
  structuredOutputDiagnostics?: ImproveOutputDiagnostic[];
  manifest?: WorkbenchGenerationManifest;
};
