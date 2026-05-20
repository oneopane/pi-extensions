import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { validatePromptArtifactDraft } from "@oneopane/shared/prompt";
import { extractAssistantText, getForcedToolChoiceForPiModel, resolveStructuredOutput, type StructuredOutputCaptureMethod, type StructuredOutputDiagnostic, type StructuredOutputMetadata } from "@oneopane/shared/structured-output";
import { createWorkbenchGenerationManifest, type WorkbenchGenerationManifestInput } from "./manifest";
import { WORKBENCH_COMPILER_SYSTEM_PROMPT } from "./system-prompt";
import type { CompletionDebug, GenerationResult, ImproveOutputDiagnostic, StructuredImproveOutput } from "./types";

type RequestAuth = {
  apiKey?: string;
  headers?: Record<string, string>;
};

type PiAiModule = { stream: (...args: any[]) => any };

let piAiModulePromise: Promise<PiAiModule> | undefined;

export const PROMPT_WORKBENCH_OUTPUT_TOOL_NAME = "prompt_workbench_output";
export const REQUIRE_FORCED_TOOL_CHOICE = true;

export const PROMPT_WORKBENCH_OUTPUT_TOOL = {
  name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
  description: "Return the Prompt Workbench artifact draft, final improved prompt preview, and optional workbench notes. Use this as the final action; do not answer or execute the downstream task.",
  parameters: Type.Object({
    artifactDraft: Type.Optional(Type.Object({
      schemaVersion: Type.Optional(Type.String()),
      intent: Type.Optional(Type.Object({}, { additionalProperties: true })),
      objective: Type.Optional(Type.String()),
      background: Type.Optional(Type.String()),
      constraints: Type.Optional(Type.Array(Type.String())),
      scope: Type.Optional(Type.Array(Type.String())),
      nonGoals: Type.Optional(Type.Array(Type.String())),
      deliverable: Type.Optional(Type.Object({}, { additionalProperties: true })),
      acceptanceCriteria: Type.Optional(Type.Array(Type.Any())),
      verification: Type.Optional(Type.Array(Type.Any())),
      assumptions: Type.Optional(Type.Array(Type.Any())),
      ambiguities: Type.Optional(Type.Array(Type.Any())),
      openQuestions: Type.Optional(Type.Array(Type.Any())),
      contextUsageClaims: Type.Optional(Type.Array(Type.Any())),
      finalPromptCandidate: Type.Optional(Type.String()),
      improvedPrompt: Type.Optional(Type.String()),
      workbenchNotes: Type.Optional(Type.String()),
      changeSummary: Type.Optional(Type.String()),
    }, { additionalProperties: true, description: "Model-authored semantic artifact draft. Workbench will validate it and ignore trusted/provenance fields." })),
    improvedPrompt: Type.String({ description: "Streaming-compatible final user-facing prompt preview. Workbench renders the final prompt from the normalized artifact." }),
    workbenchNotes: Type.Optional(Type.String({ description: "Internal Prompt Workbench notes for preview only, not part of the downstream prompt." })),
    assumptions: Type.Optional(Type.String({ description: "Assumptions to show separately from the improved prompt." })),
    questions: Type.Optional(Type.String({ description: "Questions to show separately from the improved prompt." })),
    changeLog: Type.Optional(Type.String({ description: "Summary of how the raw capture was transformed." })),
  }, { additionalProperties: false }),
};

async function importPiAi(): Promise<PiAiModule> {
  if (piAiModulePromise) return piAiModulePromise;
  piAiModulePromise = (async () => {
    try {
      return (await import("@earendil-works/pi-ai")) as PiAiModule;
    } catch {
      // Extensions are loaded by Pi's jiti runtime, which may not expose Pi's
      // nested ESM-only dependencies to CommonJS resolution. Fall back to the
      // active/global Pi installation path.
      const candidates: string[] = [];
      try {
        const cli = realpathSync(process.argv[1] ?? "");
        const root = dirname(dirname(cli));
        candidates.push(join(root, "node_modules", "@earendil-works", "pi-ai", "dist", "index.js"));
      } catch {
        // ignore
      }
      candidates.push(
        "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/index.js",
        "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/index.js",
      );
      const found = candidates.find((candidate) => existsSync(candidate));
      if (!found) throw new Error("Could not locate @earendil-works/pi-ai for model streaming");
      return (await import(pathToFileURL(found).href)) as PiAiModule;
    }
  })();
  return piAiModulePromise;
}

