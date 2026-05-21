import { sha256Hex, stableHash } from "@oneopane/shared/prompt";
import { WORKBENCH_COMPILER_SYSTEM_PROMPT } from "./system-prompt";
import type { ContextBundle, ImproveOptions, ImproveOutputDiagnostic, WorkbenchGenerationManifest } from "./types";

export type WorkbenchGenerationManifestInput = {
  internalPrompt: string;
  rawCapture?: string;
  correctionNotes?: string[];
  options?: ImproveOptions;
  contextBundle?: ContextBundle;
  modelOutput?: string;
  outputSchema?: unknown;
  provider?: string;
  model?: string;
  api?: string;
  stopReason?: string;
  outputChannelAttempted?: boolean;
  outputChannelUsed?: boolean;
  outputChannelUsedName?: WorkbenchGenerationManifest["outputChannel"]["outputChannelUsed"];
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
  fallbackReason?: string;
  parserMode?: string;
  diagnostics?: ImproveOutputDiagnostic[];
  streamingPreview?: { enabled: boolean; mode?: string };
  compilerReasoningMode?: string;
};

export function createWorkbenchGenerationManifest(input: WorkbenchGenerationManifestInput): WorkbenchGenerationManifest {
  return {
    schemaVersion: "prompt-workbench.generationManifest.v1",
    generatedAt: new Date().toISOString(),
    hashes: {
      internalPromptSha256: sha256Hex(input.internalPrompt),
      compilerSystemPromptSha256: sha256Hex(WORKBENCH_COMPILER_SYSTEM_PROMPT),
      ...(input.rawCapture !== undefined ? { rawCaptureSha256: sha256Hex(input.rawCapture) } : {}),
      ...(input.correctionNotes !== undefined ? { correctionNotesSha256: stableHash(input.correctionNotes) } : {}),
      ...(input.options !== undefined ? { optionsSha256: stableHash(input.options) } : {}),
      ...(input.contextBundle !== undefined ? { contextBundleSha256: stableHash(input.contextBundle) } : {}),
      ...(input.modelOutput !== undefined ? { modelOutputSha256: sha256Hex(input.modelOutput) } : {}),
      ...(input.outputSchema !== undefined ? { outputSchemaSha256: stableHash(input.outputSchema) } : {}),
    },
    model: {
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.api ? { api: input.api } : {}),
    },
    stopReason: input.stopReason,
    outputChannel: {
      attempted: Boolean(input.outputChannelAttempted),
      used: Boolean(input.outputChannelUsed),
      ...(input.outputChannelUsedName ? { outputChannelUsed: input.outputChannelUsedName } : {}),
      ...(input.providerToolChoiceMode ? { providerToolChoiceMode: input.providerToolChoiceMode } : {}),
      ...(input.captureMethod ? { captureMethod: input.captureMethod } : {}),
      ...(input.forcedToolChoiceMode ? { forcedToolChoiceMode: input.forcedToolChoiceMode } : {}),
      ...(input.adapterId ? { adapterId: input.adapterId } : {}),
      ...(input.adapterStrategy ? { adapterStrategy: input.adapterStrategy } : {}),
      ...(input.adapterConfidence ? { adapterConfidence: input.adapterConfidence } : {}),
      ...(input.toolCallsFound !== undefined ? { toolCallsFound: input.toolCallsFound } : {}),
      ...(input.selectedToolCallIndex !== undefined ? { selectedToolCallIndex: input.selectedToolCallIndex } : {}),
      ...(input.assistantTextFallbackAttempted !== undefined ? { assistantTextFallbackAttempted: input.assistantTextFallbackAttempted } : {}),
      ...(input.assistantTextFallbackUsed !== undefined ? { assistantTextFallbackUsed: input.assistantTextFallbackUsed } : {}),
      ...(input.synthesized !== undefined ? { synthesized: input.synthesized } : {}),
      ...(input.sanitizedArtifactFields?.length ? { sanitizedArtifactFields: input.sanitizedArtifactFields } : {}),
      ...(input.structuredOutputWarnings ? { structuredOutputWarnings: input.structuredOutputWarnings } : {}),
    },
    ...(input.fallbackReason ? { fallbackReason: input.fallbackReason } : {}),
    ...(input.parserMode ? { parserMode: input.parserMode } : {}),
    diagnostics: input.diagnostics ?? [],
    streamingPreview: input.streamingPreview ?? { enabled: false },
    compilerReasoningMode: input.compilerReasoningMode ?? "low",
  };
}
