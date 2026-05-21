import { readFile, stat as statFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promptArtifactHashInput, sha256Hex } from "@oneopane/shared/prompt";
import { buildPromptContextBundle } from "@oneopane/shared/prompt/context";
import type { PromptArtifactRef } from "@oneopane/shared/prompt";
import type { PromptContextBuildOptions, PromptContextBundle, PromptContextFileServices, PromptContextSourceInput } from "@oneopane/shared/prompt/context";
import type { ContextBundle, ContextSource, ContextSourceRecord, WorkbenchState } from "./types";
import type { PromptContextExportDiagnostic, PromptContextExportPrivacyMode } from "./context-export-types";

export type PreparedPromptTextSource = "prompt-artifact" | "current-draft" | "raw-capture";
export type ContextExportMode = "static" | "dynamic";

export interface PreparedPromptTextResult {
  text: string;
  source: PreparedPromptTextSource;
  artifactId?: string;
  artifactSha256?: string;
  finalPromptSha256?: string;
}

export interface WorkbenchContextSourceAdaptOptions {
  mode?: ContextExportMode;
  includeContext?: boolean;
  includeInlineText?: boolean;
  includeSessionContext?: boolean;
  includeSensitiveContext?: boolean;
  /** File slices or artifact refs supplied by a future UI/CLI should pass through unchanged. */
  additionalSources?: PromptContextSourceInput[];
}

export interface WorkbenchContextSourceAdaptResult {
  sources: PromptContextSourceInput[];
  diagnostics: PromptContextExportDiagnostic[];
  privacyMode: PromptContextExportPrivacyMode;
  sourceCounts: {
    included: number;
    omitted: number;
    sessionIncluded: number;
    sensitiveIncluded: number;
  };
}

export interface BuildWorkbenchPromptContextOptions extends WorkbenchContextSourceAdaptOptions {
  buildOptions?: PromptContextBuildOptions;
}

export interface BuildWorkbenchPromptContextResult extends WorkbenchContextSourceAdaptResult {
  bundle: PromptContextBundle;
}

export function getPreparedPromptTextFromState(state: WorkbenchState, options: { allowRawCaptureFallback?: boolean } = {}): PreparedPromptTextResult | undefined {
  const artifactText = state.promptArtifact?.renderedPrompt.text?.trim();
  if (artifactText) {
    return {
      text: state.promptArtifact!.renderedPrompt.text,
      source: "prompt-artifact",
      artifactId: state.promptArtifact!.id,
      artifactSha256: promptArtifactHashInput(state.promptArtifact!),
      finalPromptSha256: state.promptArtifact!.finalPromptSha256,
    };
  }

  const draft = state.currentDraft?.trim();
  if (draft) return { text: state.currentDraft!, source: "current-draft" };

  if (options.allowRawCaptureFallback && state.rawCapture.trim()) return { text: state.rawCapture, source: "raw-capture" };
  return undefined;
}

