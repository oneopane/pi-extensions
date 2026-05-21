import { promptDiagnostic, type PromptRenderDiagnostic } from "../diagnostics";
import { byteLength, byteTruncate, sha256Hex, stableHash } from "../hash";
import { computeExcerptSha256, expandLineRanges, mergeLineRanges, normalizeAllowedPath, renderLineNumberedExcerpt, sourceIdFromParts, splitTextLines, validateLineRanges } from "./file-slices";
import { renderPromptContextBundle } from "./renderer";
import { PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION, type PromptArtifactContextSourceInput, type PromptContextBuildOptions, type PromptContextBundle, type PromptContextFileServices, type PromptContextOmittedSourceRecord, type PromptContextSourceInput, type PromptContextSourceRecord } from "./types";

interface ResolvedWithOrder extends PromptContextSourceRecord { insertionOrder: number }
interface OmittedWithOrder extends PromptContextOmittedSourceRecord { insertionOrder: number }

export function createPromptContextBundle(options: PromptContextBuildOptions = {}): PromptContextBundleBuilder {
  return new PromptContextBundleBuilder(options);
}

export class PromptContextBundleBuilder {
  private readonly sources: PromptContextSourceInput[] = [];

  constructor(private readonly options: PromptContextBuildOptions = {}) {}

  addSource(source: PromptContextSourceInput): this {
    this.sources.push(source);
    return this;
  }

  addFileSlice(path: string, options: Omit<Extract<PromptContextSourceInput, { kind: "file-slice" }>, "kind" | "path">): this {
    return this.addSource({ kind: "file-slice", path, ...options });
  }

  addFileSlices(sources: Array<Omit<Extract<PromptContextSourceInput, { kind: "file-slice" }>, "kind">>): this {
    for (const source of sources) this.addSource({ kind: "file-slice", ...source });
    return this;
  }

  addInlineText(input: Omit<Extract<PromptContextSourceInput, { kind: "inline-text" }>, "kind">): this {
    return this.addSource({ kind: "inline-text", ...input });
  }

  addSessionSnippet(input: Omit<Extract<PromptContextSourceInput, { kind: "session-snippet" }>, "kind">): this {
    return this.addSource({ kind: "session-snippet", ...input });
  }

  addArtifactRef(input: Omit<PromptArtifactContextSourceInput, "kind">): this {
    return this.addSource({ kind: "artifact-ref", ...input });
  }

  async build(services: PromptContextFileServices): Promise<PromptContextBundle> {
    return buildPromptContextBundle(this.sources, this.options, services);
  }
}

export async function buildPromptContextBundle(sources: PromptContextSourceInput[], options: PromptContextBuildOptions = {}, services: PromptContextFileServices): Promise<PromptContextBundle> {
  const diagnostics: PromptRenderDiagnostic[] = [];
  const resolved: ResolvedWithOrder[] = [];
  const omitted: OmittedWithOrder[] = [];

  for (const [index, source] of sources.entries()) {
    if (source.enabled === false) {
      omitted.push({ ...omitFromSource(source, index, "disabled", "Source was disabled"), insertionOrder: index });
      continue;
    }
    try {
      const record = await resolvePromptContextSource(source, index, options, services, diagnostics);
      if ("reason" in record) omitted.push({ ...record, insertionOrder: index });
      else resolved.push({ ...record, insertionOrder: index });
    } catch (error) {
      diagnostics.push(promptDiagnostic("error", "read-error", error instanceof Error ? error.message : String(error), { path: `$.sources[${index}]`, refId: source.id }));
      omitted.push({ ...omitFromSource(source, index, "read-error", error instanceof Error ? error.message : String(error)), insertionOrder: index });
    }
  }

  resolved.sort(compareResolvedOrder);
  omitted.sort(compareOmittedOrder);

  let active = resolved;
  let omittedRecords = omitted;
  const budget = options.budget ?? {};
  const renderOptions = { ...(options.renderer ?? {}) };
  let provisional = makeBundle(active, omittedRecords, options, diagnostics, sources);
  let renderResult = renderPromptContextBundle(provisional, renderOptions);

  if (budget.maxBytes !== undefined && renderResult.byteLength > budget.maxBytes) {
    const policy = budget.onBundleOverBudget ?? "omit-sources";
    if (policy === "error") diagnostics.push(promptDiagnostic("error", "budget-exceeded", `Context bundle exceeded ${budget.maxBytes} bytes`, { path: "$.render" }));
    if (policy === "truncate" || policy === "error") {
      renderResult = renderPromptContextBundle(provisional, { ...renderOptions, maxBytes: budget.maxBytes });
    } else {
      while (active.length > 0 && renderResult.byteLength > budget.maxBytes) {
        const removed = active[active.length - 1]!;
        active = active.slice(0, -1);
        omittedRecords = [...omittedRecords, { kind: removed.kind, id: removed.id, title: removed.title, path: removed.path, reason: "budget-exhausted", message: `Omitted to fit bundle budget ${budget.maxBytes} bytes`, priority: removed.priority, trust: removed.trust, requestedRanges: removed.requestedRanges, metadata: removed.metadata, insertionOrder: removed.insertionOrder }];
        provisional = makeBundle(active, omittedRecords, options, diagnostics, sources);
        renderResult = renderPromptContextBundle(provisional, renderOptions);
      }
    }
  }

  const finalBundle = makeBundle(active, omittedRecords, options, diagnostics, sources);
  finalBundle.render = renderResult;
  finalBundle.provenance.outputSha256 = renderResult.sha256;
  finalBundle.provenance.outputBytes = renderResult.byteLength;
  finalBundle.budget.renderedBytes = renderResult.byteLength;
  finalBundle.budget.truncated = Boolean(renderResult.truncated || active.some(source => source.truncated));
  finalBundle.budget.omittedCount = omittedRecords.length;
  finalBundle.manifest.outputSha256 = renderResult.sha256;
  finalBundle.manifest.outputBytes = renderResult.byteLength;
  finalBundle.manifest.truncations = active.filter(source => source.truncated).map(source => ({ path: `$.sources.${source.id}`, refId: source.id, originalBytes: source.bytes.originalBytes, renderedBytes: source.bytes.renderedBytes, maxBytes: source.maxBytes ?? budget.perSourceMaxBytes ?? 0, marker: "\n[truncated]" }));
  finalBundle.manifest.diagnostics = diagnostics;
  return finalBundle;
}

