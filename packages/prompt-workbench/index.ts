import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { PROMPT_PRESET_COMMANDS, getTemplateIdForCommand } from "./command-map";
import { resolveCapture, resolveCorrectionNote } from "./capture";
import { defaultContextSources, renderContextXml } from "./context";
import { buildImprovementPrompt, buildRecipeImprovementPrompt } from "./prompt-builder";
import { loadPromptTemplates, requireTemplate } from "./template-loader";
import { loadPromptRecipes, type LoadedPromptRecipe } from "./recipe-loader";
import { buildRecipeCommandMap, registerRecipeCommands, type RecipeCommandEntry } from "./recipe-commands";
import { parseImproveOutput } from "./parser";
import { createWorkbenchState, createRecipeWorkbenchState, getLatestWorkbenchState, addCorrectionNote, updateDraft } from "./state";
import { generateImprovedPrompt } from "./model";
import { configureWorkbench } from "./ui/workbench-overlay";
import { generateAndShowPreviewInOverlay, showPreview } from "./ui/preview-overlay";
import { notifyError } from "./ui/common";

async function generateIntoState(ctx: ExtensionCommandContext, state: ReturnType<typeof createWorkbenchState>): Promise<void> {
  const contextSources = state.options.contextPolicy === "raw-plus-session-tail"
    ? [{ ...(state.contextSources.find((source) => source.type === "session-tail") ?? defaultContextSources()[0]!), enabled: true }]
    : state.contextSources;
  const contextXml = state.options.contextPolicy === "raw-only" ? "" : renderContextXml(ctx, contextSources);
  const prompt = state.recipe ? await buildRecipeImprovementPrompt(state, contextXml) : buildImprovementPrompt(state, contextXml);
  if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", `Generating ${state.template.label}…`);
  try {
    const result = await generateImprovedPrompt({ ctx, prompt });
    if (result.status === "error") throw new Error(result.debug.errorMessage ?? result.text);
    const parsed = parseImproveOutput(result.text);
    updateDraft(state, parsed.improvedPrompt, parsed);
  } finally {
    if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", undefined);
  }
}

async function generateAndPreview(pi: ExtensionAPI, ctx: ExtensionCommandContext, state: ReturnType<typeof createWorkbenchState>, templates?: Awaited<ReturnType<typeof loadPromptTemplates>>): Promise<void> {
  for (let attempts = 0; attempts < 20; attempts++) {
    if (!ctx.hasUI) {
      await generateIntoState(ctx, state);
      pi.sendMessage(
        {
          customType: "prompt-workbench",
          content: state.currentDraft ?? state.parsedOutput?.improvedPrompt ?? "",
          display: true,
          details: { templateId: state.templateId, recipeId: state.recipeId, captureSource: state.captureSource, options: state.options },
        },
        { triggerTurn: false },
      );
      return;
    }

    const action = typeof ctx.ui.custom === "function"
      ? await generateAndShowPreviewInOverlay(ctx, state, () => generateIntoState(ctx, state), templates)
      : await (async () => {
        await generateIntoState(ctx, state);
        return showPreview(ctx, state, templates);
      })();
    if (action === "accepted" || action === "cancelled") return;
    // regenerate/correction both loop after state mutation.
  }
  if (ctx.hasUI) ctx.ui.notify("Stopped after too many regeneration attempts.", "warning");
}

async function runPresetCommand(pi: ExtensionAPI, commandName: string, args: string, ctx: ExtensionCommandContext, presetRecipe?: LoadedPromptRecipe): Promise<void> {
  await ctx.waitForIdle();
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify(`Usage: /${commandName} <rough notes> or put rough notes in the editor first.`, "warning");
    return;
  }

  const templates = await loadPromptTemplates(ctx.cwd);
  if (presetRecipe && commandName !== "prompt:improve") {
    const state = createRecipeWorkbenchState({ capture, recipe: presetRecipe.recipe });
    await generateAndPreview(pi, ctx, state, templates);
    return;
  }

  const template = requireTemplate(templates, getTemplateIdForCommand(commandName) ?? "coding-agent-request");
  const state = createWorkbenchState({ capture, template });
  if (commandName === "prompt:improve") {
    const action = await configureWorkbench(ctx, state, templates, {
      title: "/prompt:improve · Improve prompt",
      intro: "Review the captured prompt, then press Enter to generate an improved coding-agent prompt. This screen is preset for /prompt:improve; use the single-key actions to tweak inputs before generation.",
      generateLabel: "generate improved prompt",
    });
    if (action === "cancel") return;
  }
  await generateAndPreview(pi, ctx, state, templates);
}

