import type { StructuredOutputDiagnostic } from "../types";
import { codexResponsesStructuredOutputAdapter } from "./codex-responses";
import type { StructuredOutputAdapter, StructuredOutputAdapterMetadata, StructuredOutputAdapterModel, StructuredOutputAdapterResolutionOptions, StructuredOutputAdapterResolutionResult } from "./types";

export const structuredOutputAdapters: readonly StructuredOutputAdapter[] = [
  codexResponsesStructuredOutputAdapter,
];

export function structuredOutputAdapterMetadata(adapter: StructuredOutputAdapter): StructuredOutputAdapterMetadata {
  return {
    adapterId: adapter.id,
    strategy: adapter.strategy,
    confidence: adapter.confidence,
  };
}

function diagnostic(code: string, message: string, path?: string): StructuredOutputDiagnostic {
  return { severity: "error", code, message, ...(path ? { path } : {}) };
}

export function resolveStructuredOutputAdapter(
  model: StructuredOutputAdapterModel | undefined | null,
  options: StructuredOutputAdapterResolutionOptions = {},
): StructuredOutputAdapterResolutionResult {
  const adapters = options.adapters ?? structuredOutputAdapters;
  const adapter = adapters.find(candidate => candidate.matches(model));
  const api = model?.api ?? "unknown";
  if (!adapter) {
    return {
      ok: false,
      failureKind: "no_matching_adapter",
      diagnostics: [diagnostic("unsupported-structured-output-adapter", `No structured-output adapter supports model API ${api}.`, "$.api")],
    };
  }

  const allowedAdapterIds = options.allowedAdapterIds;
  if (allowedAdapterIds && !allowedAdapterIds.includes(adapter.id)) {
    return {
      ok: false,
      failureKind: "adapter_not_allowed",
      matchedAdapter: adapter,
      metadata: structuredOutputAdapterMetadata(adapter),
      diagnostics: [diagnostic("unsupported-structured-output-adapter", `Structured-output adapter '${adapter.id}' is not allowed for this use case.`, "$.api")],
    };
  }

  return {
    ok: true,
    adapter,
    metadata: structuredOutputAdapterMetadata(adapter),
    diagnostics: [],
  };
}
