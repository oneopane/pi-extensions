import type { JsonObject, PromptAssetSource } from "@oneopane/shared/prompt";
import { sanitizePromptContextSources, validatePromptContextSources } from "@oneopane/shared/prompt/context";
import type { PromptContextBuildOptions, PromptContextBundleManifest, PromptContextBundleOverBudgetPolicy, PromptContextRenderOptions, PromptContextSourceInput, PromptContextSourceOverBudgetPolicy } from "@oneopane/shared/prompt/context";

export const PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION = "prompt.contextCommandExport.v1" as const;
export const PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE = "prompt-context-command-export" as const;

export type PromptContextCommandExportSchemaVersion = typeof PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION;
export type PromptContextCommandExportAssetType = typeof PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE;

export type PromptContextExportFormat = "prompt-markdown" | "pi-command-markdown" | "context-command-spec";
export type PromptContextExportPrivacyMode = "hashes-only" | "include-inline-text" | "include-session-context" | "include-sensitive-context";
export type PromptContextCommandContextMode = "static" | "dynamic" | "static-with-dynamic-source-recipe";
export type PromptContextCommandArgumentInsertion = "append-section" | "prepend-section" | "none";
export type PromptContextCommandCollisionPolicy = "fail" | "overwrite" | "suffix";
export type PromptContextExportDiagnosticSeverity = "info" | "warning" | "error";

export interface PromptContextExportDiagnostic {
  severity: PromptContextExportDiagnosticSeverity;
  code: string;
  message: string;
  path?: string;
  specId?: string;
  commandName?: string;
}

export interface PromptContextStaticMarkdownExportOptions {
  format: "prompt-markdown";
  slug?: string;
  title?: string;
  description?: string;
  outputPath?: string;
  includeContext?: boolean;
  includeSessionContext?: boolean;
  includeSensitiveContext?: boolean;
  privacyMode?: PromptContextExportPrivacyMode;
  collisionPolicy?: PromptContextCommandCollisionPolicy;
  exportedAt?: string;
}

export interface PromptContextStaticPiCommandExportOptions {
  format: "pi-command-markdown";
  slug?: string;
  commandName?: string;
  title?: string;
  description?: string;
  argumentHint?: string;
  outputPath?: string;
  includeContext?: boolean;
  includeSessionContext?: boolean;
  includeSensitiveContext?: boolean;
  privacyMode?: PromptContextExportPrivacyMode;
  collisionPolicy?: PromptContextCommandCollisionPolicy;
  exportedAt?: string;
}

export interface PromptContextCommandSpecExportOptions {
  format: "context-command-spec";
  slug?: string;
  commandName?: string;
  title?: string;
  description?: string;
  outputPath?: string;
  includeInlineText?: boolean;
  includeSessionContext?: boolean;
  includeSensitiveContext?: boolean;
  privacyMode?: PromptContextExportPrivacyMode;
  collisionPolicy?: PromptContextCommandCollisionPolicy;
  exportedAt?: string;
}

export type PromptContextExportOptions = PromptContextStaticMarkdownExportOptions | PromptContextStaticPiCommandExportOptions | PromptContextCommandSpecExportOptions;

export interface PromptContextCommandSpecCommand {
  name: string;
  description?: string;
  argumentHint?: string;
  enabled?: boolean;
  collisionPolicy?: PromptContextCommandCollisionPolicy;
}

export interface PromptContextCommandPromptSpec {
  text: string;
  argumentInsertion?: PromptContextCommandArgumentInsertion;
  runtimeArgumentLabel?: string;
}

export interface PromptContextCommandContextSpec {
  mode: PromptContextCommandContextMode;
  sources: PromptContextSourceInput[];
  buildOptions?: PromptContextBuildOptions;
  renderOptions: PromptContextRenderOptions;
}

export interface PromptContextCommandPrivacySpec {
  mode: PromptContextExportPrivacyMode;
  includesRawCapture?: boolean;
  includesSessionSnippets?: boolean;
  includesSensitiveContext?: boolean;
  notes?: string[];
}

