import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PromptContextSourceInput } from "@oneopane/shared/prompt/context";
import { resolveCapture, resolveCorrectionNote } from "./capture";
import { buildContextBundle, defaultContextSources, renderContextBundleXml } from "./context";
import { GENERIC_PROMPT_IMPROVEMENT_RECIPE } from "./core-recipes";
import { extractPromptArtifactDraft, normalizePromptArtifactDraft } from "./artifact-flow";
import { buildImprovementPrompt, buildRecipeImprovementPrompt } from "./prompt-builder";
import { loadPromptRecipes, type LoadedPromptRecipe } from "./recipe-loader";
import { registerRecipeCommands } from "./recipe-commands";
import type { CaptureResult, PromptTemplate, WorkbenchState } from "./types";
import { extractStreamingImprovedPromptPreview, parsedImproveOutputFromStructuredOutput, parseImproveOutputStrict } from "./parser";
import { checkImproveOutputCompliance, validateCompilerPromptPreflight } from "./validation";
import { createRecipeWorkbenchState, getLatestWorkbenchState, addCorrectionNote, updateDraft } from "./state";
import { generateImprovedPrompt } from "./model";
import { createPromptWorkbenchFeedback, persistPromptWorkbenchFeedback, type PromptWorkbenchOutcome } from "./feedback";
import { createPreparedPromptHandoffEnvelope, exportPromptArtifactJson, persistCompactPromptArtifactEntry, rehydratePromptWorkbenchFromActiveBranch, writePromptWorkbenchExport, type PromptWorkbenchExportFormat } from "./persistence";
import { registerContextCommandCommands } from "./context-command-commands";
import { loadContextCommandSpecs } from "./context-command-loader";
import { runContextCommand } from "./context-command-runner";
import { resolveContextExportPath } from "./context-export-paths";
import { renderPiCommandMarkdown, renderPromptMarkdownArtifact } from "./context-export-renderer";
import { adaptWorkbenchStateToPromptContextSources, buildWorkbenchPromptContextBundle, createPromptContextFileServices, getPreparedPromptTextFromState } from "./context-export-sources";
import { PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE, PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION, validatePromptContextCommandExportSpec, type PromptContextCommandCollisionPolicy, type PromptContextExportFormat } from "./context-export-types";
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
  return readFlagValues(parts, names)[0];
}

function readFlagValues(parts: string[], names: string[]): string[] {
  const values: string[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    for (const name of names) {
      if (part === name && parts[index + 1] !== undefined) values.push(parts[index + 1]!);
      else if (part.startsWith(`${name}=`)) values.push(part.slice(name.length + 1));
    }
  }
  return values;
}

type PromptExportCommandFormat = PromptWorkbenchExportFormat | PromptContextExportFormat;

interface ParsedExportArgs {
  format: PromptExportCommandFormat;
  outputPath?: string;
  includeRawCapture: boolean;
  includeContextExcerpts: boolean;
  includeContext: boolean;
  includeInlineText: boolean;
  includeSessionContext: boolean;
  includeSensitiveContext: boolean;
  fileSliceSources: PromptContextSourceInput[];
  collisionPolicy: PromptContextCommandCollisionPolicy;
  commandName?: string;
  title?: string;
  description?: string;
  argumentHint?: string;
  allowAbsoluteOutput: boolean;
}

function parseExportArgs(args: string): ParsedExportArgs {
  const parts = splitCommandArgs(args);
  const formatValue = readFlagValue(parts, ["--format", "-f"]);
  const format: PromptExportCommandFormat = normalizeExportFormat(formatValue, parts);
  return {
    format,
    outputPath: readFlagValue(parts, ["--output", "--out", "--file", "-o"]) ?? readFlagValue(parts, ["--output-dir", "--dir"]),
    includeRawCapture: parts.includes("--include-raw-capture"),
    includeContextExcerpts: parts.includes("--include-context-excerpts"),
    includeContext: !parts.includes("--no-context"),
    includeInlineText: parts.includes("--include-inline-text"),
    includeSessionContext: parts.includes("--include-session-context"),
    includeSensitiveContext: parts.includes("--include-sensitive-context"),
    fileSliceSources: readFlagValues(parts, ["--file-slice", "--context-file-slice"]).map(parseFileSliceFlag),
    collisionPolicy: parts.includes("--overwrite") ? "overwrite" : parts.includes("--suffix-on-collision") || parts.includes("--suffix") ? "suffix" : "fail",
    commandName: readFlagValue(parts, ["--command-name", "--command"]),
    title: readFlagValue(parts, ["--title"]),
    description: readFlagValue(parts, ["--description", "--desc"]),
    argumentHint: readFlagValue(parts, ["--argument-hint", "--arg-hint"]),
    allowAbsoluteOutput: parts.includes("--allow-absolute-output"),
  };
}

