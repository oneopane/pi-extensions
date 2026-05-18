import type { PromptArtifactRef, PromptResolvedArtifact } from "./artifacts";
import { evaluatePromptCondition, validatePromptCondition } from "./conditions";
import { promptDiagnostic, type PromptRenderDiagnostic } from "./diagnostics";
import type { PromptMaterialFragment } from "./fragments";
import { byteLength, byteTruncate, sha256Hex, stableHash } from "./hash";
import { PROMPT_RENDERER_VERSION, type PromptRenderManifest, type PromptRenderTruncation } from "./manifest";
import { PROMPT_RENDER_CONTEXT_SCHEMA_VERSION, PROMPT_RENDER_MANIFEST_SCHEMA_VERSION, type Json } from "./types";

export interface PromptRenderContext {
  schemaVersion?: typeof PROMPT_RENDER_CONTEXT_SCHEMA_VERSION;
  input?: Json;
  variables?: Record<string, Json>;
  options?: Record<string, Json>;
  refs?: Record<string, PromptMaterialFragment>;
  artifacts?: Record<string, PromptArtifactRef>;
  budgets?: {
    maxBytes?: number;
    maxContextBytes?: number;
    defaultFragmentMaxBytes?: number;
  };
  policy?: {
    onMissingRef?: "warn" | "error" | "omit";
    onBudgetExceeded?: "truncate" | "error" | "omit";
    trustMode?: "mark-untrusted" | "omit-untrusted" | "allow";
  };
}

export interface PromptRenderServices {
  resolveRef?: (id: string) => Promise<PromptMaterialFragment | undefined> | PromptMaterialFragment | undefined;
  readArtifact?: (ref: PromptArtifactRef, maxBytes?: number) => Promise<PromptResolvedArtifact> | PromptResolvedArtifact;
}

export interface PromptRenderResult {
  text: string;
  diagnostics: PromptRenderDiagnostic[];
  manifest: PromptRenderManifest;
}

interface RenderState {
  diagnostics: PromptRenderDiagnostic[];
  artifactRefs: PromptArtifactRef[];
  truncations: PromptRenderTruncation[];
  refStack: string[];
}

export async function materializePrompt(
  fragment: PromptMaterialFragment,
  context: PromptRenderContext = {},
  services: PromptRenderServices = {},
): Promise<PromptRenderResult> {
  const state: RenderState = { diagnostics: [], artifactRefs: [], truncations: [], refStack: [] };
  const rendered = await renderFragment(fragment, context, services, state, "$root");
  const text = applyRootBudget(rendered, context, state);
  const diagnostics = state.diagnostics;
  const manifest: PromptRenderManifest = {
    schemaVersion: PROMPT_RENDER_MANIFEST_SCHEMA_VERSION,
    rendererVersion: PROMPT_RENDERER_VERSION,
    inputHash: context.input === undefined ? undefined : stableHash(context.input),
    optionsHash: context.options === undefined ? undefined : stableHash(context.options),
    outputSha256: sha256Hex(text),
    outputBytes: byteLength(text),
    // Fragment-only materialization has no root asset/asset refs yet. Recipe and asset phases will populate these fields.
    assetRefs: [],
    artifactRefs: state.artifactRefs,
    truncations: state.truncations,
    diagnostics,
  };
  return { text, diagnostics, manifest };
}