export interface PromptContextCommandSnapshotSpec {
  bundleManifest?: PromptContextBundleManifest;
  renderedContextSha256?: string;
  renderedContextBytes?: number;
  artifactId?: string;
  artifactSha256?: string;
}

export interface PromptContextCommandProvenanceSpec {
  exportedAt?: string;
  exporter?: string;
  sourceStateId?: string;
  originalArtifactId?: string;
  originalArtifactSha256?: string;
  originalContextBundleSha256?: string;
  source?: PromptAssetSource;
}

export interface PromptContextCommandExportSpec {
  schemaVersion: PromptContextCommandExportSchemaVersion;
  assetType: PromptContextCommandExportAssetType;
  id: string;
  slug: string;
  title: string;
  description?: string;
  command: PromptContextCommandSpecCommand;
  prompt: PromptContextCommandPromptSpec;
  context: PromptContextCommandContextSpec;
  privacy: PromptContextCommandPrivacySpec;
  snapshot?: PromptContextCommandSnapshotSpec;
  provenance: PromptContextCommandProvenanceSpec;
  metadata?: JsonObject;
}

export interface PromptContextCommandSpecValidationOptions {
  /** Defaults to true so v1 generated commands cannot shadow non-Prompt Workbench slash commands. */
  requirePromptNamespace?: boolean;
  /** Drop malformed shared context sources as warnings instead of rejecting the whole spec. */
  sanitizeSources?: boolean;
  /** Used only when provenance.exportedAt is absent and a sanitized spec can be produced. */
  now?: () => Date;
}

export type PromptContextCommandSpecValidationResult =
  | { ok: true; spec: PromptContextCommandExportSpec; diagnostics: PromptContextExportDiagnostic[] }
  | { ok: false; diagnostics: PromptContextExportDiagnostic[]; spec?: undefined };

const CONTEXT_MODES = new Set<PromptContextCommandContextMode>(["static", "dynamic", "static-with-dynamic-source-recipe"]);
const ARGUMENT_INSERTIONS = new Set<PromptContextCommandArgumentInsertion>(["append-section", "prepend-section", "none"]);
const COLLISION_POLICIES = new Set<PromptContextCommandCollisionPolicy>(["fail", "overwrite", "suffix"]);
const PRIVACY_MODES = new Set<PromptContextExportPrivacyMode>(["hashes-only", "include-inline-text", "include-session-context", "include-sensitive-context"]);
const RENDER_FORMATS = new Set<NonNullable<PromptContextRenderOptions["format"]>>(["xml", "markdown"]);
const SOURCE_BUDGET_POLICIES = new Set<PromptContextSourceOverBudgetPolicy>(["truncate", "omit", "error"]);
const BUNDLE_BUDGET_POLICIES = new Set<PromptContextBundleOverBudgetPolicy>(["omit-sources", "truncate", "error"]);

