import type { PromptRecipe } from "@oneopane/shared/prompt";
import type { CaptureResult, ContextSource, CorrectionNote, ImproveOptions, ParsedImproveOutput, PromptTemplate, WorkbenchState } from "./types";
import { defaultContextSources } from "./context";
import { mergeOptions } from "./options";
import { recipeDefaultsToImproveOptions, recipeToPromptTemplate, templateToRecipe } from "./recipe-adapter";

let latestState: WorkbenchState | undefined;

function id(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function touch(state: WorkbenchState): WorkbenchState {
  state.updatedAt = Date.now();
  latestState = state;
  return state;
}

export function createWorkbenchState(params: {
  capture: CaptureResult;
  template: PromptTemplate;
  options?: Partial<ImproveOptions>;
  contextSources?: ContextSource[];
  currentDraft?: string;
}): WorkbenchState {
  const now = Date.now();
  const state: WorkbenchState = {
    id: id("pw"),
    rawCapture: params.capture.text,
    captureSource: params.capture.source,
    templateId: params.template.id,
    template: params.template,
    options: mergeOptions(params.template, params.options),
    contextSources: params.contextSources ?? defaultContextSources(),
    currentDraft: params.currentDraft,
    correctionNotes: [],
    createdAt: now,
    updatedAt: now,
  };
  latestState = state;
  return state;
}

export function createRecipeWorkbenchState(params: {
  capture: CaptureResult;
  recipe: PromptRecipe;
  template?: PromptTemplate;
  options?: Partial<ImproveOptions>;
  contextSources?: ContextSource[];
  currentDraft?: string;
}): WorkbenchState {
  const template = params.template ?? recipeToPromptTemplate(params.recipe);
  const recipeOptions = recipeDefaultsToImproveOptions(params.recipe.defaults);
  const now = Date.now();
  const state: WorkbenchState = {
    id: id("pw"),
    rawCapture: params.capture.text,
    captureSource: params.capture.source,
    templateId: template.id,
    template,
    recipeId: params.recipe.id,
    recipe: params.recipe,
    options: mergeOptions(template, { ...recipeOptions, ...(params.options ?? {}) }),
    contextSources: params.contextSources ?? defaultContextSources(),
    currentDraft: params.currentDraft,
    correctionNotes: [],
    createdAt: now,
    updatedAt: now,
  };
  latestState = state;
  return state;
}

export function getLatestWorkbenchState(): WorkbenchState | undefined {
  return latestState;
}

export function setLatestWorkbenchState(state: WorkbenchState | undefined): void {
  latestState = state;
}

export function updateDraft(state: WorkbenchState, draft: string, parsedOutput?: ParsedImproveOutput): WorkbenchState {
  state.currentDraft = draft;
  state.parsedOutput = parsedOutput;
  return touch(state);
}

export function addCorrectionNote(state: WorkbenchState, text: string): CorrectionNote {
  const note: CorrectionNote = { id: id("note"), text, createdAt: Date.now() };
  state.correctionNotes.push(note);
  touch(state);
  return note;
}

export function replaceCorrectionNotes(state: WorkbenchState, texts: string[]): WorkbenchState {
  state.correctionNotes = texts
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => ({ id: id("note"), text, createdAt: Date.now() }));
  return touch(state);
}

export function updateTemplate(state: WorkbenchState, template: PromptTemplate, optionOverrides?: Partial<ImproveOptions>): WorkbenchState {
  state.template = template;
  state.templateId = template.id;
  if (state.recipe) {
    const recipe = templateToRecipe(template);
    state.recipe = recipe;
    state.recipeId = recipe.id;
    state.recipeRender = undefined;
  }
  state.options = mergeOptions(template, optionOverrides);
  return touch(state);
}

export function updateRecipe(state: WorkbenchState, recipe: PromptRecipe, optionOverrides?: Partial<ImproveOptions>): WorkbenchState {
  state.recipe = recipe;
  state.recipeId = recipe.id;
  state.recipeRender = undefined;
  state.template = recipeToPromptTemplate(recipe);
  state.templateId = state.template.id;
  state.options = mergeOptions(state.template, { ...recipeDefaultsToImproveOptions(recipe.defaults), ...(optionOverrides ?? {}) });
  return touch(state);
}

export function updateOptions(state: WorkbenchState, options: Partial<ImproveOptions>): WorkbenchState {
  state.options = { ...state.options, ...options };
  return touch(state);
}

export function updateContextSources(state: WorkbenchState, contextSources: ContextSource[]): WorkbenchState {
  state.contextSources = contextSources;
  return touch(state);
}

export function updateRawCapture(state: WorkbenchState, rawCapture: string): WorkbenchState {
  state.rawCapture = rawCapture;
  return touch(state);
}