export function adaptWorkbenchStateToPromptContextSources(state: WorkbenchState, options: WorkbenchContextSourceAdaptOptions = {}): WorkbenchContextSourceAdaptResult {
  const mode = options.mode ?? "static";
  const includeContext = options.includeContext ?? true;
  const includeInlineText = options.includeInlineText ?? mode === "static";
  const includeSessionContext = options.includeSessionContext ?? false;
  const includeSensitiveContext = options.includeSensitiveContext ?? false;
  const diagnostics: PromptContextExportDiagnostic[] = [];
  const sources: PromptContextSourceInput[] = [];
  let omitted = 0;
  let sessionIncluded = 0;
  let sensitiveIncluded = 0;

  if (!includeContext) {
    omitted += enabledContextSourceCount(state.contextSources) + (options.additionalSources?.length ?? 0);
    diagnostics.push(diagnostic("info", "context-export-context-disabled", "Context source export was disabled"));
    return { sources, diagnostics, privacyMode: "hashes-only", sourceCounts: { included: 0, omitted, sessionIncluded: 0, sensitiveIncluded: 0 } };
  }

  const resolvedRecordsById = new Map<string, ContextSourceRecord>();
  for (const record of state.contextBundle?.sources ?? []) resolvedRecordsById.set(record.id, record);
  const consumedRecordIds = new Set<string>();

  for (const [index, source] of state.contextSources.entries()) {
    if (!source.enabled) {
      omitted += 1;
      diagnostics.push(diagnostic("info", "context-export-source-disabled", `Context source '${source.id}' was disabled`, `$.contextSources[${index}]`));
      continue;
    }

    const resolved = resolvedRecordsById.get(source.id);
    const converted = convertWorkbenchSource(source, index, resolved, {
      mode,
      includeInlineText,
      includeSessionContext,
      includeSensitiveContext,
    }, diagnostics);
    if (converted) {
      sources.push(converted);
      if (isSessionSourceInput(converted)) sessionIncluded += 1;
      if (converted.privacy === "sensitive") sensitiveIncluded += 1;
      if (resolved) consumedRecordIds.add(resolved.id);
    } else {
      omitted += 1;
    }
  }

  // Preserve resolved snapshot records that may have been built from older/temporary source configs.
  for (const [recordIndex, record] of (state.contextBundle?.sources ?? []).entries()) {
    if (consumedRecordIds.has(record.id)) continue;
    const converted = convertContextRecord(record, recordIndex, { mode, includeSessionContext, includeSensitiveContext }, diagnostics);
    if (converted) {
      sources.push(converted);
      if (isSessionSourceInput(converted)) sessionIncluded += 1;
      if (converted.privacy === "sensitive") sensitiveIncluded += 1;
    } else {
      omitted += 1;
    }
  }

  for (const [index, source] of (options.additionalSources ?? []).entries()) {
    if (source.privacy === "sensitive" && !includeSensitiveContext) {
      omitted += 1;
      diagnostics.push(diagnostic("warning", "context-export-sensitive-source-excluded", `Additional source '${source.id ?? index}' was excluded because sensitive context was not explicitly included`, `$.additionalSources[${index}]`));
      continue;
    }
    if (isSessionSourceInput(source) && !includeSessionContext) {
      omitted += 1;
      diagnostics.push(diagnostic("warning", "context-export-session-source-excluded", `Additional session source '${source.id ?? index}' was excluded because session context was not explicitly included`, `$.additionalSources[${index}]`));
      continue;
    }
    sources.push(source);
    if (isSessionSourceInput(source)) sessionIncluded += 1;
    if (source.privacy === "sensitive") sensitiveIncluded += 1;
  }

  return {
    sources,
    diagnostics,
    privacyMode: privacyModeForResult({ sessionIncluded, sensitiveIncluded, inlineIncluded: sources.some(source => source.kind === "inline-text") }),
    sourceCounts: { included: sources.length, omitted, sessionIncluded, sensitiveIncluded },
  };
}

export async function buildWorkbenchPromptContextBundle(state: WorkbenchState, options: BuildWorkbenchPromptContextOptions, services: PromptContextFileServices): Promise<BuildWorkbenchPromptContextResult> {
  const adapted = adaptWorkbenchStateToPromptContextSources(state, options);
  const bundle = await buildPromptContextBundle(
    adapted.sources,
    {
      id: options.buildOptions?.id ?? `${state.id}-context-export`,
      title: options.buildOptions?.title ?? "Prompt Workbench context export",
      generatedAt: options.buildOptions?.generatedAt,
      ...options.buildOptions,
    },
    services,
  );
  return { ...adapted, bundle };
}

export function createPromptContextFileServices(root: string, overrides: Partial<PromptContextFileServices> = {}): PromptContextFileServices {
  const resolvedRoot = resolve(root);
  return {
    resolvePath: (inputPath, sourceRoot) => isAbsolute(inputPath) ? inputPath : resolve(sourceRoot ?? resolvedRoot, inputPath),
    readTextFile: async (inputPath) => await readFile(inputPath, "utf8"),
    statFile: async (inputPath) => {
      const stats = await statFile(inputPath);
      const text = await readFile(inputPath, "utf8");
      return { sizeBytes: stats.size, mtimeMs: stats.mtimeMs, sha256: sha256Hex(text) };
    },
    readArtifact: async (ref, maxBytes) => readArtifactFromFileService(ref, maxBytes, resolvedRoot),
    now: () => new Date(),
    ...overrides,
  };
}