export function validatePromptContextCommandExportSpec(value: unknown, options: PromptContextCommandSpecValidationOptions = {}): PromptContextCommandSpecValidationResult {
  const diagnostics: PromptContextExportDiagnostic[] = [];
  if (!isRecord(value)) {
    diagnostics.push(issue("error", "invalid-context-command-spec", "Context command export spec must be an object", "$"));
    return { ok: false, diagnostics };
  }

  if (value.schemaVersion !== PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION) {
    diagnostics.push(issue("error", "invalid-context-command-schema", `schemaVersion must be ${PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION}`, "$.schemaVersion"));
  }
  if (value.assetType !== PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE) {
    diagnostics.push(issue("error", "invalid-context-command-asset-type", `assetType must be ${PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE}`, "$.assetType"));
  }

  const id = readNonEmptyString(value.id, "$.id", diagnostics, "Context command id is required");
  const slug = sanitizeExportSlug(readOptionalString(value.slug) ?? id ?? "context-command");
  if ((readOptionalString(value.slug) ?? id) && slug !== (readOptionalString(value.slug) ?? id)) {
    diagnostics.push(issue("info", "context-command-slug-normalized", `Slug was normalized to '${slug}'`, "$.slug", id));
  }
  const title = readNonEmptyString(value.title, "$.title", diagnostics, "Context command title is required");
  const description = readOptionalString(value.description);
  const command = normalizeCommand(value.command, slug, description, diagnostics, id, options);
  const prompt = normalizePrompt(value.prompt, diagnostics, id);
  const context = normalizeContext(value.context, diagnostics, id, options);
  const privacy = normalizePrivacy(value.privacy, diagnostics, id);
  const snapshot = normalizeSnapshot(value.snapshot, diagnostics, id);
  const provenance = normalizeProvenance(value.provenance, options);
  const metadata = isJsonObject(value.metadata) ? value.metadata : undefined;
  if (value.metadata !== undefined && !metadata) diagnostics.push(issue("warning", "invalid-context-command-metadata", "metadata must be a JSON object and was ignored", "$.metadata", id));

  if (diagnostics.some(diagnostic => diagnostic.severity === "error")) return { ok: false, diagnostics };

  return {
    ok: true,
    diagnostics,
    spec: {
      schemaVersion: PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION,
      assetType: PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE,
      id: id!,
      slug,
      title: title!,
      ...(description ? { description } : {}),
      command: command!,
      prompt: prompt!,
      context: context!,
      privacy,
      ...(snapshot ? { snapshot } : {}),
      provenance,
      ...(metadata ? { metadata } : {}),
    },
  };
}

export function sanitizePromptContextCommandExportSpec(value: unknown, options: Omit<PromptContextCommandSpecValidationOptions, "sanitizeSources"> = {}): PromptContextCommandSpecValidationResult {
  return validatePromptContextCommandExportSpec(value, { ...options, sanitizeSources: true });
}

export function isPromptContextCommandExportSpec(value: unknown): value is PromptContextCommandExportSpec {
  return validatePromptContextCommandExportSpec(value).ok;
}

export function isValidContextCommandName(commandName: string, options: { requirePromptNamespace?: boolean } = {}): boolean {
  if (!/^[a-z][a-z0-9._-]*(?::[a-z][a-z0-9._-]*)?$/.test(commandName)) return false;
  if ((options.requirePromptNamespace ?? true) && !commandName.startsWith("prompt:")) return false;
  return true;
}

export function sanitizeExportSlug(value: string): string {
  const slug = value
    .trim()
    .replace(/^\/+/, "")
    .replace(/:/g, "-")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  return slug || "context-command";
}

function normalizeCommand(value: unknown, slug: string, fallbackDescription: string | undefined, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined, options: PromptContextCommandSpecValidationOptions): PromptContextCommandSpecCommand | undefined {
  const input = isRecord(value) ? value : undefined;
  if (value !== undefined && !input) diagnostics.push(issue("error", "invalid-context-command-command", "command must be an object", "$.command", specId));
  const name = readOptionalString(input?.name) ?? `prompt:${slug}`;
  if (!readOptionalString(input?.name)) diagnostics.push(issue("info", "context-command-name-defaulted", `Command name defaulted to '${name}'`, "$.command.name", specId, name));
  if (!isValidContextCommandName(name, { requirePromptNamespace: options.requirePromptNamespace ?? true })) {
    diagnostics.push(issue("error", "invalid-context-command-name", "command.name must be lowercase kebab/dot/underscore case and, by default, be in the prompt: namespace", "$.command.name", specId, name));
  }
  const collisionPolicy = normalizeOptionalEnum(input?.collisionPolicy, COLLISION_POLICIES, "$.command.collisionPolicy", diagnostics, specId, "invalid-context-command-collision-policy");
  return {
    name,
    ...(readOptionalString(input?.description) ?? fallbackDescription ? { description: readOptionalString(input?.description) ?? fallbackDescription } : {}),
    ...(readOptionalString(input?.argumentHint) ? { argumentHint: readOptionalString(input?.argumentHint) } : {}),
    ...(typeof input?.enabled === "boolean" ? { enabled: input.enabled } : {}),
    ...(collisionPolicy ? { collisionPolicy } : {}),
  };
}