async function renderFragment(
  fragment: PromptMaterialFragment,
  context: PromptRenderContext,
  services: PromptRenderServices,
  state: RenderState,
  path: string,
): Promise<string> {
  if (!fragment || typeof fragment !== "object" || typeof (fragment as { kind?: unknown }).kind !== "string") {
    return invalidFragment(state, path, "Unsupported prompt fragment shape");
  }

  switch (fragment.kind) {
    case "text": return typeof fragment.text === "string"
      ? fragment.text
      : invalidFragment(state, `${path}.text`, "Text fragment text must be a string");
    case "compose": {
      if (!Array.isArray(fragment.fragments)) return invalidFragment(state, `${path}.fragments`, "Compose fragment fragments must be an array");
      if (fragment.separator !== undefined && typeof fragment.separator !== "string") return invalidFragment(state, `${path}.separator`, "Compose fragment separator must be a string");
      return joinRendered(await renderChildren(fragment.fragments, context, services, state, path), fragment.separator ?? "\n\n");
    }
    case "join": {
      if (!Array.isArray(fragment.fragments)) return invalidFragment(state, `${path}.fragments`, "Join fragment fragments must be an array");
      if (typeof fragment.separator !== "string") return invalidFragment(state, `${path}.separator`, "Join fragment separator must be a string");
      return joinRendered(await renderChildren(fragment.fragments, context, services, state, path), fragment.separator);
    }
    case "section": {
      if (typeof fragment.title !== "string" || !fragment.title.trim()) return invalidFragment(state, `${path}.title`, "Section fragment title must be a non-empty string");
      if (!Array.isArray(fragment.fragments)) return invalidFragment(state, `${path}.fragments`, "Section fragment fragments must be an array");
      const body = joinRendered(await renderChildren(fragment.fragments, context, services, state, path), "\n\n");
      if (!body.trim()) return "";
      const level = normalizeHeadingLevel(fragment.level, state, `${path}.level`);
      return `${"#".repeat(level)} ${fragment.title}\n\n${body}`;
    }
    case "ref": {
      if (typeof fragment.id !== "string" || !fragment.id.trim()) return invalidFragment(state, `${path}.id`, "Ref fragment id must be a non-empty string");
      if (fragment.optional !== undefined && typeof fragment.optional !== "boolean") return invalidFragment(state, `${path}.optional`, "Ref fragment optional must be a boolean");
      return renderRef(fragment.id, Boolean(fragment.optional), context, services, state, path);
    }
    case "firstAvailable": {
      if (!Array.isArray(fragment.fragments)) return invalidFragment(state, `${path}.fragments`, "FirstAvailable fragment fragments must be an array");
      for (const [index, child] of fragment.fragments.entries()) {
        const rendered = await renderFragment(child, context, services, state, `${path}.fragments[${index}]`);
        if (rendered.trim()) return rendered;
      }
      return "";
    }
    case "dedupe": {
      if (!Array.isArray(fragment.fragments)) return invalidFragment(state, `${path}.fragments`, "Dedupe fragment fragments must be an array");
      const seen = new Set<string>();
      const rendered = [];
      for (const [index, child] of fragment.fragments.entries()) {
        const text = await renderFragment(child, context, services, state, `${path}.fragments[${index}]`);
        if (!text.trim() || seen.has(text)) continue;
        seen.add(text);
        rendered.push(text);
      }
      return rendered.join("\n\n");
    }
    case "truncate": {
      if (!isNonNegativeFiniteNumber(fragment.maxBytes)) return invalidFragment(state, `${path}.maxBytes`, "Truncate fragment maxBytes must be a non-negative finite number");
      if (fragment.marker !== undefined && typeof fragment.marker !== "string") return invalidFragment(state, `${path}.marker`, "Truncate fragment marker must be a string");
      const rendered = await renderFragment(fragment.fragment, context, services, state, `${path}.fragment`);
      return truncateText(rendered, fragment.maxBytes, fragment.marker ?? "\n[truncated]", state, path);
    }
    case "artifact": {
      if (!isPromptArtifactRef(fragment.ref)) return invalidFragment(state, `${path}.ref`, "Artifact fragment ref must be an object with a valid type");
      const include = fragment.include ?? "metadata";
      if (include !== "metadata" && include !== "content") return invalidFragment(state, `${path}.include`, "Artifact fragment include must be 'metadata' or 'content'");
      if (fragment.maxBytes !== undefined && !isNonNegativeFiniteNumber(fragment.maxBytes)) return invalidFragment(state, `${path}.maxBytes`, "Artifact fragment maxBytes must be a non-negative finite number");
      return renderArtifact(fragment.ref, include, fragment.maxBytes, services, state, path);
    }
    case "when": {
      const conditionIssues = validatePromptCondition(fragment.condition, `${path}.condition`).issues;
      if (conditionIssues.length > 0) return invalidFragment(state, conditionIssues[0]!.path, conditionIssues[0]!.message);
      return evaluatePromptCondition(fragment.condition, context)
        ? renderFragment(fragment.fragment, context, services, state, `${path}.fragment`)
        : "";
    }
    default: {
      const kind = (fragment as { kind?: unknown }).kind;
      return invalidFragment(state, path, `Unsupported prompt fragment kind '${String(kind)}'`);
    }
  }
}

async function renderChildren(
  fragments: PromptMaterialFragment[],
  context: PromptRenderContext,
  services: PromptRenderServices,
  state: RenderState,
  path: string,
): Promise<string[]> {
  const rendered: string[] = [];
  for (const [index, child] of fragments.entries()) {
    rendered.push(await renderFragment(child, context, services, state, `${path}.fragments[${index}]`));
  }
  return rendered;
}

function joinRendered(parts: string[], separator: string): string {
  return parts.filter(part => part.trim().length > 0).join(separator);
}

async function renderRef(
  id: string,
  optional: boolean,
  context: PromptRenderContext,
  services: PromptRenderServices,
  state: RenderState,
  path: string,
): Promise<string> {
  if (state.refStack.includes(id)) {
    state.diagnostics.push(promptDiagnostic("error", "cycle-detected", `Cycle detected while resolving prompt ref '${id}'`, { path, refId: id }));
    return "";
  }
  const resolved = context.refs?.[id] ?? await services.resolveRef?.(id);
  if (!resolved) {
    const policy = context.policy?.onMissingRef ?? "warn";
    if (!optional && policy !== "omit") {
      state.diagnostics.push(promptDiagnostic(policy === "error" ? "error" : "warning", "unknown-ref", `Unknown prompt ref '${id}'`, { path, refId: id }));
    }
    return "";
  }
  state.refStack.push(id);
  try {
    return await renderFragment(resolved, context, services, state, `${path}.ref(${id})`);
  } finally {
    state.refStack.pop();
  }
}