function normalizeExportFormat(formatValue: string | undefined, parts: string[]): PromptExportCommandFormat {
  const positional = parts.find(part => !part.startsWith("-") && ["artifact-json", "handoff-envelope-json", "handoff", "prompt-markdown", "markdown", "pi-command-markdown", "command-markdown", "context-command-spec"].includes(part));
  const value = formatValue ?? positional;
  if (value === "handoff-envelope-json" || value === "handoff") return "handoff-envelope-json";
  if (value === "prompt-markdown" || value === "markdown") return "prompt-markdown";
  if (value === "pi-command-markdown" || value === "command-markdown") return "pi-command-markdown";
  if (value === "context-command-spec") return "context-command-spec";
  return "artifact-json";
}

function isContextExportFormat(format: PromptExportCommandFormat): format is PromptContextExportFormat {
  return format === "prompt-markdown" || format === "pi-command-markdown" || format === "context-command-spec";
}

function parseFileSliceFlag(value: string): PromptContextSourceInput {
  const separator = value.lastIndexOf(":");
  if (separator <= 0 || separator === value.length - 1) throw new Error(`Invalid --file-slice '${value}'. Expected path:start-end[,start-end].`);
  const path = value.slice(0, separator);
  const rangeText = value.slice(separator + 1);
  const ranges = rangeText.split(",").map(item => {
    const match = item.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!match) throw new Error(`Invalid --file-slice range '${item}'. Expected start-end.`);
    const startLine = Number(match[1]);
    const endLine = Number(match[2] ?? match[1]);
    return { startLine, endLine };
  });
  return { kind: "file-slice", path, ranges };
}

async function runExport(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext): Promise<void> {
  const state = getLatestWorkbenchState();
  const parsed = parseExportArgs(args);
  if (!state) {
    if (ctx.hasUI) ctx.ui.notify("No prompt workbench state is available to export.", "warning");
    return;
  }
  const contextFormat = parsed.format;
  if (isContextExportFormat(contextFormat)) {
    await runStaticContextExport(pi, { ...parsed, format: contextFormat }, ctx, state);
    return;
  }

  if (!state.promptArtifact) {
    if (ctx.hasUI) ctx.ui.notify("No prompt artifact is available to export.", "warning");
    return;
  }
  const jsonFormat: PromptWorkbenchExportFormat = parsed.format === "handoff-envelope-json" ? "handoff-envelope-json" : "artifact-json";
  const payload = jsonFormat === "handoff-envelope-json"
    ? JSON.stringify(createPreparedPromptHandoffEnvelope(state.promptArtifact), null, 2)
    : exportPromptArtifactJson(state.promptArtifact, { includeRawCapture: parsed.includeRawCapture, includeContextExcerpts: parsed.includeContextExcerpts, rawCapture: state.rawCapture, contextBundle: state.contextBundle });
  let writtenPath: string | undefined;
  if (parsed.outputPath) {
    writtenPath = await writePromptWorkbenchExport(parsed.outputPath, payload, { artifact: state.promptArtifact, format: jsonFormat });
  }
  await pi.sendMessage({ customType: "prompt-workbench:export", content: writtenPath ? `Exported ${jsonFormat} to ${writtenPath}` : payload, display: true, details: { format: jsonFormat, artifactId: state.promptArtifact.id, executionAllowed: false, outputPath: writtenPath, includeRawCapture: parsed.includeRawCapture, includeContextExcerpts: parsed.includeContextExcerpts } }, { triggerTurn: false });
}