export function createInMemoryPromptContextFileServices(files: Record<string, string>, root = "/repo", overrides: Partial<PromptContextFileServices> = {}): PromptContextFileServices {
  const resolvedRoot = resolve(root);
  const normalized = new Map<string, string>();
  for (const [path, content] of Object.entries(files)) normalized.set(isAbsolute(path) ? resolve(path) : resolve(resolvedRoot, path), content);
  const resolvePath = (inputPath: string, sourceRoot?: string): string => isAbsolute(inputPath) ? resolve(inputPath) : resolve(sourceRoot ?? resolvedRoot, inputPath);
  const readTextFile = (inputPath: string): string => {
    const resolved = resolvePath(inputPath);
    const content = normalized.get(resolved);
    if (content === undefined) throw new Error(`No fake file registered for ${resolved}`);
    return content;
  };
  return {
    resolvePath,
    readTextFile,
    statFile: (inputPath) => {
      const content = readTextFile(inputPath);
      return { sizeBytes: Buffer.byteLength(content, "utf8"), sha256: sha256Hex(content) };
    },
    readArtifact: (ref, maxBytes) => {
      const content = resolveArtifactContent(ref, readTextFile);
      if (content === undefined) return undefined;
      const truncated = maxBytes !== undefined && Buffer.byteLength(content, "utf8") > maxBytes;
      const finalContent = truncated ? Buffer.from(content).subarray(0, maxBytes).toString("utf8") : content;
      return { content: finalContent, sha256: sha256Hex(finalContent), sizeBytes: Buffer.byteLength(finalContent, "utf8"), truncated };
    },
    now: () => new Date("2026-05-20T00:00:00.000Z"),
    ...overrides,
  };
}

function convertWorkbenchSource(
  source: ContextSource,
  index: number,
  resolved: ContextSourceRecord | undefined,
  options: { mode: ContextExportMode; includeInlineText: boolean; includeSessionContext: boolean; includeSensitiveContext: boolean },
  diagnostics: PromptContextExportDiagnostic[],
): PromptContextSourceInput | undefined {
  if (source.type === "manual-snippet") {
    if (!options.includeInlineText) {
      diagnostics.push(diagnostic("warning", "context-export-inline-text-excluded", `Manual snippet '${source.id}' was excluded because inline text was not explicitly included`, `$.contextSources[${index}]`));
      return undefined;
    }
    if (!source.text.trim()) {
      diagnostics.push(diagnostic("info", "context-export-empty-source-excluded", `Manual snippet '${source.id}' was empty`, `$.contextSources[${index}]`));
      return undefined;
    }
    return {
      kind: "inline-text",
      id: source.id,
      title: source.title,
      text: resolved?.text ?? source.text,
      priority: priorityFromRecord(resolved, index),
      trust: "untrusted",
      privacy: resolved?.privacyClass === "sensitive" ? "sensitive" : "normal",
      metadata: resolved?.sha256
        ? { workbenchSourceType: source.type, snapshotSha256: resolved.sha256 }
        : { workbenchSourceType: source.type },
    };
  }

  if (!options.includeSessionContext) {
    diagnostics.push(diagnostic("warning", "context-export-session-source-excluded", `Session source '${source.id}' was excluded because session context was not explicitly included`, `$.contextSources[${index}]`));
    return undefined;
  }
  if (!resolved?.text.trim()) {
    diagnostics.push(diagnostic("warning", "context-export-session-source-unresolved", `Session source '${source.id}' has no resolved snapshot text; generate a context bundle before exporting session context`, `$.contextSources[${index}]`));
    return undefined;
  }
  if (options.mode === "dynamic") {
    diagnostics.push(diagnostic("warning", "context-export-session-source-snapshot", `Session source '${source.id}' is included as a static snapshot in a dynamic export`, `$.contextSources[${index}]`));
  }
  return sessionSnippetFromRecord(resolved, source.type);
}

