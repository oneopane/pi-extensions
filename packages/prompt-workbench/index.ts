import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { resolveCapture, resolveCorrectionNote } from "./capture";
import { buildContextBundle, defaultContextSources, renderContextBundleXml } from "./context";
import { GENERIC_PROMPT_IMPROVEMENT_RECIPE } from "./core-recipes";
import { extractPromptArtifactDraft, normalizePromptArtifactDraft } from "./artifact-flow";
import { buildImprovementPrompt, buildRecipeImprovementPrompt } from "./prompt-builder";
import { loadPromptRecipes, type LoadedPromptRecipe } from "./recipe-loader";
import { registerRecipeCommands } from "./recipe-commands";
import type { CaptureResult, PromptTemplate } from "./types";
import { extractStreamingImprovedPromptPreview, parsedImproveOutputFromStructuredOutput, parseImproveOutputStrict } from "./parser";
import { checkImproveOutputCompliance, validateCompilerPromptPreflight } from "./validation";
import { createRecipeWorkbenchState, getLatestWorkbenchState, addCorrectionNote, updateDraft } from "./state";
import { generateImprovedPrompt } from "./model";
import { createPromptWorkbenchFeedback, persistPromptWorkbenchFeedback, type PromptWorkbenchOutcome } from "./feedback";
import { createPreparedPromptHandoffEnvelope, exportPromptArtifactJson, persistCompactPromptArtifactEntry, rehydratePromptWorkbenchFromActiveBranch, writePromptWorkbenchExport, type PromptWorkbenchExportFormat } from "./persistence";
import { applyRefinementPatch, buildRefinementPatchPrompt, extractRefinementPatchFromText } from "./refinement-patch";
import { getPromptWorkbenchArgumentCompletions, showRecipesDoctor } from "./recipes-command";
import { capturePiLiveTargetSnapshot } from "./target-snapshot";
import { configureWorkbench } from "./ui/workbench-overlay";
import { generateAndShowPreviewInOverlay, showPreview } from "./ui/preview-overlay";
import { notifyError } from "./ui/common";

const EMPTY_TEMPLATES = new Map<string, PromptTemplate>();
const INTERNAL_SANITIZATION_DIAGNOSTIC_CODES = new Set(["artifact-field-dropped", "artifact-item-dropped"]);

function isUserVisibleDiagnostic(diagnostic: { code: string }): boolean {
  return !INTERNAL_SANITIZATION_DIAGNOSTIC_CODES.has(diagnostic.code);
}

