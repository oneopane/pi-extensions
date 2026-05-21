import type { StructuredOutputDiagnostic } from "../types";

export type StructuredOutputAdapterStrategy =
  | "payload_hook_named_tool_choice"
  | "native_named_tool_choice"
  | "native_required_any_tool"
  | "text_json_fallback"
  | "unsupported";

export type StructuredOutputAdapterConfidence = "verified" | "experimental" | "unsupported";

export interface StructuredOutputAdapterModel {
  api?: string;
  provider?: string;
  id?: string;
  [key: string]: unknown;
}

export interface StructuredOutputAdapterMetadata {
  adapterId: string;
  strategy: StructuredOutputAdapterStrategy;
  confidence: StructuredOutputAdapterConfidence;
}

export interface StructuredOutputAdapterBuildInput {
  toolName: string;
}

export interface StructuredOutputAdapterBuildResult {
  providerOptions: Record<string, unknown>;
  diagnostics?: StructuredOutputDiagnostic[];
}

export interface StructuredOutputAdapter {
  id: string;
  strategy: StructuredOutputAdapterStrategy;
  confidence: StructuredOutputAdapterConfidence;
  matches(model: StructuredOutputAdapterModel | undefined | null): boolean;
  buildProviderOptions(input: StructuredOutputAdapterBuildInput): StructuredOutputAdapterBuildResult;
}

export type StructuredOutputAdapterFailureKind = "no_matching_adapter" | "adapter_not_allowed";

export type StructuredOutputAdapterResolutionResult =
  | {
      ok: true;
      adapter: StructuredOutputAdapter;
      metadata: StructuredOutputAdapterMetadata;
      diagnostics: StructuredOutputDiagnostic[];
    }
  | {
      ok: false;
      failureKind: StructuredOutputAdapterFailureKind;
      diagnostics: StructuredOutputDiagnostic[];
      matchedAdapter?: StructuredOutputAdapter;
      metadata?: StructuredOutputAdapterMetadata;
    };

export interface StructuredOutputAdapterResolutionOptions {
  allowedAdapterIds?: readonly string[];
  adapters?: readonly StructuredOutputAdapter[];
}
