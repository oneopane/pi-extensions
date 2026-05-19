import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { resolveCapture, resolveCorrectionNote } from "./capture";
import { defaultContextSources, renderContextXml } from "./context";
import { GENERIC_PROMPT_IMPROVEMENT_RECIPE } from "./core-recipes";
import { buildImprovementPrompt, buildRecipeImprovementPrompt } from "./prompt-builder";
import { loadPromptRecipes, type LoadedPromptRecipe } from "./recipe-loader";
import { registerRecipeCommands } from "./recipe-commands";
import type { CaptureResult, PromptTemplate } from "./types";
import { extractStreamingImprovedPromptPreview, parsedImproveOutputFromStructuredOutput, parseImproveOutputStrict } from "./parser";
import { createRecipeWorkbenchState, getLatestWorkbenchState, addCorrectionNote, updateDraft } from "./state";
import { generateImprovedPrompt } from "./model";
import { configureWorkbench } from "./ui/workbench-overlay";
import { generateAndShowPreviewInOverlay, showPreview } from "./ui/preview-overlay";
import { notifyError } from "./ui/common";

const EMPTY_TEMPLATES = new Map<string, PromptTemplate>();

async function generateIntoState(ctx: ExtensionCommandContext, state: ReturnType<typeof createRecipeWorkbenchState>, onStreamUpdate?: () => void): Promise<void> {
  const contextSources = state.options.contextPolicy === "raw-plus-session-tail"
    ? [{ ...(state.contextSources.find((source) => source.type === "session-tail") ?? defaultContextSources()[0]!), enabled: true }]
    : state.contextSources;
  const contextXml = state.options.contextPolicy === "raw-only" ? "" : renderContextXml(ctx, contextSources);
  const prompt = state.recipe ? await buildRecipeImprovementPrompt(state, contextXml) : buildImprovementPrompt(state, contextXml);
  if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", `Generating ${state.template.label}…`);
  updateDraft(state, "");
  onStreamUpdate?.();
  try {
    const result = await generateImprovedPrompt({
      ctx,
      prompt,
      onUpdate: (partialText) => {
        const preview = extractStreamingImprovedPromptPreview(partialText);
        updateDraft(state, preview);
        onStreamUpdate?.();
      },
    });
    if (result.status === "error") throw new Error(result.debug.errorMessage ?? result.text);
    const parsedResult = result.structuredOutput
      ? { ok: true as const, output: parsedImproveOutputFromStructuredOutput(result.structuredOutput, result.text), diagnostics: result.structuredOutputDiagnostics ?? [] }
      : parseImproveOutputStrict(result.text);
    if (!parsedResult.ok) {
      const details = parsedResult.diagnostics.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
      throw new Error(details || "Model output did not match the Prompt Workbench output contract.");
    }
    if (ctx.hasUI) {
      const warning = parsedResult.diagnostics.find(diagnostic => diagnostic.severity === "warning");
      if (warning) ctx.ui.notify(`Prompt output warning: ${warning.message}`, "warning");
    }
    updateDraft(state, parsedResult.output.improvedPrompt, parsedResult.output);
  } finally {
    if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", undefined);
  }
}

async function generateAndPreview(pi: ExtensionAPI, ctx: ExtensionCommandContext, state: ReturnType<typeof createRecipeWorkbenchState>): Promise<void> {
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
      ? await generateAndShowPreviewInOverlay(ctx, state, (onStreamUpdate) => generateIntoState(ctx, state, onStreamUpdate))
      : await (async () => {
        await generateIntoState(ctx, state);
        return showPreview(ctx, state);
      })();
    if (action === "accepted" || action === "cancelled") return;
    // regenerate/correction both loop after state mutation.
  }
  if (ctx.hasUI) ctx.ui.notify("Stopped after too many regeneration attempts.", "warning");
}

function createGenericWorkbenchState(capture: CaptureResult) {
  return createRecipeWorkbenchState({ capture, recipe: GENERIC_PROMPT_IMPROVEMENT_RECIPE });
}

async function runImprove(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify("Usage: /prompt:improve <rough notes> or put rough notes in the editor first.", "warning");
    return;
  }
  const state = createGenericWorkbenchState(capture);
  const action = await configureWorkbench(ctx, state, EMPTY_TEMPLATES, {
    title: "/prompt:improve · Improve prompt",
    intro: "Review the captured prompt, then press Enter to generate an improved prompt. Use the single-key actions to tweak inputs before generation.",
    generateLabel: "generate improved prompt",
  });
  if (action === "cancel") return;
  await generateAndPreview(pi, ctx, state);
}

async function runWorkbench(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify("Usage: /prompt:workbench <rough notes> or put rough notes in the editor first.", "warning");
    return;
  }
  const state = createGenericWorkbenchState(capture);
  const action = await configureWorkbench(ctx, state, EMPTY_TEMPLATES);
  if (action === "cancel") return;
  await generateAndPreview(pi, ctx, state);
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
    const capture = await resolveCapture("", ctx, "Current draft or raw capture");
    if (!capture) {
      if (ctx.hasUI) ctx.ui.notify("No previous prompt workbench state and no editor text to refine.", "warning");
      return;
    }
    state = createRecipeWorkbenchState({ capture, recipe: GENERIC_PROMPT_IMPROVEMENT_RECIPE, currentDraft: capture.text });
  }

  addCorrectionNote(state, note);
  await generateAndPreview(pi, ctx, state);
}

async function runRecipeCommand(pi: ExtensionAPI, commandName: string, loadedRecipe: LoadedPromptRecipe, args: string, ctx: ExtensionCommandContext): Promise<void> {
  await ctx.waitForIdle();
  const capture = await resolveCapture(args, ctx);
  if (!capture) {
    if (ctx.hasUI) ctx.ui.notify(`Usage: /${commandName} <rough notes> or put rough notes in the editor first.`, "warning");
    return;
  }

  const state = createRecipeWorkbenchState({ capture, recipe: loadedRecipe.recipe });
  await generateAndPreview(pi, ctx, state);
}

export default async function promptWorkbenchExtension(pi: ExtensionAPI) {
  const recipes = await loadPromptRecipes(process.cwd());

  pi.registerCommand("prompt:improve", {
    description: "Improve rough notes into a strong prompt",
    handler: async (args, ctx) => {
      try {
        await runImprove(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:improve failed");
      }
    },
  });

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
  );
}