export async function resolvePromptContextSources(sources: PromptContextSourceInput[], options: PromptContextBuildOptions = {}, services: PromptContextFileServices): Promise<{ sources: PromptContextSourceRecord[]; omittedSources: PromptContextOmittedSourceRecord[]; diagnostics: PromptRenderDiagnostic[] }> {
  const bundle = await buildPromptContextBundle(sources, options, services);
  return { sources: bundle.sources, omittedSources: bundle.omittedSources, diagnostics: bundle.diagnostics };
}

async function resolvePromptContextSource(source: PromptContextSourceInput, index: number, options: PromptContextBuildOptions, services: PromptContextFileServices, diagnostics: PromptRenderDiagnostic[]): Promise<ResolvedWithOrder | OmittedWithOrder> {
  const priority = source.priority ?? 0;
  const trust = source.trust ?? "untrusted";
  const id = source.id ?? sourceIdFromParts(source.kind, index, source);
  const maxBytes = source.maxBytes ?? options.budget?.perSourceMaxBytes;
  if (source.kind === "file-slice") {
    const rangeValidation = validateLineRanges(source.ranges, `$.sources[${index}].ranges`);
    if (!rangeValidation.ok) {
      for (const issue of rangeValidation.issues) diagnostics.push(promptDiagnostic("error", issue.code, issue.message, { path: issue.path, refId: id }));
      return { ...omitFromSource(source, index, "invalid-range", rangeValidation.issues[0]?.message ?? "Invalid range"), id, insertionOrder: index };
    }
    const root = source.root ?? options.root;
    const normalized = normalizeAllowedPath(source.path, root);
    if ("reason" in normalized) {
      diagnostics.push(promptDiagnostic("error", "path-outside-root", normalized.reason, { path: `$.sources[${index}].path`, refId: id }));
      return { ...omitFromSource(source, index, "path-outside-root", normalized.reason), id, insertionOrder: index };
    }
    const servicePath = services.resolvePath ? await services.resolvePath(source.path, root) : normalized.path;
    let text: string;
    try {
      text = await services.readTextFile(servicePath);
    } catch (error) {
      diagnostics.push(promptDiagnostic("error", "read-error", error instanceof Error ? error.message : String(error), { path: `$.sources[${index}].path`, refId: id }));
      return { ...omitFromSource(source, index, "read-error", error instanceof Error ? error.message : String(error)), id, insertionOrder: index };
    }
    if (!text) return { ...omitFromSource(source, index, "empty-source", "File content is empty"), id, insertionOrder: index };
    const lines = splitTextLines(text);
    if (source.ranges.some(range => range.startLine > lines.length || range.endLine > lines.length)) {
      diagnostics.push(promptDiagnostic("error", "invalid-range", `Range exceeds file line count ${lines.length}`, { path: `$.sources[${index}].ranges`, refId: id }));
      return { ...omitFromSource(source, index, "invalid-range", `Range exceeds file line count ${lines.length}`), id, insertionOrder: index };
    }
    const expandedRanges = expandLineRanges(source.ranges, { contextLines: source.contextLines, totalLines: lines.length });
    const mergedRanges = mergeLineRanges(expandedRanges, { mergeGapLines: source.mergeGapLines });
    const rendered = options.budget?.onSourceOverBudget === "omit" && maxBytes !== undefined
      ? renderLineNumberedExcerpt(lines, mergedRanges, { lineNumbers: options.renderer?.lineNumbers !== false })
      : renderLineNumberedExcerpt(lines, mergedRanges, { lineNumbers: options.renderer?.lineNumbers !== false, maxBytes, truncationMarker: "\n[truncated]" });
    if (maxBytes !== undefined && options.budget?.onSourceOverBudget === "omit" && rendered.originalBytes > maxBytes) return { ...omitFromSource(source, index, "budget-exhausted", `Source exceeded per-source budget ${maxBytes} bytes`), id, insertionOrder: index };
    if (rendered.truncated) diagnostics.push(promptDiagnostic(options.budget?.onSourceOverBudget === "error" ? "error" : "warning", "content-truncated", `Source '${id}' truncated to ${maxBytes} bytes`, { path: `$.sources[${index}]`, refId: id }));
    const fullFileSha256 = sha256Hex(text);
    const freshness = source.expectedSha256 ? (source.expectedSha256 === fullFileSha256 ? "fresh" : "changed") : "unchecked";
    const stat = await services.statFile?.(servicePath);
    return { kind: source.kind, id, title: source.title, path: normalized.displayPath, root, language: source.language, priority, trust, privacy: source.privacy, requestedRanges: source.ranges.map(range => ({ ...range })), expandedRanges, mergedRanges, lineCount: lines.length, content: text, renderedContent: rendered.text, truncated: rendered.truncated, bytes: { originalBytes: rendered.originalBytes, renderedBytes: rendered.renderedBytes, fileBytes: stat?.sizeBytes ?? byteLength(text) }, provenance: { sha256: sha256Hex(rendered.text), fullFileSha256, excerptSha256: computeExcerptSha256(lines, mergedRanges), freshness }, metadata: source.metadata, maxBytes, insertionOrder: index } as ResolvedWithOrder & { maxBytes?: number };
  }

  if (source.kind === "inline-text" || source.kind === "session-snippet") {
    if (!source.text) return { ...omitFromSource(source, index, "empty-source", "Source text is empty"), id, insertionOrder: index };
    const rendered = truncateTextForSource(source.text, maxBytes, options.budget?.onSourceOverBudget);
    if (maxBytes !== undefined && options.budget?.onSourceOverBudget === "omit" && rendered.truncated) return { ...omitFromSource(source, index, "budget-exhausted", `Source exceeded per-source budget ${maxBytes} bytes`), id, insertionOrder: index };
    if (rendered.truncated) diagnostics.push(promptDiagnostic(options.budget?.onSourceOverBudget === "error" ? "error" : "warning", "content-truncated", `Source '${id}' truncated to ${maxBytes} bytes`, { path: `$.sources[${index}]`, refId: id }));
    return { kind: source.kind, id, title: source.title, uri: source.uri, language: source.kind === "inline-text" ? source.language : undefined, priority, trust, privacy: source.privacy, content: source.text, renderedContent: rendered.text, truncated: rendered.truncated, bytes: { originalBytes: rendered.originalBytes, renderedBytes: rendered.renderedBytes }, provenance: { sha256: sha256Hex(rendered.text), contentSha256: sha256Hex(source.text), freshness: "unchecked" }, metadata: source.metadata, maxBytes, insertionOrder: index } as ResolvedWithOrder & { maxBytes?: number };
  }

  if (source.kind === "artifact-ref") {
    const include = source.include ?? "metadata";
    const metadata = renderArtifactMetadata(source.artifact);
    let content = metadata;
    if (include === "content") {
      const resolved = source.artifact.content !== undefined ? { content: source.artifact.content } : await services.readArtifact?.(source.artifact, maxBytes ?? source.artifact.maxBytes);
      content = resolved?.content ?? metadata;
      if (!resolved?.content) diagnostics.push(promptDiagnostic("warning", "artifact-unavailable", "Artifact content is unavailable; rendered metadata instead", { path: `$.sources[${index}].artifact`, refId: id }));
    }
    const rendered = truncateTextForSource(content, maxBytes, options.budget?.onSourceOverBudget);
    if (maxBytes !== undefined && options.budget?.onSourceOverBudget === "omit" && rendered.truncated) return { ...omitFromSource(source, index, "budget-exhausted", `Source exceeded per-source budget ${maxBytes} bytes`), id, insertionOrder: index };
    return { kind: source.kind, id, title: source.title ?? source.artifact.title, path: source.artifact.path, uri: source.artifact.uri, priority, trust, privacy: source.privacy, content, renderedContent: rendered.text, truncated: rendered.truncated, bytes: { originalBytes: rendered.originalBytes, renderedBytes: rendered.renderedBytes, fileBytes: source.artifact.sizeBytes }, provenance: { sha256: sha256Hex(rendered.text), contentSha256: source.artifact.sha256 ?? sha256Hex(content), freshness: "unchecked" }, artifact: source.artifact, metadata: source.metadata, maxBytes, insertionOrder: index } as ResolvedWithOrder & { maxBytes?: number };
  }

  return { kind: "unknown", id, reason: "validation-error", message: "Unsupported source kind", priority, trust, insertionOrder: index };
}