async function runWorkbench(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const templates = await loadPromptTemplates(ctx.cwd);
  const template = requireTemplate(templates, "coding-agent-request");
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify("Usage: /prompt:workbench <rough notes> or put rough notes in the editor first.", "warning");
    return;
  }
  const state = createWorkbenchState({ capture, template });
  const action = await configureWorkbench(ctx, state, templates);
  if (action === "cancel") return;
  await generateAndPreview(pi, ctx, state, templates);
}

async function runRefine(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const note = await resolveCorrectionNote(args, ctx);
  if (!note) {
    if (ctx.hasUI) ctx.ui.notify("Usage: /prompt:refine <correction note>", "warning");
    return;
  }

  let state = getLatestWorkbenchState();
  if (!state) {
    const templates = await loadPromptTemplates(ctx.cwd);
    const template = requireTemplate(templates, "coding-agent-request");
    const capture = await resolveCapture("", ctx, "Current draft or raw capture");
    if (!capture) {
      if (ctx.hasUI) ctx.ui.notify("No previous prompt workbench state and no editor text to refine.", "warning");
      return;
    }
    state = createWorkbenchState({ capture, template, currentDraft: capture.text });
  }

  const templates = await loadPromptTemplates(ctx.cwd);
  addCorrectionNote(state, note);
  await generateAndPreview(pi, ctx, state, templates);
}

async function runRecipeCommand(pi: ExtensionAPI, commandName: string, loadedRecipe: LoadedPromptRecipe, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify(`Usage: /${commandName} <rough notes> or put rough notes in the editor first.`, "warning");
    return;
  }

  const templates = await loadPromptTemplates(ctx.cwd);
  const state = createRecipeWorkbenchState({ capture, recipe: loadedRecipe.recipe });
  await generateAndPreview(pi, ctx, state, templates);
}

function presetDescription(commandName: string, recipeEntry?: RecipeCommandEntry): string {
  if (commandName === "prompt:improve") return "Improve rough notes into a strong prompt";
  return recipeEntry?.description ?? `Improve rough notes using the ${getTemplateIdForCommand(commandName)} template`;
}

export default async function promptWorkbenchExtension(pi: ExtensionAPI) {
  const recipes = await loadPromptRecipes(process.cwd());
  const recipeEntriesByCommand = new Map(buildRecipeCommandMap(recipes).entries.map(entry => [entry.commandName, entry]));

  for (const commandName of PROMPT_PRESET_COMMANDS) {
    const presetRecipeEntry = recipeEntriesByCommand.get(commandName);
    pi.registerCommand(commandName, {
      description: presetDescription(commandName, presetRecipeEntry),
      handler: async (args, ctx) => {
        try {
          await runPresetCommand(pi, commandName, args, ctx, presetRecipeEntry?.loaded);
        } catch (err) {
          notifyError(ctx, err, `/${commandName} failed`);
        }
      },
    });
  }

  pi.registerCommand("prompt:workbench", {
    description: "Open the prompt workbench before generating",
    handler: async (args, ctx) => {
      try {
        await runWorkbench(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:workbench failed");
      }
    },
  });

  pi.registerCommand("prompt:refine", {
    description: "Add a latest-wins correction note and regenerate the current prompt workbench draft",
    handler: async (args, ctx) => {
      try {
        await runRefine(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:refine failed");
      }
    },
  });

  registerRecipeCommands(
    pi,
    recipes,
    (entry) => async (args, ctx) => {
      try {
        await runRecipeCommand(pi, entry.commandName, entry.loaded, args, ctx);
      } catch (err) {
        notifyError(ctx, err, `/${entry.commandName} failed`);
      }
    },
    { occupiedCommands: PROMPT_PRESET_COMMANDS },
  );
}
