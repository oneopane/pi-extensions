import type { Json, PromptRecipe } from "@oneopane/shared/prompt";
import type {
  AcceptanceCriteriaPolicy,
  AssumptionsPolicy,
  ContextPolicy,
  FinalPromptBehavior,
  ImproveOptions,
  OutputStructure,
  PromptTemplate,
  QuestionsPolicy,
  Tone,
  Verbosity,
} from "./types";

const IMPROVE_OPTION_VALUES: { [K in keyof ImproveOptions]: readonly ImproveOptions[K][] } = {
  outputStructure: ["structured-sections", "concise-paragraph", "checklist", "questions-only"] satisfies readonly OutputStructure[],
  verbosity: ["concise", "balanced", "detailed"] satisfies readonly Verbosity[],
  tone: ["direct", "collaborative", "strict", "neutral"] satisfies readonly Tone[],
  assumptionsPolicy: ["include", "omit", "only-if-needed"] satisfies readonly AssumptionsPolicy[],
  questionsPolicy: ["include-in-output", "omit", "max-3", "max-5"] satisfies readonly QuestionsPolicy[],
  acceptanceCriteria: ["none", "add-if-useful", "required"] satisfies readonly AcceptanceCriteriaPolicy[],
  contextPolicy: ["raw-only", "raw-plus-session-tail", "custom"] satisfies readonly ContextPolicy[],
  finalPromptBehavior: ["replace-editor", "copy-only"] satisfies readonly FinalPromptBehavior[],
  preserveUserVoice: [true, false],
  resolveContradictions: [true, false],
  latestNoteWins: [true, false],
};

export function templateToRecipe(template: PromptTemplate): PromptRecipe {
  return {
    schemaVersion: "prompt.recipe.v1",
    assetType: "recipe",
    id: template.id,
    label: template.label,
    description: template.description,
    defaults: improveOptionsToJsonRecord(template.defaultOptions),
    improvementGuidance: template.body,
    selectionHints: [...template.selectionHints],
    metadata: {
      promptWorkbenchTemplateSourcePath: template.sourcePath,
    },
  };
}

export function recipeToPromptTemplate(recipe: PromptRecipe, sourcePath = `recipe:${recipe.id}`): PromptTemplate {
  const body = [recipe.improvementGuidance, recipe.downstreamResponseGuidance]
    .map(value => value?.trim())
    .filter(Boolean)
    .join("\n\n");

  return {
    id: recipe.id,
    label: recipe.label ?? recipe.id,
    description: recipe.description ?? "Prompt recipe",
    defaultOptions: recipeDefaultsToImproveOptions(recipe.defaults),
    selectionHints: recipe.selectionHints ?? recipe.tags ?? [],
    body,
    sourcePath,
  };
}

export function recipeDefaultsToImproveOptions(defaults: Record<string, Json> | undefined): Partial<ImproveOptions> {
  const options: Partial<ImproveOptions> = {};
  if (!defaults) return options;

  for (const [key, value] of Object.entries(defaults)) {
    if (!isImproveOptionKey(key)) continue;
    if (!isAllowedImproveOptionValue(key, value)) continue;
    setImproveOption(options, key, value);
  }

  return options;
}

export function improveOptionsToJsonRecord(options: Partial<ImproveOptions>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, value] of Object.entries(options) as Array<[keyof ImproveOptions, ImproveOptions[keyof ImproveOptions] | undefined]>) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function isImproveOptionKey(key: string): key is keyof ImproveOptions {
  return key in IMPROVE_OPTION_VALUES;
}

function isAllowedImproveOptionValue<K extends keyof ImproveOptions>(key: K, value: Json): value is ImproveOptions[K] {
  return IMPROVE_OPTION_VALUES[key].some(allowed => allowed === value);
}

function setImproveOption<K extends keyof ImproveOptions>(options: Partial<ImproveOptions>, key: K, value: ImproveOptions[K]): void {
  options[key] = value;
}