function assistantTextContent(msg: any): string {
  return extractAssistantText(msg);
}

function extractTextFromAssistantMessage(msg: any): { text: string; debug: CompletionDebug } {
  const debug: CompletionDebug = {
    stopReason: msg?.stopReason,
    errorMessage: msg?.errorMessage,
    provider: msg?.provider,
    model: msg?.model,
    api: msg?.api,
  };
  const text = assistantTextContent(msg);
  if (text) return { text, debug };
  if (debug.errorMessage) return { text: `Error: ${debug.errorMessage}`, debug };
  if (debug.stopReason && debug.stopReason !== "stop") return { text: `No text returned (stopReason: ${debug.stopReason})`, debug };
  return { text: "(no content returned)", debug };
}

function diagnostic(severity: "warning" | "error", code: string, message: string, extras: Partial<ImproveOutputDiagnostic> = {}): ImproveOutputDiagnostic {
  return { severity, code, message, ...extras };
}

function artifactDiagnosticToImprove(diagnostic: { severity: string; code: string; message: string; path?: string }): ImproveOutputDiagnostic {
  return {
    severity: diagnostic.severity === "warning" || diagnostic.severity === "info" ? "warning" : "error",
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  };
}

function structuredDiagnosticToImprove(diagnostic: StructuredOutputDiagnostic): ImproveOutputDiagnostic {
  const code = diagnostic.code === "missing-required-tool-call"
    ? "missing-structured-tool-call"
    : diagnostic.code === "duplicate-tool-call"
      ? "duplicate-structured-tool-call"
      : diagnostic.code;
  return {
    severity: diagnostic.severity === "warning" || diagnostic.severity === "info" ? "warning" : "error",
    code,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  };
}

function readStructuredString(
  args: Record<string, unknown>,
  keys: string[],
  diagnostics: ImproveOutputDiagnostic[],
  required: boolean,
): string | undefined {
  const key = keys.find(candidate => args[candidate] !== undefined);
  if (!key) {
    if (required) diagnostics.push(diagnostic("error", "missing-structured-field", `Structured output is missing required field '${keys[0]}'`, { path: `$.${keys[0]}` }));
    return undefined;
  }
  const value = args[key];
  if (typeof value !== "string") {
    diagnostics.push(diagnostic(required ? "error" : "warning", "invalid-structured-field", `Structured output field '${key}' must be a string`, { path: `$.${key}` }));
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed && required) {
    diagnostics.push(diagnostic("error", "empty-structured-field", `Structured output field '${key}' must be non-empty`, { path: `$.${key}` }));
    return undefined;
  }
  return trimmed || undefined;
}

function promptWorkbenchStructuredDraftFromMessage(msg: unknown): string | undefined {
  const structured = extractPromptWorkbenchStructuredOutput(msg);
  return structured.output?.improvedPrompt;
}

type StructuredExtractionResult = { output?: StructuredImproveOutput; diagnostics: ImproveOutputDiagnostic[]; metadata?: StructuredOutputMetadata; captureMethod?: StructuredOutputCaptureMethod; warnings?: string[] };