async function runStaticContextExport(pi: ExtensionAPI, parsed: ParsedExportArgs & { format: PromptContextExportFormat }, ctx: ExtensionCommandContext, state: WorkbenchState): Promise<void> {
  if (parsed.format === "context-command-spec") {
    await runDynamicContextCommandSpecExport(pi, { ...parsed, format: "context-command-spec" }, ctx, state);
    return;
  }
  const preparedPrompt = getPreparedPromptTextFromState(state);
  if (!preparedPrompt) {
    if (ctx.hasUI) ctx.ui.notify("No prepared prompt draft or artifact is available to export.", "warning");
    return;
  }

  const cwd = ctx.cwd ?? process.cwd();
  const adapted = adaptWorkbenchStateToPromptContextSources(state, {
    mode: "static",
    includeContext: parsed.includeContext,
    includeInlineText: true,
    includeSessionContext: parsed.includeSessionContext,
    includeSensitiveContext: parsed.includeSensitiveContext,
    additionalSources: parsed.fileSliceSources,
  });
  const services = createPromptContextFileServices(cwd);
  const bundleResult = adapted.sources.length > 0
    ? await buildWorkbenchPromptContextBundle(state, {
        mode: "static",
        includeContext: parsed.includeContext,
        includeInlineText: true,
        includeSessionContext: parsed.includeSessionContext,
        includeSensitiveContext: parsed.includeSensitiveContext,
        additionalSources: parsed.fileSliceSources,
        buildOptions: {
          id: `${state.id}-${parsed.format}`,
          title: parsed.title ?? "Prompt Workbench context export",
          root: cwd,
          renderer: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true },
          generatedAt: new Date().toISOString(),
        },
      }, services)
    : undefined;
  const diagnostics = [...adapted.diagnostics, ...(bundleResult?.bundle.diagnostics.map(diagnostic => ({ severity: diagnostic.severity === "error" ? "error" as const : "warning" as const, code: diagnostic.code, message: diagnostic.message, path: diagnostic.path })) ?? [])];
  const existingCommands = typeof (pi as any).getCommands === "function" ? (pi as any).getCommands() : [];
  const pathResult = await resolveContextExportPath({
    cwd,
    format: parsed.format,
    slug: parsed.commandName ?? parsed.title ?? state.promptArtifact?.id ?? state.id,
    outputPath: parsed.outputPath,
    commandName: parsed.commandName,
    collisionPolicy: parsed.collisionPolicy,
    allowAbsoluteOutput: parsed.allowAbsoluteOutput,
    existingCommands,
  });
  if (!pathResult.ok) {
    const details = pathResult.diagnostics.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
    throw new Error(details || `Could not resolve ${parsed.format} output path`);
  }

  const content = parsed.format === "pi-command-markdown"
    ? renderPiCommandMarkdown({ commandName: pathResult.commandName ?? parsed.commandName ?? pathResult.slug, slug: pathResult.slug, title: parsed.title, description: parsed.description, argumentHint: parsed.argumentHint, preparedPrompt, bundle: bundleResult?.bundle, privacyMode: bundleResult?.privacyMode ?? adapted.privacyMode, exportedAt: new Date().toISOString(), diagnostics, sourceCounts: bundleResult?.sourceCounts ?? adapted.sourceCounts })
    : renderPromptMarkdownArtifact({ slug: pathResult.slug, title: parsed.title, description: parsed.description, preparedPrompt, bundle: bundleResult?.bundle, privacyMode: bundleResult?.privacyMode ?? adapted.privacyMode, exportedAt: new Date().toISOString(), diagnostics, sourceCounts: bundleResult?.sourceCounts ?? adapted.sourceCounts });

  await mkdir(dirname(pathResult.outputPath), { recursive: true });
  await writeFile(pathResult.outputPath, content, "utf8");
  const reloadHint = parsed.format === "pi-command-markdown" ? " Run /reload if the command does not appear immediately." : "";
  await pi.sendMessage({ customType: "prompt-workbench:export", content: `Exported ${parsed.format} to ${pathResult.outputPath}.${reloadHint}`, display: true, details: { format: parsed.format, artifactId: preparedPrompt.artifactId, executionAllowed: false, outputPath: pathResult.outputPath, relativePath: pathResult.relativePath, commandName: pathResult.commandName, privacyMode: bundleResult?.privacyMode ?? adapted.privacyMode, sourceCounts: bundleResult?.sourceCounts ?? adapted.sourceCounts, diagnostics: [...diagnostics, ...pathResult.diagnostics] } }, { triggerTurn: false });
}