function normalizePrompt(value: unknown, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined): PromptContextCommandPromptSpec | undefined {
  const input = isRecord(value) ? value : undefined;
  if (!input) {
    diagnostics.push(issue("error", "invalid-context-command-prompt", "prompt must be an object", "$.prompt", specId));
    return undefined;
  }
  const text = readNonEmptyString(input.text, "$.prompt.text", diagnostics, "prompt.text is required", specId);
  const argumentInsertion = normalizeOptionalEnum(input.argumentInsertion, ARGUMENT_INSERTIONS, "$.prompt.argumentInsertion", diagnostics, specId, "invalid-context-command-argument-insertion");
  return {
    text: text ?? "",
    ...(argumentInsertion ? { argumentInsertion } : {}),
    ...(readOptionalString(input.runtimeArgumentLabel) ? { runtimeArgumentLabel: readOptionalString(input.runtimeArgumentLabel) } : {}),
  };
}

function normalizeContext(value: unknown, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined, options: PromptContextCommandSpecValidationOptions): PromptContextCommandContextSpec | undefined {
  const input = isRecord(value) ? value : undefined;
  if (!input) {
    diagnostics.push(issue("error", "invalid-context-command-context", "context must be an object", "$.context", specId));
    return undefined;
  }

  const rawMode = readOptionalString(input.mode);
  const mode = rawMode && CONTEXT_MODES.has(rawMode as PromptContextCommandContextMode)
    ? rawMode as PromptContextCommandContextMode
    : "dynamic";
  if (rawMode && !CONTEXT_MODES.has(rawMode as PromptContextCommandContextMode)) diagnostics.push(issue("error", "invalid-context-command-context-mode", "context.mode must be static, dynamic, or static-with-dynamic-source-recipe", "$.context.mode", specId));
  if (!rawMode) diagnostics.push(issue("info", "context-command-mode-defaulted", "context.mode defaulted to dynamic", "$.context.mode", specId));

  const sourceValidation = options.sanitizeSources
    ? sanitizePromptContextSources(input.sources, "$.context.sources")
    : validatePromptContextSources(input.sources, "$.context.sources");
  diagnostics.push(...sourceValidation.issues.map(sharedIssue => issue(sharedIssue.severity, sharedIssue.code, sharedIssue.message, sharedIssue.path, specId)));
  const sources = options.sanitizeSources ? sourceValidation.sanitizedSources ?? [] : input.sources as PromptContextSourceInput[];

  const renderOptions = normalizeRenderOptions(input.renderOptions, diagnostics, "$.context.renderOptions", specId, { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true });
  const buildOptions = normalizeBuildOptions(input.buildOptions, diagnostics, "$.context.buildOptions", specId);

  if (!sourceValidation.ok) return undefined;
  return {
    mode,
    sources,
    ...(buildOptions ? { buildOptions } : {}),
    renderOptions,
  };
}