function validatePromptWorkbenchOutput(value: unknown) {
  const diagnostics: ImproveOutputDiagnostic[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false as const, diagnostics: [diagnostic("error", "invalid-structured-arguments", `Arguments for ${PROMPT_WORKBENCH_OUTPUT_TOOL_NAME} must be an object`, { path: "$" })] };
  }
  const record = value as Record<string, unknown>;
  const improvedPrompt = readStructuredString(record, ["improvedPrompt", "improved_prompt"], diagnostics, true);
  let artifactDraft: StructuredImproveOutput["artifactDraft"] | undefined;
  const artifactDraftValue = record.artifactDraft ?? record.artifact_draft;
  if (artifactDraftValue !== undefined) {
    const validation = validatePromptArtifactDraft(artifactDraftValue);
    diagnostics.push(...validation.diagnostics.map(artifactDiagnosticToImprove));
    if (validation.ok) artifactDraft = validation.sanitizedDraft;
  } else {
    diagnostics.push(diagnostic("warning", "artifact-draft-missing", "Structured output is missing artifactDraft", { path: "$.artifactDraft" }));
  }
  const workbenchNotes = readStructuredString(record, ["workbenchNotes", "workbench_notes"], diagnostics, false);
  const assumptions = readStructuredString(record, ["assumptions"], diagnostics, false);
  const questions = readStructuredString(record, ["questions"], diagnostics, false);
  const changeLog = readStructuredString(record, ["changeLog", "change_log"], diagnostics, false);
  if (!improvedPrompt || !artifactDraft || diagnostics.some(item => item.severity === "error")) return { ok: false as const, diagnostics };
  return { ok: true as const, value: { improvedPrompt, ...(artifactDraft ? { artifactDraft } : {}), ...(workbenchNotes ? { workbenchNotes } : {}), ...(assumptions ? { assumptions } : {}), ...(questions ? { questions } : {}), ...(changeLog ? { changeLog } : {}) }, diagnostics };
}

function synthesizePromptWorkbenchOutput(value: unknown, _diagnostics: StructuredOutputDiagnostic[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.artifactDraft !== undefined || record.artifact_draft !== undefined) return undefined;
  const improvedPrompt = typeof (record.improvedPrompt ?? record.improved_prompt) === "string" ? String(record.improvedPrompt ?? record.improved_prompt).trim() : "";
  if (!improvedPrompt) return undefined;
  const synthesized = {
    ...record,
    improvedPrompt,
    artifactDraft: { schemaVersion: "prompt.artifactDraft.v1", improvedPrompt, finalPromptCandidate: improvedPrompt },
  };
  const validation = validatePromptWorkbenchOutput(synthesized);
  if (!validation.ok) return { ok: false as const, diagnostics: validation.diagnostics.map(diagnostic => ({ ...diagnostic, severity: diagnostic.severity })) as StructuredOutputDiagnostic[] };
  return { ok: true as const, value: validation.value, diagnostics: [{ severity: "warning" as const, code: "artifact-draft-synthesized", message: "Structured output omitted artifactDraft; synthesized a minimal draft from improvedPrompt." }] };
}

export function extractPromptWorkbenchStructuredOutput(msg: unknown): StructuredExtractionResult {
  const result = resolveStructuredOutput<StructuredImproveOutput>({
    assistantMessage: msg,
    toolName: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
    validate: value => {
      const validation = validatePromptWorkbenchOutput(value);
      return validation.ok ? { ok: true, value: validation.value, diagnostics: validation.diagnostics.map(item => ({ ...item, severity: item.severity })) } : { ok: false, diagnostics: validation.diagnostics.map(item => ({ ...item, severity: item.severity })) };
    },
    synthesize: synthesizePromptWorkbenchOutput,
    duplicateToolCallPolicy: "last",
    allowAssistantTextFallback: false,
  });
  return result.ok
    ? { output: result.value, diagnostics: result.diagnostics.map(structuredDiagnosticToImprove), metadata: result.metadata, captureMethod: result.captureMethod, warnings: result.warnings }
    : { diagnostics: result.diagnostics.map(structuredDiagnosticToImprove), metadata: result.metadata };
}

export async function resolveModelAuth(ctx: ExtensionCommandContext, model: any): Promise<{ ok: true; auth: RequestAuth } | { ok: false; error: string }> {
  const registry = ctx.modelRegistry as any;
  if (typeof registry.getApiKeyAndHeaders === "function") {
    const result = await registry.getApiKeyAndHeaders(model);
    if (!result?.ok) return { ok: false, error: result?.error ?? `Failed to resolve auth for ${model.provider}/${model.id}` };
    return { ok: true, auth: { apiKey: result.apiKey, headers: result.headers } };
  }
  if (typeof registry.getApiKey === "function") return { ok: true, auth: { apiKey: await registry.getApiKey(model) } };
  if (typeof registry.getApiKeyForProvider === "function") return { ok: true, auth: { apiKey: await registry.getApiKeyForProvider(model.provider) } };
  return { ok: false, error: "This Pi version does not expose a compatible model auth helper." };
}