function truncateTextForSource(text: string, maxBytes: number | undefined, policy: string | undefined): { text: string; originalBytes: number; renderedBytes: number; truncated: boolean } {
  const originalBytes = byteLength(text);
  if (maxBytes === undefined || originalBytes <= maxBytes) return { text, originalBytes, renderedBytes: originalBytes, truncated: false };
  if (policy === "omit") return { text: "", originalBytes, renderedBytes: 0, truncated: true };
  const marker = "\n[truncated]";
  const markerBytes = byteLength(marker);
  const truncated = byteTruncate(text, Math.max(0, maxBytes - markerBytes)).text + (markerBytes <= maxBytes ? marker : "");
  return { text: truncated, originalBytes, renderedBytes: byteLength(truncated), truncated: true };
}

function makeBundle(sources: ResolvedWithOrder[], omittedSources: OmittedWithOrder[], options: PromptContextBuildOptions, diagnostics: PromptRenderDiagnostic[], sourceInputs: PromptContextSourceInput[]): PromptContextBundle {
  const cleanSources = sources.map(({ insertionOrder: _insertionOrder, ...source }) => source);
  const cleanOmitted = omittedSources.map(({ insertionOrder: _insertionOrder, ...source }) => source);
  const inputHash = stableHash(sourceInputs);
  const optionsHash = stableHash({ ...options, generatedAt: undefined });
  const originalBytes = cleanSources.reduce((sum, source) => sum + source.bytes.originalBytes, 0);
  return {
    schemaVersion: PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION,
    id: options.id ?? `context-${inputHash.slice(0, 12)}`,
    title: options.title,
    description: options.description,
    trust: "untrusted",
    root: options.root,
    sources: cleanSources,
    omittedSources: cleanOmitted,
    budget: { maxBytes: options.budget?.maxBytes, perSourceMaxBytes: options.budget?.perSourceMaxBytes, originalBytes, renderedBytes: cleanSources.reduce((sum, source) => sum + source.bytes.renderedBytes, 0), truncated: cleanSources.some(source => source.truncated), omittedCount: cleanOmitted.length },
    diagnostics,
    provenance: { inputHash, optionsHash, root: options.root, generatedAt: options.generatedAt },
    manifest: { schemaVersion: PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION, inputHash, optionsHash, sourceRecords: cleanSources.map(({ content: _content, renderedContent: _renderedContent, ...source }) => source), omittedSourceRecords: cleanOmitted, truncations: [], diagnostics },
    metadata: options.metadata,
  };
}