function convertContextRecord(
  record: ContextSourceRecord,
  index: number,
  options: { mode: ContextExportMode; includeSessionContext: boolean; includeSensitiveContext: boolean },
  diagnostics: PromptContextExportDiagnostic[],
): PromptContextSourceInput | undefined {
  if (record.privacyClass === "sensitive" && !options.includeSensitiveContext) {
    diagnostics.push(diagnostic("warning", "context-export-sensitive-source-excluded", `Context record '${record.id}' was excluded because sensitive context was not explicitly included`, `$.contextBundle.sources[${index}]`));
    return undefined;
  }
  if (record.type === "manual-snippet") {
    if (!record.text.trim()) return undefined;
    return {
      kind: "inline-text",
      id: record.id,
      title: record.title,
      text: record.text,
      priority: record.priority,
      trust: "untrusted",
      privacy: record.privacyClass === "sensitive" ? "sensitive" : "normal",
      metadata: { workbenchSourceType: record.type, snapshotSha256: record.sha256, truncated: record.truncated },
    };
  }
  if (record.type === "session-tail" || record.type === "last-assistant-message") {
    if (!options.includeSessionContext) {
      diagnostics.push(diagnostic("warning", "context-export-session-source-excluded", `Session record '${record.id}' was excluded because session context was not explicitly included`, `$.contextBundle.sources[${index}]`));
      return undefined;
    }
    if (options.mode === "dynamic") diagnostics.push(diagnostic("warning", "context-export-session-source-snapshot", `Session record '${record.id}' is included as a static snapshot in a dynamic export`, `$.contextBundle.sources[${index}]`));
    return sessionSnippetFromRecord(record, record.type);
  }
  diagnostics.push(diagnostic("warning", "context-export-unsupported-workbench-source", `Workbench context record '${record.id}' has unsupported type '${record.type}'`, `$.contextBundle.sources[${index}]`));
  return undefined;
}

function sessionSnippetFromRecord(record: ContextSourceRecord, sourceType: ContextSource["type"]): PromptContextSourceInput {
  return {
    kind: "session-snippet",
    id: record.id,
    title: record.title,
    text: record.text,
    priority: record.priority,
    trust: "untrusted",
    privacy: record.privacyClass === "sensitive" ? "sensitive" : "unknown",
    uri: `prompt-workbench:context/${record.id}`,
    metadata: { workbenchSourceType: sourceType, snapshotSha256: record.sha256, truncated: record.truncated },
  };
}

async function readArtifactFromFileService(ref: PromptArtifactRef, maxBytes: number | undefined, root: string): Promise<{ content?: string; sha256?: string; sizeBytes?: number; truncated?: boolean } | undefined> {
  if (ref.content !== undefined) {
    const content = truncateByBytes(ref.content, maxBytes);
    return { content: content.text, sha256: sha256Hex(content.text), sizeBytes: Buffer.byteLength(content.text, "utf8"), truncated: content.truncated };
  }
  if (!ref.path) return undefined;
  const path = isAbsolute(ref.path) ? ref.path : resolve(root, ref.path);
  const content = await readFile(path, "utf8");
  const truncated = truncateByBytes(content, maxBytes);
  return { content: truncated.text, sha256: sha256Hex(truncated.text), sizeBytes: Buffer.byteLength(truncated.text, "utf8"), truncated: truncated.truncated };
}

function resolveArtifactContent(ref: PromptArtifactRef, readTextFile: (path: string) => string): string | undefined {
  if (ref.content !== undefined) return ref.content;
  if (ref.path) return readTextFile(ref.path);
  return undefined;
}

function truncateByBytes(value: string, maxBytes: number | undefined): { text: string; truncated: boolean } {
  if (maxBytes === undefined || Buffer.byteLength(value, "utf8") <= maxBytes) return { text: value, truncated: false };
  return { text: Buffer.from(value).subarray(0, maxBytes).toString("utf8"), truncated: true };
}

function priorityFromRecord(record: ContextSourceRecord | undefined, index: number): number {
  return record?.priority ?? index + 1;
}

function enabledContextSourceCount(sources: ContextSource[]): number {
  return sources.filter(source => source.enabled).length;
}

function isSessionSourceInput(source: PromptContextSourceInput): boolean {
  return source.kind === "session-snippet";
}

function privacyModeForResult(input: { inlineIncluded: boolean; sessionIncluded: number; sensitiveIncluded: number }): PromptContextExportPrivacyMode {
  if (input.sensitiveIncluded > 0) return "include-sensitive-context";
  if (input.sessionIncluded > 0) return "include-session-context";
  if (input.inlineIncluded) return "include-inline-text";
  return "hashes-only";
}

function diagnostic(severity: PromptContextExportDiagnostic["severity"], code: string, message: string, path?: string): PromptContextExportDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}) };
}