function isLikelyStructuredToolFailure(message: string | undefined): boolean {
  return Boolean(message && /tool|function|schema|parameters|tool_choice|tools/i.test(message));
}

async function runPromptGenerationStream(params: {
  ctx: ExtensionCommandContext;
  prompt: string;
  auth: RequestAuth;
  useStructuredOutputTool: boolean;
  onUpdate?: (partialText: string) => void;
  signal?: AbortSignal;
  manifestInputs?: Partial<WorkbenchGenerationManifestInput>;
  fallbackReason?: string;
  piAiModule?: PiAiModule;
}): Promise<GenerationResult> {
  const { ctx, prompt, auth, onUpdate, useStructuredOutputTool } = params;
  const model = ctx.model;
  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  params.signal?.addEventListener("abort", abortFromParent, { once: true });
  const systemPrompt = WORKBENCH_COMPILER_SYSTEM_PROMPT;
  const { stream } = params.piAiModule ?? await importPiAi();
  const forcedToolChoice = useStructuredOutputTool ? getForcedToolChoiceForPiModel(model, PROMPT_WORKBENCH_OUTPUT_TOOL_NAME) : undefined;
  const s = stream(
    model,
    {
      systemPrompt,
      messages: [
        {
          role: "user" as const,
          content: [{ type: "text" as const, text: prompt }],
          timestamp: Date.now(),
        },
      ],
      ...(useStructuredOutputTool ? { tools: [PROMPT_WORKBENCH_OUTPUT_TOOL] } : {}),
    },
    {
      apiKey: auth.apiKey,
      headers: auth.headers,
      signal: controller.signal,
      reasoningEffort: "low",
      ...(useStructuredOutputTool ? forcedToolChoice?.providerOptions ?? {} : {}),
    } as any,
  );

  const parts: Record<number, string> = {};
  let lastStreamUpdate = "";
  const emitUpdate = (text: string | undefined) => {
    if (!text || text === lastStreamUpdate) return;
    lastStreamUpdate = text;
    onUpdate?.(text);
  };
  const updateText = () => {
    const text = Object.keys(parts)
      .map(Number)
      .sort((a, b) => a - b)
      .map((index) => parts[index] ?? "")
      .join("\n");
    emitUpdate(text);
  };

  try {
    for await (const ev of s as any) {
      if (ev?.type === "text_delta") {
        const i = typeof ev.contentIndex === "number" ? ev.contentIndex : 0;
        parts[i] = (parts[i] ?? "") + String(ev.delta ?? "");
        updateText();
      } else if (useStructuredOutputTool && (ev?.type === "toolcall_delta" || ev?.type === "toolcall_end")) {
        emitUpdate(promptWorkbenchStructuredDraftFromMessage(ev.partial ?? { content: ev.toolCall ? [ev.toolCall] : [] }));
      }
    }
  } catch {
    // The final stream result carries provider errors/abort metadata when available.
  } finally {
    params.signal?.removeEventListener("abort", abortFromParent);
  }

  const finalMsg = await s.result();
  const { text: fallbackText, debug } = extractTextFromAssistantMessage(finalMsg as any);
  const structured = useStructuredOutputTool ? extractPromptWorkbenchStructuredOutput(finalMsg) : { diagnostics: [] };
  const text = structured.output ? assistantTextContent(finalMsg) : fallbackText;
  let status: GenerationResult["status"] = "done";
  if (debug.stopReason === "aborted") status = "aborted";
  else if (debug.stopReason === "error") status = "error";
  const outputMode = structured.output ? "structured-tool" : "text";
  const manifest = createWorkbenchGenerationManifest({
    internalPrompt: prompt,
    ...params.manifestInputs,
    modelOutput: text,
    outputSchema: useStructuredOutputTool ? PROMPT_WORKBENCH_OUTPUT_TOOL : undefined,
    provider: debug.provider ?? model?.provider,
    model: debug.model ?? model?.id,
    api: debug.api ?? model?.api,
    stopReason: debug.stopReason,
    outputChannelAttempted: useStructuredOutputTool,
    outputChannelUsed: Boolean(structured.output),
    providerToolChoiceMode: forcedToolChoice?.mode,
    captureMethod: structured.captureMethod,
    forcedToolChoiceMode: forcedToolChoice?.mode,
    assistantTextFallbackAttempted: structured.metadata?.assistantTextFallbackAttempted,
    synthesized: structured.metadata?.synthesized,
    structuredOutputWarnings: structured.warnings,
    fallbackReason: params.fallbackReason,
    parserMode: outputMode,
    diagnostics: structured.diagnostics,
    streamingPreview: { enabled: Boolean(onUpdate), mode: useStructuredOutputTool ? "structured-or-text-delta" : "text-delta" },
    compilerReasoningMode: "low",
  });
  return {
    text,
    debug,
    status,
    outputMode,
    ...(structured.output ? { structuredOutput: structured.output } : {}),
    ...(structured.diagnostics.length > 0 ? { structuredOutputDiagnostics: structured.diagnostics } : {}),
    manifest,
  };
}

