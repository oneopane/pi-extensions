import type { PromptArtifactRef, PromptArtifactTrust } from "../artifacts";
import type { PromptRenderDiagnostic } from "../diagnostics";
import type { PromptRenderTruncation } from "../manifest";
import type { JsonObject } from "../types";

export const PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION = "prompt.contextBundle.v1" as const;
export type PromptContextBundleSchemaVersion = typeof PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION;

export type PromptContextSourceKind = "file-slice" | "inline-text" | "artifact-ref" | "session-snippet" | string;
export type PromptContextTrust = PromptArtifactTrust;
export type PromptContextPrivacyClass = "normal" | "sensitive" | "unknown";
export type PromptContextFreshnessStatus = "fresh" | "changed" | "missing" | "unchecked" | "error";
export type PromptContextOmitReason = "disabled" | "empty-source" | "budget-exhausted" | "read-error" | "path-outside-root" | "invalid-range" | "validation-error" | string;
export type PromptContextSourceOverBudgetPolicy = "truncate" | "omit" | "error";
export type PromptContextBundleOverBudgetPolicy = "omit-sources" | "truncate" | "error";
export type PromptContextRenderFormat = "xml" | "markdown";

export interface PromptLineRange {
  startLine: number;
  endLine: number;
}

export interface PromptLineRangeWithContext extends PromptLineRange {
  requestedStartLine?: number;
  requestedEndLine?: number;
}

export interface PromptContextSourceBaseInput {
  kind: PromptContextSourceKind;
  id?: string;
  title?: string;
  enabled?: boolean;
  priority?: number;
  trust?: PromptArtifactTrust;
  privacy?: PromptContextPrivacyClass;
  maxBytes?: number;
  metadata?: JsonObject;
}

export interface PromptFileSliceSourceInput extends PromptContextSourceBaseInput {
  kind: "file-slice";
  path: string;
  root?: string;
  ranges: PromptLineRange[];
  contextLines?: number;
  mergeGapLines?: number;
  language?: string;
  expectedSha256?: string;
}

export interface PromptInlineTextSourceInput extends PromptContextSourceBaseInput {
  kind: "inline-text";
  text: string;
  uri?: string;
  language?: string;
}

export interface PromptSessionSnippetSourceInput extends PromptContextSourceBaseInput {
  kind: "session-snippet";
  text: string;
  uri?: string;
}

export interface PromptArtifactContextSourceInput extends PromptContextSourceBaseInput {
  kind: "artifact-ref";
  artifact: PromptArtifactRef;
  include?: "metadata" | "content";
}

export type PromptContextSourceInput = PromptFileSliceSourceInput | PromptInlineTextSourceInput | PromptSessionSnippetSourceInput | PromptArtifactContextSourceInput;

export interface PromptContextBudgetOptions {
  maxBytes?: number;
  perSourceMaxBytes?: number;
  onSourceOverBudget?: PromptContextSourceOverBudgetPolicy;
  onBundleOverBudget?: PromptContextBundleOverBudgetPolicy;
}

export interface PromptContextBudgetResult {
  maxBytes?: number;
  perSourceMaxBytes?: number;
  originalBytes: number;
  renderedBytes: number;
  truncated: boolean;
  omittedCount: number;
}

export interface PromptContextRenderOptions {
  format?: PromptContextRenderFormat;
  lineNumbers?: boolean;
  includeHeader?: boolean;
  includeOmitted?: boolean;
  maxBytes?: number;
}

export interface PromptContextBuildOptions {
  id?: string;
  title?: string;
  description?: string;
  root?: string;
  budget?: PromptContextBudgetOptions;
  renderer?: PromptContextRenderOptions;
  generatedAt?: string;
  metadata?: JsonObject;
}

export interface PromptContextFileServices {
  readTextFile: (path: string) => Promise<string> | string;
  statFile?: (path: string) => Promise<{ sizeBytes?: number; mtimeMs?: number; sha256?: string } | undefined> | { sizeBytes?: number; mtimeMs?: number; sha256?: string } | undefined;
  resolvePath?: (path: string, root?: string) => Promise<string> | string;
  readArtifact?: (ref: PromptArtifactRef, maxBytes?: number) => Promise<{ content?: string; sha256?: string; sizeBytes?: number; truncated?: boolean } | undefined> | { content?: string; sha256?: string; sizeBytes?: number; truncated?: boolean } | undefined;
  now?: () => Date;
}

export interface PromptContextSourceByteStats {
  originalBytes: number;
  renderedBytes: number;
  fileBytes?: number;
}

export interface PromptContextSourceProvenance {
  sha256?: string;
  fullFileSha256?: string;
  excerptSha256?: string;
  contentSha256?: string;
  freshness: PromptContextFreshnessStatus;
}

export interface PromptContextSourceRecord {
  kind: PromptContextSourceKind;
  id: string;
  title?: string;
  path?: string;
  root?: string;
  uri?: string;
  language?: string;
  priority: number;
  trust: PromptArtifactTrust;
  privacy?: PromptContextPrivacyClass;
  requestedRanges?: PromptLineRange[];
  expandedRanges?: PromptLineRange[];
  mergedRanges?: PromptLineRange[];
  lineCount?: number;
  content: string;
  renderedContent: string;
  truncated: boolean;
  omitted?: false;
  maxBytes?: number;
  bytes: PromptContextSourceByteStats;
  provenance: PromptContextSourceProvenance;
  artifact?: PromptArtifactRef;
  metadata?: JsonObject;
}

export interface PromptContextOmittedSourceRecord {
  kind: PromptContextSourceKind;
  id: string;
  title?: string;
  path?: string;
  reason: PromptContextOmitReason;
  message?: string;
  priority: number;
  trust?: PromptArtifactTrust;
  requestedRanges?: PromptLineRange[];
  metadata?: JsonObject;
}

export interface PromptContextRenderedView {
  format: PromptContextRenderFormat;
  text: string;
  sha256: string;
  byteLength: number;
  truncated: boolean;
}

export interface PromptContextBundleProvenance {
  inputHash: string;
  optionsHash: string;
  outputSha256?: string;
  outputBytes?: number;
  root?: string;
  generatedAt?: string;
}

export interface PromptContextBundleManifest {
  schemaVersion: PromptContextBundleSchemaVersion;
  inputHash: string;
  optionsHash: string;
  outputSha256?: string;
  outputBytes?: number;
  sourceRecords: Array<Omit<PromptContextSourceRecord, "content" | "renderedContent">>;
  omittedSourceRecords: PromptContextOmittedSourceRecord[];
  truncations: PromptRenderTruncation[];
  diagnostics: PromptRenderDiagnostic[];
}

export interface PromptContextBundle {
  schemaVersion: PromptContextBundleSchemaVersion;
  id: string;
  title?: string;
  description?: string;
  trust: "untrusted";
  root?: string;
  sources: PromptContextSourceRecord[];
  omittedSources: PromptContextOmittedSourceRecord[];
  budget: PromptContextBudgetResult;
  render?: PromptContextRenderedView;
  diagnostics: PromptRenderDiagnostic[];
  provenance: PromptContextBundleProvenance;
  manifest: PromptContextBundleManifest;
  metadata?: JsonObject;
}