async function runDynamicContextCommandSpecExport(pi: ExtensionAPI, parsed: ParsedExportArgs & { format: "context-command-spec" }, ctx: ExtensionCommandContext, state: WorkbenchState): Promise<void> {
  const preparedPrompt = getPreparedPromptTextFromState(state);
  if (!preparedPrompt) {
    if (ctx.hasUI) ctx.ui.notify("No prepared prompt draft or artifact is available to export.", "warning");
    return;
  }

  const cwd = ctx.cwd ?? process.cwd();
  const existingCommands = typeof (pi as any).getCommands === "function" ? (pi as any).getCommands() : [];
  const slugSeed = parsed.title ?? commandNameSlugSeed(parsed.commandName) ?? state.promptArtifact?.id ?? state.id;
  const pathResult = await resolveContextExportPath({
    cwd,
    format: "context-command-spec",
    slug: slugSeed,
    outputPath: parsed.outputPath,
    commandName: parsed.commandName,
    collisionPolicy: parsed.collisionPolicy,
    allowAbsoluteOutput: parsed.allowAbsoluteOutput,
    existingCommands,
  });
  if (!pathResult.ok) {
    const details = pathResult.diagnostics.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
    throw new Error(details || "Could not resolve context command spec output path");
  }

  const adapted = adaptWorkbenchStateToPromptContextSources(state, {
    mode: "dynamic",
    includeContext: parsed.includeContext,
    includeInlineText: parsed.includeInlineText,
    includeSessionContext: parsed.includeSessionContext,
    includeSensitiveContext: parsed.includeSensitiveContext,
    additionalSources: parsed.fileSliceSources,
  });
  const exportedAt = new Date().toISOString();
  const spec = {
    schemaVersion: PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION,
    assetType: PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE,
    id: pathResult.slug,
    slug: pathResult.slug,
    title: parsed.title ?? pathResult.slug,
    ...(parsed.description ? { description: parsed.description } : {}),
    command: {
      name: pathResult.commandName ?? parsed.commandName ?? `prompt:${pathResult.slug}`,
      ...(parsed.description ? { description: parsed.description } : {}),
      ...(parsed.argumentHint ? { argumentHint: parsed.argumentHint } : {}),
      enabled: true,
      collisionPolicy: parsed.collisionPolicy,
    },
    prompt: {
      text: preparedPrompt.text,
      argumentInsertion: "append-section" as const,
      runtimeArgumentLabel: parsed.argumentHint ?? "runtime arguments",
    },
    context: {
      mode: "dynamic" as const,
      sources: adapted.sources,
      buildOptions: {
        title: `${parsed.title ?? pathResult.slug} context`,
      },
      renderOptions: { format: "markdown" as const, includeHeader: true, includeOmitted: true, lineNumbers: true },
    },
    privacy: {
      mode: adapted.privacyMode,
      includesRawCapture: false,
      includesSessionSnippets: adapted.sourceCounts.sessionIncluded > 0,
      includesSensitiveContext: adapted.sourceCounts.sensitiveIncluded > 0,
      notes: ["Dynamic context command specs are data-only; runtime execution previews the prepared prompt and does not auto-submit it."],
    },
    snapshot: {
      ...(preparedPrompt.artifactId ? { artifactId: preparedPrompt.artifactId } : {}),
      ...(preparedPrompt.artifactSha256 ? { artifactSha256: preparedPrompt.artifactSha256 } : {}),
    },
    provenance: {
      exportedAt,
      exporter: "prompt-workbench",
      sourceStateId: state.id,
      ...(preparedPrompt.artifactId ? { originalArtifactId: preparedPrompt.artifactId } : {}),
      ...(preparedPrompt.artifactSha256 ? { originalArtifactSha256: preparedPrompt.artifactSha256 } : {}),
      ...(state.promptArtifact?.provenance.contextBundleSha256 ? { originalContextBundleSha256: state.promptArtifact.provenance.contextBundleSha256 } : {}),
    },
    metadata: {
      preparationBoundary: "preview-only-no-auto-submit",
      sourceCounts: adapted.sourceCounts,
    },
  };
  const validation = validatePromptContextCommandExportSpec(spec);
  if (!validation.ok) {
    const details = validation.diagnostics.map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
    throw new Error(details || "Generated context command spec failed validation");
  }

  await mkdir(dirname(pathResult.outputPath), { recursive: true });
  await writeFile(pathResult.outputPath, `${JSON.stringify(validation.spec, null, 2)}\n`, "utf8");
  await pi.sendMessage({ customType: "prompt-workbench:export", content: `Exported context-command-spec to ${pathResult.outputPath}. Run /reload for /${validation.spec.command.name} to become available.`, display: true, details: { format: "context-command-spec", artifactId: preparedPrompt.artifactId, executionAllowed: false, outputPath: pathResult.outputPath, relativePath: pathResult.relativePath, commandName: validation.spec.command.name, specId: validation.spec.id, privacyMode: validation.spec.privacy.mode, sourceCounts: adapted.sourceCounts, diagnostics: [...adapted.diagnostics, ...pathResult.diagnostics, ...validation.diagnostics] } }, { triggerTurn: false });
}

function commandNameSlugSeed(commandName: string | undefined): string | undefined {
  if (!commandName) return undefined;
  return commandName.startsWith("prompt:") ? commandName.slice("prompt:".length) : commandName;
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
  const contextCommandSpecs = await loadContextCommandSpecs(process.cwd());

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
    description: "Export the latest prepared prompt as JSON, Markdown artifact, or static Pi command", 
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

  const recipeRegistration = registerRecipeCommands(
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

  registerContextCommandCommands(
    pi,
    contextCommandSpecs,
    (entry) => async (args, ctx) => {
      try {
        await runContextCommand(pi, entry, args, ctx);
      } catch (err) {
        notifyError(ctx, err, `/${entry.commandName} failed`);
      }
    },
    { occupiedCommands: recipeRegistration.entries.map(entry => entry.commandName) },
  );
}
