import type { PromptRecipe, PromptRecipeRenderResult } from "@oneopane/shared/prompt";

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

export type ParsedImproveOutput = {
  improvedPrompt: string;
  workbenchNotes?: string;
  assumptions?: string;
  questions?: string;
  changeLog?: string;
  raw: string;
  sections: MarkdownSection[];
};

export type StructuredImproveOutput = {
  improvedPrompt: string;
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
  correctionNotes: CorrectionNote[];
  createdAt: number;
  updatedAt: number;
};

export type CompletionDebug = {
  stopReason?: string;
  errorMessage?: string;
  provider?: string;
  model?: string;
};

export type GenerationResult = {
  text: string;
  debug: CompletionDebug;
  status: "done" | "error" | "aborted";
  outputMode?: "structured-tool" | "text";
  structuredOutput?: StructuredImproveOutput;
  structuredOutputDiagnostics?: ImproveOutputDiagnostic[];
};