async function renderArtifact(
  ref: PromptArtifactRef,
  include: "metadata" | "content",
  maxBytes: number | undefined,
  services: PromptRenderServices,
  state: RenderState,
  path: string,
): Promise<string> {
  state.artifactRefs.push(ref);
  if (include === "metadata") return renderArtifactMetadata(ref);

  const resolved = ref.content !== undefined
    ? { ref, content: ref.content, mimeType: ref.mimeType, sha256: ref.sha256, sizeBytes: ref.sizeBytes }
    : await services.readArtifact?.(ref, maxBytes ?? ref.maxBytes);

  if (!resolved?.content) {
    state.diagnostics.push(promptDiagnostic("warning", "artifact-unavailable", "Artifact content is unavailable", { path, refId: ref.id }));
    return renderArtifactMetadata(ref);
  }

  const limit = maxBytes ?? ref.maxBytes;
  if (limit === undefined) return resolved.content;
  if (!isNonNegativeFiniteNumber(limit)) return invalidFragment(state, `${path}.maxBytes`, "Artifact content maxBytes must be a non-negative finite number", ref.id);
  return truncateText(resolved.content, limit, "\n[truncated]", state, path, ref.id);
}

function renderArtifactMetadata(ref: PromptArtifactRef): string {
  const fields = [
    `type=${ref.type}`,
    ref.id ? `id=${ref.id}` : "",
    ref.title ? `title=${ref.title}` : "",
    ref.path ? `path=${ref.path}` : "",
    ref.uri ? `uri=${ref.uri}` : "",
    ref.mimeType ? `mimeType=${ref.mimeType}` : "",
    ref.sha256 ? `sha256=${ref.sha256}` : "",
    ref.sizeBytes !== undefined ? `sizeBytes=${ref.sizeBytes}` : "",
    ref.trust ? `trust=${ref.trust}` : "",
  ].filter(Boolean).join(" ");
  return `[artifact ${fields}]`;
}

function truncateText(text: string, maxBytes: number, marker: string, state: RenderState, path: string, refId?: string): string {
  const originalBytes = byteLength(text);
  if (originalBytes <= maxBytes) return text;
  const markerBytes = byteLength(marker);
  const budgetForText = Math.max(0, maxBytes - markerBytes);
  const truncated = byteTruncate(text, budgetForText).text + (markerBytes <= maxBytes ? marker : "");
  const renderedBytes = byteLength(truncated);
  state.truncations.push({ path, refId, originalBytes, renderedBytes, maxBytes, marker });
  state.diagnostics.push(promptDiagnostic("warning", "content-truncated", `Content truncated to ${maxBytes} bytes`, { path, refId }));
  return truncated;
}

function applyRootBudget(text: string, context: PromptRenderContext, state: RenderState): string {
  const maxBytes = context.budgets?.maxBytes;
  if (maxBytes === undefined || byteLength(text) <= maxBytes) return text;
  if (!isNonNegativeFiniteNumber(maxBytes)) {
    state.diagnostics.push(promptDiagnostic("error", "budget-exceeded", `Rendered prompt root budget is invalid: ${String(maxBytes)}`, { path: "$root" }));
    return text;
  }
  const policy = context.policy?.onBudgetExceeded ?? "truncate";
  if (policy === "omit") {
    state.diagnostics.push(promptDiagnostic("warning", "budget-exceeded", `Rendered prompt exceeded ${maxBytes} bytes and was omitted`, { path: "$root" }));
    return "";
  }
  if (policy === "error") {
    state.diagnostics.push(promptDiagnostic("error", "budget-exceeded", `Rendered prompt exceeded ${maxBytes} bytes`, { path: "$root" }));
    return text;
  }
  state.diagnostics.push(promptDiagnostic("warning", "budget-exceeded", `Rendered prompt exceeded ${maxBytes} bytes and was truncated`, { path: "$root" }));
  return truncateText(text, maxBytes, "\n[truncated]", state, "$root");
}

function invalidFragment(state: RenderState, path: string, message: string, refId?: string): string {
  state.diagnostics.push(promptDiagnostic("error", "unsupported-fragment", message, { path, refId }));
  return "";
}

function normalizeHeadingLevel(value: unknown, state: RenderState, path: string): 1 | 2 | 3 | 4 | 5 | 6 {
  if (value === undefined) return 2;
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6) return value as 1 | 2 | 3 | 4 | 5 | 6;
  state.diagnostics.push(promptDiagnostic("error", "unsupported-fragment", "Section fragment level must be an integer from 1 to 6", { path }));
  return 2;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPromptArtifactRef(value: unknown): value is PromptArtifactRef {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const type = (value as { type?: unknown }).type;
  return type === "inline" || type === "file" || type === "session" || type === "artifact" || type === "context";
}