async function generateIntoState(pi: ExtensionAPI, ctx: ExtensionCommandContext, state: ReturnType<typeof createRecipeWorkbenchState>, onStreamUpdate?: () => void): Promise<void> {
  const contextSources = state.options.contextPolicy === "raw-plus-session-tail"
    ? [{ ...(state.contextSources.find((source) => source.type === "session-tail") ?? defaultContextSources()[0]!), enabled: true }]
    : state.contextSources;
  const contextBundle = state.options.contextPolicy === "raw-only" ? undefined : buildContextBundle(ctx, contextSources);
  state.contextBundle = contextBundle;
  state.targetProfileId = state.recipe?.target?.defaultProfile ?? state.targetProfileId ?? "generic.prompt.v1";
  state.piLiveTargetSnapshot = state.targetProfileId === "pi.prompt.v1" ? capturePiLiveTargetSnapshot(ctx) : undefined;
  const contextXml = contextBundle ? renderContextBundleXml(contextBundle) : "";
  const prompt = state.recipe ? await buildRecipeImprovementPrompt(state, contextXml) : buildImprovementPrompt(state, contextXml);
  const preflightDiagnostics = validateCompilerPromptPreflight(prompt, {
    hasRecipe: Boolean(state.recipe),
    recipeRenderHash: state.recipeRender?.manifest.outputSha256,
    refining: Boolean(state.currentDraft?.trim()),
    hasContext: Boolean(contextXml),
    usesStructuredOutputTool: true,
  });
  const preflightErrors = preflightDiagnostics.filter(diagnostic => diagnostic.severity === "error");
  if (preflightErrors.length > 0) {
    throw new Error(`Compiler prompt preflight failed:\n${preflightErrors.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n")}`);
  }
  if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", `Generating ${state.template.label}…`);
  updateDraft(state, "");
  onStreamUpdate?.();
  try {
    const result = await generateImprovedPrompt({
      ctx,
      prompt,
      manifestInputs: {
        rawCapture: state.rawCapture,
        correctionNotes: state.correctionNotes.map(note => note.text),
        options: state.options,
        contextBundle,
      },
      onUpdate: (partialText) => {
        const preview = extractStreamingImprovedPromptPreview(partialText);
        updateDraft(state, preview);
        onStreamUpdate?.();
      },
    });
    if (result.manifest) state.generationManifest = result.manifest;
    if (result.status === "error") throw new Error(result.debug.errorMessage ?? result.text);
    const artifactExtraction = extractPromptArtifactDraft({ structuredOutput: result.structuredOutput, rawText: result.text });
    const parsedResult = result.structuredOutput
      ? { ok: true as const, output: parsedImproveOutputFromStructuredOutput(result.structuredOutput, result.text), diagnostics: [...(result.structuredOutputDiagnostics ?? []), ...artifactExtraction.diagnostics] }
      : parseImproveOutputStrict(result.text);
    if (!parsedResult.ok || !artifactExtraction.draft) {
      const diagnostics = [...parsedResult.diagnostics, ...artifactExtraction.diagnostics];
      const details = diagnostics.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
      throw new Error(details || "Model output did not match the Prompt Workbench artifact output contract.");
    }
    parsedResult.output.artifactDraft = artifactExtraction.draft;
    parsedResult.output.artifactExtraction = artifactExtraction;
    const artifact = normalizePromptArtifactDraft({
      draft: artifactExtraction.draft,
      rawCapture: state.rawCapture,
      rawModelOutput: result.text,
      correctionNotes: state.correctionNotes.map(note => note.text),
      recipe: state.recipe,
      recipeRender: state.recipeRender,
      contextBundle,
      generationManifest: result.manifest,
      targetProfileId: state.targetProfileId,
      piLiveSnapshot: state.piLiveTargetSnapshot,
      options: state.options,
      extraction: artifactExtraction,
    });
    parsedResult.output.artifact = artifact;
    state.promptArtifact = artifact;
    await persistCompactPromptArtifactEntry(pi, state);
    parsedResult.output.improvedPrompt = artifact.renderedPrompt.text;
    const complianceDiagnostics = checkImproveOutputCompliance(result.text, parsedResult.output);
    parsedResult.output.complianceDiagnostics = complianceDiagnostics;
    if (result.manifest) {
      result.manifest.outputChannel.outputChannelUsed = artifactExtraction.outputChannel;
      result.manifest.parserMode = artifactExtraction.parserMode;
      result.manifest.fallbackReason = artifactExtraction.fallbackReason ?? result.manifest.fallbackReason;
      result.manifest.diagnostics = [...result.manifest.diagnostics, ...parsedResult.diagnostics, ...complianceDiagnostics];
      state.generationManifest = result.manifest;
    }
    if (ctx.hasUI) {
      const warning = [...parsedResult.diagnostics, ...complianceDiagnostics, ...artifact.lint.diagnostics.map(diagnostic => ({ severity: diagnostic.severity === "warning" || diagnostic.severity === "info" ? "warning" as const : "error" as const, code: diagnostic.code, message: diagnostic.message }))]
        .filter(isUserVisibleDiagnostic)
        .find(diagnostic => diagnostic.severity === "warning");
      if (warning) ctx.ui.notify(`Prompt output warning: ${warning.message}`, "warning");
    }
    updateDraft(state, artifact.renderedPrompt.text, parsedResult.output);
  } finally {
    if (ctx.hasUI) ctx.ui.setStatus?.("prompt-workbench", undefined);
  }
}