function omitFromSource(source: PromptContextSourceInput, index: number, reason: PromptContextOmittedSourceRecord["reason"], message: string): PromptContextOmittedSourceRecord {
  return { kind: source.kind, id: source.id ?? sourceIdFromParts(source.kind, index, source), title: source.title, path: "path" in source ? source.path : "artifact" in source ? source.artifact.path : undefined, reason, message, priority: source.priority ?? 0, trust: source.trust, requestedRanges: "ranges" in source ? source.ranges : undefined, metadata: source.metadata };
}

function compareResolvedOrder(left: ResolvedWithOrder, right: ResolvedWithOrder): number {
  return right.priority - left.priority || left.insertionOrder - right.insertionOrder;
}

function compareOmittedOrder(left: OmittedWithOrder, right: OmittedWithOrder): number {
  return right.priority - left.priority || left.insertionOrder - right.insertionOrder;
}

function renderArtifactMetadata(ref: { type: string; id?: string; title?: string; path?: string; uri?: string; sha256?: string; sizeBytes?: number; trust?: string }): string {
  return [`type=${ref.type}`, ref.id && `id=${ref.id}`, ref.title && `title=${ref.title}`, ref.path && `path=${ref.path}`, ref.uri && `uri=${ref.uri}`, ref.sha256 && `sha256=${ref.sha256}`, ref.sizeBytes !== undefined && `sizeBytes=${ref.sizeBytes}`, ref.trust && `trust=${ref.trust}`].filter(Boolean).join(" ");
}