export async function generateImprovedPrompt(params: {
  ctx: ExtensionCommandContext;
  prompt: string;
  onUpdate?: (partialText: string) => void;
  signal?: AbortSignal;
  /** Defaults to true. Disable for tests or legacy text-only fallback. */
  useStructuredOutputTool?: boolean;
  manifestInputs?: Partial<WorkbenchGenerationManifestInput>;
  /** Test seam for direct stream plumbing; production callers use the dynamic @earendil-works/pi-ai import. */
  piAiModule?: PiAiModule;
}): Promise<GenerationResult> {
  const { ctx, prompt, onUpdate } = params;
  const model = ctx.model;
  if (!model) throw new Error("No active model selected");
  const authResult = await resolveModelAuth(ctx, model);
  if (authResult.ok !== true) throw new Error(authResult.error);
  const auth = authResult.auth;
  if (!auth.apiKey && !auth.headers) throw new Error(`No request auth available for ${model.provider}/${model.id}`);

  const useStructuredOutputTool = params.useStructuredOutputTool ?? true;
  if (useStructuredOutputTool && REQUIRE_FORCED_TOOL_CHOICE) {
    const forcedToolChoice = getForcedToolChoiceForPiModel(model, PROMPT_WORKBENCH_OUTPUT_TOOL_NAME);
    if (!forcedToolChoice.supported) throw new Error(`${forcedToolChoice.reason}; Prompt Workbench structured output requires a model/API with forced tool choice support (api: ${model?.api ?? "unknown"}).`);
  }
  if (!useStructuredOutputTool) {
    return runPromptGenerationStream({ ctx, prompt, auth, useStructuredOutputTool: false, onUpdate, signal: params.signal, manifestInputs: params.manifestInputs, piAiModule: params.piAiModule });
  }

  try {
    const structuredAttempt = await runPromptGenerationStream({ ctx, prompt, auth, useStructuredOutputTool: true, onUpdate, signal: params.signal, manifestInputs: params.manifestInputs, piAiModule: params.piAiModule });
    if (structuredAttempt.status === "error" && isLikelyStructuredToolFailure(structuredAttempt.debug.errorMessage ?? structuredAttempt.text)) {
      return runPromptGenerationStream({ ctx, prompt, auth, useStructuredOutputTool: false, onUpdate, signal: params.signal, manifestInputs: params.manifestInputs, fallbackReason: "structured-output-tool-failure", piAiModule: params.piAiModule });
    }
    return structuredAttempt;
  } catch (error) {
    if (!isLikelyStructuredToolFailure(error instanceof Error ? error.message : String(error))) throw error;
    return runPromptGenerationStream({ ctx, prompt, auth, useStructuredOutputTool: false, onUpdate, signal: params.signal, manifestInputs: params.manifestInputs, fallbackReason: "structured-output-tool-exception", piAiModule: params.piAiModule });
  }
}
