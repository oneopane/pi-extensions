import { getSupportedThinkingLevels, type Model } from "@earendil-works/pi-ai";
import {
  type CreateAgentSessionOptions,
  type ModelRegistry,
  resolveCliModel,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { AgentToolMode } from "./loop-types.js";
import { sha256Json } from "./stable-json.js";
import { toolNamesForMode } from "./tool-modes.js";

const BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;
type ResolvedThinkingLevel = NonNullable<CreateAgentSessionOptions["thinkingLevel"]>;

/** A catalog is internal runtime configuration, never a workflow-script tool allowlist. */
export interface WorkflowToolCatalogEntry {
  /** Missing modes means the known tool is deliberately unclassified. */
  modes?: readonly AgentToolMode[];
}

export interface WorkflowToolCatalog {
  entries?: Readonly<Record<string, WorkflowToolCatalogEntry>>;
  version?: string;
}

export interface WorkflowExecutionRequest {
  executionProfile?: string;
  model?: string;
  thinkingLevel?: string;
  mode?: AgentToolMode;
  /** Internal catalog requirement IDs, not arbitrary session tool grants. */
  requiredTools?: readonly string[];
}

export interface WorkflowExecutionProfileDefinition {
  model?: string;
  thinkingLevel?: string;
  mode?: AgentToolMode;
  /** Internal catalog requirement IDs admitted only when classified for the selected mode. */
  requiredTools?: readonly string[];
}

export interface WorkflowExecutionDefaults extends WorkflowExecutionProfileDefinition {
  executionProfile?: string;
}

export interface WorkflowToolIdentity {
  name: string;
  source: string;
}

export interface WorkflowExecutionResolutionError {
  code:
    | "unknown_profile"
    | "invalid_thinking_level"
    | "invalid_model_reference"
    | "conflicting_thinking_request"
    | "ambiguous_model"
    | "unknown_model"
    | "model_unavailable"
    | "model_unauthenticated"
    | "unsupported_thinking_level"
    | "unknown_tool"
    | "tool_unavailable"
    | "tool_unclassified"
    | "tool_denied_by_mode"
    | "tool_discovery_failed"
    | "tool_surface_mismatch"
    | "session_configuration_mismatch";
  tool?: string;
  mode?: AgentToolMode;
  expectedTools?: WorkflowToolIdentity[];
  actualTools?: WorkflowToolIdentity[];
  message: string;
  provenance?: WorkflowExecutionProvenance<WorkflowSelectedExecution | null>;
}

export interface WorkflowExecutionFailure {
  stage: "resolution" | "session" | "execution";
  code?: WorkflowExecutionResolutionError["code"];
  message: string;
}

export interface WorkflowEffectiveExecution {
  model?: string;
  thinkingLevel?: string;
  toolNames: string[];
  tools: WorkflowToolIdentity[];
}

export interface WorkflowSelectedExecution {
  executionProfile?: string;
  model?: string;
  thinkingLevel?: string;
  mode?: AgentToolMode;
  requiredTools: string[];
}

export interface WorkflowExecutionProvenance<
  TSelected extends WorkflowSelectedExecution | null = WorkflowSelectedExecution,
> {
  version: 1;
  requested: WorkflowExecutionRequest;
  /** Dimension-by-dimension selection after profile/default/parent precedence. */
  selected: TSelected;
  selectionReason: string;
  /** The deterministic policy selected before cache lookup/session creation. */
  toolPolicy: "legacy-discovery-v1" | "explicit-mode-v1";
  /** Complete known surface for explicit modes; legacy discovery is intentionally open-ended. */
  effectiveToolNames?: string[];
  /** Expected source identity for every explicit tool slot. */
  expectedTools?: WorkflowToolIdentity[];
  /** Actual Pi session configuration; null explicitly means no child session was verified. */
  effective: WorkflowEffectiveExecution | null;
  /** Structured failure attached without rewriting requested/selected state. */
  failure?: WorkflowExecutionFailure;
  toolEnvironmentFingerprint: string;
}

export interface ResolvedExecution {
  provenance: WorkflowExecutionProvenance;
  allowlist?: string[];
  expectedTools?: WorkflowToolIdentity[];
  excludeTools: string[];
  model?: Model<any>;
  thinkingLevel?: ResolvedThinkingLevel;
}

export interface ResolveExecutionOptions {
  schemaPresent?: boolean;
  availableToolNames?: readonly string[];
  availableTools?: readonly WorkflowToolIdentity[];
  catalog?: WorkflowToolCatalog;
  profiles?: Readonly<Record<string, WorkflowExecutionProfileDefinition>>;
  phaseDefaults?: WorkflowExecutionDefaults;
  workflowDefaults?: WorkflowExecutionDefaults;
  /** @deprecated Use workflowDefaults. */
  defaults?: WorkflowExecutionDefaults;
  parent?: WorkflowExecutionDefaults;
  modelRegistry?: ModelRegistry;
  parentModel?: Model<any>;
}

/**
 * Resolve the deterministic tool-policy portion of a workflow execution before
 * cache, artifact, session, or durable-action side effects. The caller supplies
 * known extension names because the resource loader is the authority on what is
 * installed for a particular session.
 */
export function resolveExecution(
  request: WorkflowExecutionRequest,
  options: ResolveExecutionOptions = {},
): ResolvedExecution {
  try {
    return resolveExecutionInternal(request, options);
  } catch (error) {
    attachResolutionFailure(error, request);
    throw error;
  }
}

function resolveExecutionInternal(
  request: WorkflowExecutionRequest,
  options: ResolveExecutionOptions = {},
): ResolvedExecution {
  const requested = stripUndefined(request);
  const workflowDefaults = options.workflowDefaults ?? options.defaults;
  const selectedProfile =
    request.executionProfile ??
    options.phaseDefaults?.executionProfile ??
    workflowDefaults?.executionProfile ??
    options.parent?.executionProfile;
  const profile = selectedProfile ? options.profiles?.[selectedProfile] : undefined;
  if (selectedProfile && !profile) {
    throw executionError("unknown_profile", `unknown workflow execution profile: ${selectedProfile}`);
  }
  const selectedModel =
    request.model ?? profile?.model ?? options.phaseDefaults?.model ?? workflowDefaults?.model ?? options.parent?.model;
  const selectedThinking =
    request.thinkingLevel ??
    profile?.thinkingLevel ??
    options.phaseDefaults?.thinkingLevel ??
    workflowDefaults?.thinkingLevel ??
    options.parent?.thinkingLevel;
  const mode =
    request.mode ?? profile?.mode ?? options.phaseDefaults?.mode ?? workflowDefaults?.mode ?? options.parent?.mode;
  const requiredTools = [
    ...new Set(
      request.requiredTools ??
        profile?.requiredTools ??
        options.phaseDefaults?.requiredTools ??
        workflowDefaults?.requiredTools ??
        options.parent?.requiredTools ??
        [],
    ),
  ].sort();
  const selected = stripUndefined({
    executionProfile: selectedProfile,
    model: selectedModel,
    thinkingLevel: selectedThinking,
    mode,
    requiredTools,
  }) as WorkflowExecutionProvenance["selected"];
  selected.requiredTools = requiredTools;
  const modelSelection = resolveModelSelection(
    selectedModel,
    selectedThinking,
    options.modelRegistry,
    options.parentModel,
    request.model === undefined && selectedModel !== undefined ? options.parentModel?.provider : undefined,
  );
  if (modelSelection.model) selected.model = `${modelSelection.model.provider}/${modelSelection.model.id}`;
  if (modelSelection.thinkingLevel) selected.thinkingLevel = modelSelection.thinkingLevel;
  const catalog = options.catalog;
  const catalogVersion = catalog?.version ?? "none";

  // Omitted mode intentionally keeps Pi discovery compatibility. `workflow`
  // remains denied so a workflow-created subagent cannot recurse.
  if (mode === undefined) {
    const requiredTool = requiredTools[0];
    if (requiredTool) {
      throw resolutionError(
        "tool_denied_by_mode",
        requiredTool,
        undefined,
        "legacy discovery mode cannot request catalog tools",
      );
    }
    const provenance = makeProvenance(requested, selected, "legacy-discovery-v1", undefined, catalogVersion);
    return {
      provenance,
      excludeTools: ["workflow"],
      model: modelSelection.model,
      thinkingLevel: modelSelection.thinkingLevel,
    };
  }

  const availableTools = new Map((options.availableTools ?? []).map((tool) => [tool.name, tool]));
  const sdkOverride = [...availableTools.values()].find(
    (tool) => BUILTIN_TOOL_NAMES.has(tool.name) && tool.source === "sdk",
  );
  if (sdkOverride) {
    throw toolSurfaceError([{ name: sdkOverride.name, source: "builtin" }], [sdkOverride]);
  }
  const available = new Set([...(options.availableToolNames ?? []), ...availableTools.keys()]);
  const extensionNames = Object.entries(catalog?.entries ?? {})
    .filter(
      ([name, entry]) =>
        !BUILTIN_TOOL_NAMES.has(name) &&
        name !== "workflow" &&
        name !== "structured_output" &&
        available.has(name) &&
        entry.modes?.includes(mode),
    )
    .map(([name]) => name);
  for (const name of requiredTools) {
    if (BUILTIN_TOOL_NAMES.has(name) || name === "workflow" || name === "structured_output") {
      throw resolutionError(
        "tool_denied_by_mode",
        name,
        mode,
        "reserved tools cannot be granted through the extension catalog",
      );
    }
    const entry = catalog?.entries?.[name];
    if (!entry) throw resolutionError("unknown_tool", name, mode, "tool is not present in the workflow catalog");
    if (!entry.modes) {
      throw resolutionError("tool_unclassified", name, mode, "catalog tool has no mode classification");
    }
    if (!entry.modes.includes(mode)) {
      throw resolutionError("tool_denied_by_mode", name, mode, "tool is not admitted by the selected mode");
    }
    if (!available.has(name)) {
      throw resolutionError(
        "tool_unavailable",
        name,
        mode,
        "catalog tool is not available in this session environment",
      );
    }
  }

  const effectiveToolNames = [
    ...new Set([...toolNamesForMode(mode), ...extensionNames, ...(options.schemaPresent ? ["structured_output"] : [])]),
  ].sort();
  const expectedTools = effectiveToolNames.map((name) => ({
    name,
    source: BUILTIN_TOOL_NAMES.has(name)
      ? "builtin"
      : name === "structured_output"
        ? "sdk"
        : (availableTools.get(name)?.source ?? "unknown"),
  }));
  const provenance = makeProvenance(
    requested,
    selected,
    "explicit-mode-v1",
    effectiveToolNames,
    catalogVersion,
    expectedTools,
  );
  return {
    provenance,
    allowlist: effectiveToolNames,
    expectedTools,
    excludeTools: ["workflow"],
    model: modelSelection.model,
    thinkingLevel: modelSelection.thinkingLevel,
  };
}

/** Compatibility wrapper while callers migrate to resolveExecution(). */
export function createExecutionProvenance(
  request: WorkflowExecutionRequest,
  schemaPresent = false,
  options: Omit<ResolveExecutionOptions, "schemaPresent"> = {},
): WorkflowExecutionProvenance {
  return resolveExecution(request, { ...options, schemaPresent }).provenance;
}

export interface ResolvedToolSurface {
  /** Undefined preserves Pi's legacy extension discovery behavior. */
  allowlist?: string[];
  /** Names explicitly denied even when legacy discovery is retained. */
  excludeTools: string[];
  /** SDK tools only; built-ins are created by Pi from the allowlist. */
  customTools: ToolDefinition[];
}

/**
 * Resolve the complete name surface before a session is created. Explicit modes
 * only register SDK tools which the resolver explicitly admitted in its
 * allowlist; arbitrary custom tools cannot widen a mode.
 */
export function resolveToolSurface(
  cwd: string,
  mode: AgentToolMode | undefined,
  customTools: ToolDefinition[],
  options: {
    requiredTools?: readonly string[];
    availableToolNames?: readonly string[];
    catalog?: WorkflowToolCatalog;
    resolution?: ResolvedExecution;
  } = {},
): ResolvedToolSurface {
  void cwd;
  const deduplicated = deduplicateTools(customTools);
  const resolution =
    options.resolution ??
    resolveExecution(
      { mode, requiredTools: options.requiredTools },
      {
        schemaPresent: deduplicated.some((tool) => tool.name === "structured_output"),
        availableToolNames: options.availableToolNames ?? deduplicated.map((tool) => tool.name),
        catalog: options.catalog,
      },
    );
  if (!resolution.allowlist) {
    return {
      excludeTools: resolution.excludeTools,
      customTools: deduplicated.filter((tool) => tool.name !== "workflow"),
    };
  }

  const byName = new Map(deduplicated.map((tool) => [tool.name, tool]));
  const customToolNames = resolution.allowlist.filter((name) => !BUILTIN_TOOL_NAMES.has(name));
  return {
    allowlist: resolution.allowlist,
    excludeTools: resolution.excludeTools,
    customTools: customToolNames.flatMap((name) => {
      const tool = byName.get(name);
      return tool ? [tool] : [];
    }),
  };
}

function makeProvenance(
  requested: WorkflowExecutionRequest,
  selected: WorkflowExecutionProvenance["selected"],
  toolPolicy: WorkflowExecutionProvenance["toolPolicy"],
  effectiveToolNames: string[] | undefined,
  catalogVersion: string,
  expectedTools?: WorkflowToolIdentity[],
): WorkflowExecutionProvenance {
  const provenance: WorkflowExecutionProvenance = {
    version: 1,
    requested,
    selected,
    selectionReason:
      "agent/action override > execution profile > phase/role default > workflow default > parent session",
    toolPolicy,
    effective: null,
    toolEnvironmentFingerprint: sha256Json({
      selected,
      toolPolicy,
      effectiveToolNames: effectiveToolNames ?? null,
      expectedTools: expectedTools ?? null,
      catalogVersion,
      excluded: ["workflow"],
    }),
  };
  if (effectiveToolNames !== undefined) provenance.effectiveToolNames = effectiveToolNames;
  if (expectedTools !== undefined) provenance.expectedTools = expectedTools;
  return provenance;
}

function resolveModelSelection(
  modelReference: string | undefined,
  thinkingRequest: string | undefined,
  modelRegistry: ModelRegistry | undefined,
  parentModel: Model<any> | undefined,
  providerHint: string | undefined,
): { model?: Model<any>; thinkingLevel?: ResolvedThinkingLevel } {
  if (thinkingRequest !== undefined && !(THINKING_LEVELS as readonly string[]).includes(thinkingRequest)) {
    throw executionError("invalid_thinking_level", `invalid workflow thinking level: ${thinkingRequest}`);
  }
  let thinkingLevel = thinkingRequest as ResolvedThinkingLevel | undefined;
  let model = modelReference ? undefined : parentModel;

  if (modelReference && modelRegistry) {
    const resolved = resolveModelReferenceWithSuffix(modelReference, modelRegistry, providerHint);
    if (thinkingLevel !== undefined && resolved.thinkingLevel !== undefined) {
      throw executionError(
        "conflicting_thinking_request",
        "agent model thinking suffix conflicts with agent thinkingLevel",
      );
    }
    model = resolved.model;
    thinkingLevel ??= resolved.thinkingLevel;
    if (!modelRegistry.hasConfiguredAuth(model)) {
      throw executionError("model_unauthenticated", `workflow agent model is unauthenticated: ${modelReference}`);
    }
  }

  if (thinkingLevel !== undefined && model && !getSupportedThinkingLevels(model).includes(thinkingLevel)) {
    throw executionError(
      "unsupported_thinking_level",
      `unsupported thinking level ${thinkingLevel} for ${model.provider}/${model.id}`,
    );
  }
  return { model, thinkingLevel };
}

function resolveModelReferenceWithSuffix(reference: string, modelRegistry: ModelRegistry, providerHint?: string) {
  if (!reference.trim() || reference !== reference.trim()) {
    throw executionError(
      "invalid_model_reference",
      `invalid workflow agent model reference: ${JSON.stringify(reference)}`,
    );
  }
  const referenceWithoutThinking = stripThinkingSuffix(reference);
  const bareMatches = modelRegistry
    .getAll()
    .filter((model) => model.id.toLowerCase() === referenceWithoutThinking.toLowerCase());
  if (!providerHint && !referenceWithoutThinking.includes("/") && bareMatches.length > 1) {
    throw executionError("ambiguous_model", `ambiguous workflow agent model: ${reference}`);
  }

  const resolved = resolveCliModel({ cliProvider: providerHint, cliModel: reference, modelRegistry });
  if (resolved.error) {
    const code = resolved.error.startsWith("No models available") ? "model_unavailable" : "unknown_model";
    throw executionError(code, `invalid workflow agent model ${reference}: ${resolved.error}`);
  }
  if (resolved.warning?.includes("Using custom model id.")) {
    if (hasInvalidThinkingSuffixForKnownModel(reference, modelRegistry, providerHint)) {
      throw executionError("invalid_model_reference", `invalid thinking suffix in workflow agent model: ${reference}`);
    }
    throw executionError("unknown_model", `invalid workflow agent model ${reference}: ${resolved.warning}`);
  }
  if (!resolved.model) {
    throw executionError("unknown_model", `invalid workflow agent model ${reference}: unresolved model reference`);
  }
  return { model: resolved.model, thinkingLevel: resolved.thinkingLevel };
}

function hasInvalidThinkingSuffixForKnownModel(
  reference: string,
  modelRegistry: ModelRegistry,
  providerHint?: string,
): boolean {
  const separator = reference.lastIndexOf(":");
  if (separator === -1) return false;
  const suffix = reference.slice(separator + 1);
  if ((THINKING_LEVELS as readonly string[]).includes(suffix)) return false;
  const base = resolveCliModel({
    cliProvider: providerHint,
    cliModel: reference.slice(0, separator),
    modelRegistry,
  });
  return Boolean(base.model && !base.error && !base.warning?.includes("Using custom model id."));
}

function stripThinkingSuffix(reference: string): string {
  const separator = reference.lastIndexOf(":");
  if (separator === -1) return reference;
  const suffix = reference.slice(separator + 1);
  return (THINKING_LEVELS as readonly string[]).includes(suffix) ? reference.slice(0, separator) : reference;
}

function toolSurfaceError(expectedTools: WorkflowToolIdentity[], actualTools: WorkflowToolIdentity[]): Error {
  const message = `tool_surface_mismatch: expected ${JSON.stringify(expectedTools)}, actual ${JSON.stringify(actualTools)}`;
  const error = executionError("tool_surface_mismatch", message) as Error & {
    resolution: WorkflowExecutionResolutionError;
  };
  error.resolution.expectedTools = expectedTools;
  error.resolution.actualTools = actualTools;
  return error;
}

function attachResolutionFailure(error: unknown, request: WorkflowExecutionRequest): void {
  const resolution = (error as { resolution?: WorkflowExecutionResolutionError })?.resolution;
  if (!resolution || resolution.provenance) return;
  const requested = stripUndefined(request);
  const failure: WorkflowExecutionFailure = {
    stage: "resolution",
    code: resolution.code,
    message: resolution.message,
  };
  resolution.provenance = {
    version: 1,
    requested,
    selected: null,
    selectionReason:
      "agent/action override > execution profile > phase/role default > workflow default > parent session",
    toolPolicy: request.mode === undefined ? "legacy-discovery-v1" : "explicit-mode-v1",
    effective: null,
    failure,
    toolEnvironmentFingerprint: sha256Json({ requested, failure, selected: null }),
  };
}

function executionError(code: WorkflowExecutionResolutionError["code"], message: string): Error {
  const error = new Error(`${code}: ${message}`) as Error & { resolution: WorkflowExecutionResolutionError };
  error.resolution = { code, message: error.message };
  return error;
}

function resolutionError(
  code: WorkflowExecutionResolutionError["code"],
  tool: string,
  mode: AgentToolMode | undefined,
  detail: string,
): Error {
  const error = executionError(code, `${tool}${mode ? ` (${mode})` : ""}: ${detail}`) as Error & {
    resolution: WorkflowExecutionResolutionError;
  };
  error.resolution.tool = tool;
  error.resolution.mode = mode;
  return error;
}

function stripUndefined(request: WorkflowExecutionRequest): WorkflowExecutionRequest {
  return Object.fromEntries(
    Object.entries(request).filter(([, value]) => value !== undefined),
  ) as WorkflowExecutionRequest;
}

function deduplicateTools(tools: ToolDefinition[]): ToolDefinition[] {
  const byName = new Map<string, ToolDefinition>();
  for (const tool of tools) byName.set(tool.name, tool);
  return [...byName.values()];
}
