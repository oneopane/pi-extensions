import type { ImproveOptions, PromptTemplate } from "./types";

export const DEFAULT_IMPROVE_OPTIONS: ImproveOptions = {
  outputStructure: "structured-sections",
  verbosity: "balanced",
  tone: "direct",
  assumptionsPolicy: "only-if-needed",
  questionsPolicy: "include-in-output",
  acceptanceCriteria: "add-if-useful",
  contextPolicy: "raw-plus-session-tail",
  finalPromptBehavior: "replace-editor",
  preserveUserVoice: false,
  resolveContradictions: true,
  latestNoteWins: true,
};

export function mergeOptions(template?: PromptTemplate, overrides?: Partial<ImproveOptions>): ImproveOptions {
  return {
    ...DEFAULT_IMPROVE_OPTIONS,
    ...(template?.defaultOptions ?? {}),
    ...(overrides ?? {}),
  };
}

export function renderOptionsSummary(options: ImproveOptions): string {
  return [
    `structure=${options.outputStructure}`,
    `verbosity=${options.verbosity}`,
    `tone=${options.tone}`,
    `assumptions=${options.assumptionsPolicy}`,
    `questions=${options.questionsPolicy}`,
    `acceptance=${options.acceptanceCriteria}`,
    `context=${options.contextPolicy}`,
    `final=${options.finalPromptBehavior}`,
    `preserveVoice=${options.preserveUserVoice ? "yes" : "no"}`,
    `resolveContradictions=${options.resolveContradictions ? "yes" : "no"}`,
    `latestNoteWins=${options.latestNoteWins ? "yes" : "no"}`,
  ].join(" • ");
}

export function renderOptionsBlock(options: ImproveOptions): string {
  return Object.entries(options)
    .map(([key, value]) => `- ${key}: ${value}`)
    .join("\n");
}