function normalizePrivacy(value: unknown, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined): PromptContextCommandPrivacySpec {
  const input = isRecord(value) ? value : undefined;
  const rawMode = readOptionalString(input?.mode);
  const mode = rawMode && PRIVACY_MODES.has(rawMode as PromptContextExportPrivacyMode)
    ? rawMode as PromptContextExportPrivacyMode
    : "hashes-only";
  if (rawMode && !PRIVACY_MODES.has(rawMode as PromptContextExportPrivacyMode)) diagnostics.push(issue("warning", "invalid-context-command-privacy-mode", "privacy.mode was invalid and defaulted to hashes-only", "$.privacy.mode", specId));
  if (!rawMode) diagnostics.push(issue("info", "context-command-privacy-defaulted", "privacy.mode defaulted to hashes-only", "$.privacy.mode", specId));
  const notes = Array.isArray(input?.notes) ? input.notes.filter((item): item is string => typeof item === "string") : undefined;
  return {
    mode,
    ...(typeof input?.includesRawCapture === "boolean" ? { includesRawCapture: input.includesRawCapture } : {}),
    ...(typeof input?.includesSessionSnippets === "boolean" ? { includesSessionSnippets: input.includesSessionSnippets } : {}),
    ...(typeof input?.includesSensitiveContext === "boolean" ? { includesSensitiveContext: input.includesSensitiveContext } : {}),
    ...(notes?.length ? { notes } : {}),
  };
}

function normalizeSnapshot(value: unknown, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined): PromptContextCommandSnapshotSpec | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    diagnostics.push(issue("warning", "invalid-context-command-snapshot", "snapshot must be an object and was ignored", "$.snapshot", specId));
    return undefined;
  }
  return {
    ...(isRecord(value.bundleManifest) ? { bundleManifest: value.bundleManifest as unknown as PromptContextBundleManifest } : {}),
    ...(readOptionalString(value.renderedContextSha256) ? { renderedContextSha256: readOptionalString(value.renderedContextSha256) } : {}),
    ...(isNonNegativeFiniteNumber(value.renderedContextBytes) ? { renderedContextBytes: value.renderedContextBytes } : {}),
    ...(readOptionalString(value.artifactId) ? { artifactId: readOptionalString(value.artifactId) } : {}),
    ...(readOptionalString(value.artifactSha256) ? { artifactSha256: readOptionalString(value.artifactSha256) } : {}),
  };
}

function normalizeProvenance(value: unknown, options: PromptContextCommandSpecValidationOptions): PromptContextCommandProvenanceSpec {
  const input = isRecord(value) ? value : undefined;
  return {
    exportedAt: readOptionalString(input?.exportedAt) ?? options.now?.().toISOString(),
    ...(readOptionalString(input?.exporter) ? { exporter: readOptionalString(input?.exporter) } : {}),
    ...(readOptionalString(input?.sourceStateId) ? { sourceStateId: readOptionalString(input?.sourceStateId) } : {}),
    ...(readOptionalString(input?.originalArtifactId) ? { originalArtifactId: readOptionalString(input?.originalArtifactId) } : {}),
    ...(readOptionalString(input?.originalArtifactSha256) ? { originalArtifactSha256: readOptionalString(input?.originalArtifactSha256) } : {}),
    ...(readOptionalString(input?.originalContextBundleSha256) ? { originalContextBundleSha256: readOptionalString(input?.originalContextBundleSha256) } : {}),
    ...(isRecord(input?.source) ? { source: input.source as unknown as PromptAssetSource } : {}),
  };
}