async function generateAndPreview(pi: ExtensionAPI, ctx: ExtensionCommandContext, state: ReturnType<typeof createRecipeWorkbenchState>): Promise<void> {
  await rehydratePromptWorkbenchFromActiveBranch(pi, state);
  for (let attempts = 0; attempts < 20; attempts++) {
    if (!ctx.hasUI) {
      await generateIntoState(pi, ctx, state);
      pi.sendMessage(
        {
          customType: "prompt-workbench",
          content: `Prepared prompt artifact ${state.promptArtifact?.id ?? "(none)"}; lint=${state.promptArtifact?.lint.status ?? "unknown"}; target=${state.promptArtifact?.targetCompatibility.targetProfileId ?? "unknown"}. Use /prompt:export for explicit full artifact export.`,
          display: true,
          details: { templateId: state.templateId, recipeId: state.recipeId, captureSource: state.captureSource, options: state.options, artifactId: state.promptArtifact?.id, finalPromptSha256: state.promptArtifact?.finalPromptSha256, lintStatus: state.promptArtifact?.lint.status, outputChannel: state.parsedOutput?.artifactExtraction?.outputChannel },
        },
        { triggerTurn: false },
      );
      return;
    }

    const action = typeof ctx.ui.custom === "function"
      ? await generateAndShowPreviewInOverlay(ctx, state, (onStreamUpdate) => generateIntoState(pi, ctx, state, onStreamUpdate))
      : await (async () => {
        await generateIntoState(pi, ctx, state);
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
  const patchMode = /^\s*--patch\b/.test(args);
  const note = await resolveCorrectionNote(args.replace(/^\s*--patch\b/, ""), ctx);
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
  if (patchMode && state.promptArtifact) {
    const result = await generateImprovedPrompt({
      ctx,
      prompt: buildRefinementPatchPrompt(state.promptArtifact, note),
      useStructuredOutputTool: false,
      manifestInputs: { rawCapture: state.rawCapture, correctionNotes: state.correctionNotes.map(item => item.text), options: state.options, contextBundle: state.contextBundle },
    });
    const patch = extractRefinementPatchFromText(result.text);
    if (!patch) {
      if (ctx.hasUI) ctx.ui.notify("Patch refinement did not return a valid refinement_patch_json block; falling back to whole-artifact regeneration.", "warning");
    } else {
      const applied = applyRefinementPatch(state, patch);
      if (applied.ok) {
        await persistCompactPromptArtifactEntry(pi, state);
        await showPreview(ctx, state);
        return;
      }
      if (ctx.hasUI) ctx.ui.notify(`Patch refinement failed validation: ${applied.diagnostics.map(diagnostic => diagnostic.message).join("; ")}`, "warning");
    }
  }
  await generateAndPreview(pi, ctx, state);
}

function splitCommandArgs(args: string): string[] {
  return args.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(part => part.replace(/^(["'])(.*)\1$/, "$2")) ?? [];
}

function readFlagValue(parts: string[], names: string[]): string | undefined {
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    for (const name of names) {
      if (part === name) return parts[index + 1];
      if (part.startsWith(`${name}=`)) return part.slice(name.length + 1);
    }
  }
  return undefined;
}

function parseExportArgs(args: string): { format: PromptWorkbenchExportFormat; outputPath?: string; includeRawCapture: boolean; includeContextExcerpts: boolean } {
  const parts = splitCommandArgs(args);
  const formatValue = readFlagValue(parts, ["--format", "-f"]);
  const format: PromptWorkbenchExportFormat = formatValue === "handoff-envelope-json" || parts.includes("handoff-envelope-json") || parts.includes("handoff")
    ? "handoff-envelope-json"
    : "artifact-json";
  return {
    format,
    outputPath: readFlagValue(parts, ["--output", "--out", "--file", "-o"]) ?? readFlagValue(parts, ["--output-dir", "--dir"]),
    includeRawCapture: parts.includes("--include-raw-capture"),
    includeContextExcerpts: parts.includes("--include-context-excerpts"),
  };
}

async function runExport(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  const state = getLatestWorkbenchState();
  if (!state?.promptArtifact) {
    if (ctx.hasUI) ctx.ui.notify("No prompt artifact is available to export.", "warning");
    return;
  }
  const parsed = parseExportArgs(args);
  const payload = parsed.format === "handoff-envelope-json"
    ? JSON.stringify(createPreparedPromptHandoffEnvelope(state.promptArtifact), null, 2)
    : exportPromptArtifactJson(state.promptArtifact, { includeRawCapture: parsed.includeRawCapture, includeContextExcerpts: parsed.includeContextExcerpts, rawCapture: state.rawCapture, contextBundle: state.contextBundle });
  let writtenPath: string | undefined;
  if (parsed.outputPath) {
    writtenPath = await writePromptWorkbenchExport(parsed.outputPath, payload, { artifact: state.promptArtifact, format: parsed.format });
  }
  await pi.sendMessage({ customType: "prompt-workbench:export", content: writtenPath ? `Exported ${parsed.format} to ${writtenPath}` : payload, display: true, details: { format: parsed.format, artifactId: state.promptArtifact.id, executionAllowed: false, outputPath: writtenPath, includeRawCapture: parsed.includeRawCapture, includeContextExcerpts: parsed.includeContextExcerpts } }, { triggerTurn: false });
}

async function runRecipes(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext, recipes: Awaited<ReturnType<typeof loadPromptRecipes>>): Promise<void> {
  await showRecipesDoctor(pi, args, ctx, recipes);
}

async function runFeedback(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  const state = getLatestWorkbenchState();
  if (!state) {
    if (ctx.hasUI) ctx.ui.notify("No prompt workbench state is available for feedback.", "warning");
    return;
  }
  const outcome = (args.match(/accepted|rejected|manual-edited|downstream-success|downstream-failure/)?.[0] ?? "accepted") as PromptWorkbenchOutcome;
  const includeNotes = /--include-notes/.test(args);
  const record = createPromptWorkbenchFeedback(state, { outcome, manuallyEdited: outcome === "manual-edited", privacyMode: includeNotes ? "include-notes" : "metadata-only", downstreamNotes: includeNotes ? args : undefined });
  await persistPromptWorkbenchFeedback(pi, record);
  if (ctx.hasUI) ctx.ui.notify(`Recorded Prompt Workbench feedback: ${outcome}`, "info");
  else await pi.sendMessage({ customType: "prompt-workbench:feedback", content: `Recorded Prompt Workbench feedback: ${outcome}`, display: true, details: record }, { triggerTurn: false });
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
    description: "Add a latest-wins correction note and regenerate the current prompt workbench draft; use --patch for artifact patch refinement",
    getArgumentCompletions: (prefix: string) => getPromptWorkbenchArgumentCompletions(prefix, recipes),
    handler: async (args, ctx) => {
      try {
        await runRefine(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:refine failed");
      }
    },
  });

  pi.registerCommand("prompt:recipes", {
    description: "Show Prompt Workbench recipe search dirs, loaded recipes, diagnostics, provenance, command collisions, and target profiles",
    getArgumentCompletions: (prefix: string) => getPromptWorkbenchArgumentCompletions(prefix, recipes),
    handler: async (args, ctx) => {
      try {
        await runRecipes(pi, args, ctx, recipes);
      } catch (err) {
        notifyError(ctx, err, "/prompt:recipes failed");
      }
    },
  });

  pi.registerCommand("prompt:export", {
    description: "Export the latest prompt artifact JSON or inert handoff envelope",
    getArgumentCompletions: (prefix: string) => getPromptWorkbenchArgumentCompletions(prefix, recipes),
    handler: async (args, ctx) => {
      try {
        await runExport(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:export failed");
      }
    },
  });

  pi.registerCommand("prompt:feedback", {
    description: "Record optional Prompt Workbench outcome feedback as compact metadata",
    getArgumentCompletions: (prefix: string) => getPromptWorkbenchArgumentCompletions(prefix, recipes),
    handler: async (args, ctx) => {
      try {
        await runFeedback(pi, args, ctx);
      } catch (err) {
        notifyError(ctx, err, "/prompt:feedback failed");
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