function normalizeBuildOptions(value: unknown, diagnostics: PromptContextExportDiagnostic[], path: string, specId: string | undefined): PromptContextBuildOptions | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    diagnostics.push(issue("warning", "invalid-context-command-build-options", "buildOptions must be an object and were ignored", path, specId));
    return undefined;
  }
  const sourceBudgetPolicy = isRecord(value.budget) ? normalizeOptionalEnum(value.budget.onSourceOverBudget, SOURCE_BUDGET_POLICIES, `${path}.budget.onSourceOverBudget`, diagnostics, specId, "invalid-context-command-source-budget-policy") : undefined;
  const bundleBudgetPolicy = isRecord(value.budget) ? normalizeOptionalEnum(value.budget.onBundleOverBudget, BUNDLE_BUDGET_POLICIES, `${path}.budget.onBundleOverBudget`, diagnostics, specId, "invalid-context-command-bundle-budget-policy") : undefined;
  const budget = isRecord(value.budget) ? {
    ...(isNonNegativeFiniteNumber(value.budget.maxBytes) ? { maxBytes: value.budget.maxBytes } : {}),
    ...(isNonNegativeFiniteNumber(value.budget.perSourceMaxBytes) ? { perSourceMaxBytes: value.budget.perSourceMaxBytes } : {}),
    ...(sourceBudgetPolicy ? { onSourceOverBudget: sourceBudgetPolicy } : {}),
    ...(bundleBudgetPolicy ? { onBundleOverBudget: bundleBudgetPolicy } : {}),
  } : undefined;

  const renderer = value.renderer !== undefined ? normalizeRenderOptions(value.renderer, diagnostics, `${path}.renderer`, specId, {}) : undefined;
  const metadata = isJsonObject(value.metadata) ? value.metadata : undefined;
  return {
    ...(readOptionalString(value.id) ? { id: readOptionalString(value.id) } : {}),
    ...(readOptionalString(value.title) ? { title: readOptionalString(value.title) } : {}),
    ...(readOptionalString(value.description) ? { description: readOptionalString(value.description) } : {}),
    ...(readOptionalString(value.root) ? { root: readOptionalString(value.root) } : {}),
    ...(Object.keys(budget ?? {}).length ? { budget } : {}),
    ...(renderer && Object.keys(renderer).length ? { renderer } : {}),
    ...(readOptionalString(value.generatedAt) ? { generatedAt: readOptionalString(value.generatedAt) } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

function normalizeRenderOptions(value: unknown, diagnostics: PromptContextExportDiagnostic[], path: string, specId: string | undefined, defaults: PromptContextRenderOptions): PromptContextRenderOptions {
  if (value === undefined) return { ...defaults };
  if (!isRecord(value)) {
    diagnostics.push(issue("warning", "invalid-context-command-render-options", "renderOptions must be an object and defaults were used", path, specId));
    return { ...defaults };
  }
  const format = readOptionalString(value.format);
  const renderFormat = format as NonNullable<PromptContextRenderOptions["format"]> | undefined;
  if (renderFormat && !RENDER_FORMATS.has(renderFormat)) diagnostics.push(issue("warning", "invalid-context-command-render-format", "renderOptions.format must be xml or markdown and was ignored", `${path}.format`, specId));
  return {
    ...defaults,
    ...(renderFormat && RENDER_FORMATS.has(renderFormat) ? { format: renderFormat } : {}),
    ...(typeof value.lineNumbers === "boolean" ? { lineNumbers: value.lineNumbers } : {}),
    ...(typeof value.includeHeader === "boolean" ? { includeHeader: value.includeHeader } : {}),
    ...(typeof value.includeOmitted === "boolean" ? { includeOmitted: value.includeOmitted } : {}),
    ...(isNonNegativeFiniteNumber(value.maxBytes) ? { maxBytes: value.maxBytes } : {}),
  };
}

function normalizeOptionalEnum<T extends string>(value: unknown, allowed: ReadonlySet<T>, path: string, diagnostics: PromptContextExportDiagnostic[], specId: string | undefined, code: string): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && allowed.has(value as T)) return value as T;
  diagnostics.push(issue("warning", code, `Invalid enum value at ${path}; value was ignored`, path, specId));
  return undefined;
}

function readNonEmptyString(value: unknown, path: string, diagnostics: PromptContextExportDiagnostic[], message: string, specId?: string): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  diagnostics.push(issue("error", "missing-context-command-field", message, path, specId));
  return undefined;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isJsonObject(value: unknown): value is JsonObject {
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
}

function isJsonValue(value: unknown): boolean {
  if (value === null) return true;
  const type = typeof value;
  if (type === "string" || type === "boolean") return true;
  if (type === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (isRecord(value)) return Object.values(value).every(isJsonValue);
  return false;
}

function issue(severity: PromptContextExportDiagnosticSeverity, code: string, message: string, path?: string, specId?: string, commandName?: string): PromptContextExportDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}), ...(specId ? { specId } : {}), ...(commandName ? { commandName } : {}) };
}
