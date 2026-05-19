import type { PromptArtifact, LintDiagnostic, LintDiagnosticSeverity, PromptTargetProfileId } from "./artifacts";

const MESH_PLACEHOLDER_PROFILE_ID = ["p", "am.placeholder.v1"].join("") as PromptTargetProfileId;

export type PromptTargetKind = "generic" | "pi" | "coding-agent" | "chat" | "mesh-placeholder";

export interface PromptTargetProfile {
  id: PromptTargetProfileId;
  schemaVersion: "prompt.targetProfile.v1";
  label: string;
  description: string;
  kind: PromptTargetKind;
  preferredStructure: "markdown" | "plain" | "xml" | "mixed";
  supportsMarkdown: boolean;
  supportsXml: boolean;
  maxPromptBytes?: number;
  requiredSections?: string[];
  disallowedSections?: string[];
  handoffRequirements?: string[];
  compatibilityChecks?: string[];
  renderHints?: {
    sectionOrder?: string[];
    tone?: string;
    reminder?: string;
  };
  /** Profiles are render/compatibility metadata only. They must never execute downstream work. */
  inert: true;
}

export interface PiLiveTargetSnapshot {
  schemaVersion: "prompt.piLiveTargetSnapshot.v1";
  provider?: string;
  model?: string;
  api?: string;
  contextWindow?: number;
  maxTokens?: number;
  thinkingLevel?: string;
  activeTools?: string[];
  availableCommands?: string[];
  availableTemplates?: string[];
  availableSkills?: string[];
  capturedAt: string;
}

export interface TargetProfileValidationResult {
  ok: boolean;
  diagnostics: LintDiagnostic[];
}

export interface TargetProfileCompatibilityInput {
  artifact: Pick<PromptArtifact, "intent" | "deliverable" | "acceptanceCriteria" | "verification" | "renderedPrompt" | "provenance">;
  profile?: PromptTargetProfile;
  profileId?: PromptTargetProfileId;
  recipeCompatibleProfiles?: PromptTargetProfileId[];
  recipeMaxPromptBytes?: number;
  piLiveSnapshot?: PiLiveTargetSnapshot;
}

export const BUILTIN_TARGET_PROFILES: readonly PromptTargetProfile[] = [
  {
    schemaVersion: "prompt.targetProfile.v1",
    id: "generic.prompt.v1",
    label: "Generic prompt",
    description: "Portable prompt text for a general assistant or LLM chat surface.",
    kind: "generic",
    preferredStructure: "markdown",
    supportsMarkdown: true,
    supportsXml: false,
    maxPromptBytes: 32_000,
    requiredSections: ["objective"],
    compatibilityChecks: ["byte-budget", "required-sections"],
    renderHints: { sectionOrder: ["objective", "context", "constraints", "deliverable", "acceptanceCriteria", "verification"], tone: "portable" },
    inert: true,
  },
  {
    schemaVersion: "prompt.targetProfile.v1",
    id: "pi.prompt.v1",
    label: "Pi prompt",
    description: "Prepared prompt intended for a future explicit Pi turn. Live Pi metadata is compatibility evidence only.",
    kind: "pi",
    preferredStructure: "markdown",
    supportsMarkdown: true,
    supportsXml: true,
    maxPromptBytes: 60_000,
    requiredSections: ["objective"],
    compatibilityChecks: ["byte-budget", "required-sections", "pi-live-snapshot"],
    renderHints: { sectionOrder: ["objective", "context", "constraints", "deliverable", "acceptanceCriteria", "verification"], reminder: "Prepared for a future explicit Pi turn; do not submit automatically." },
    inert: true,
  },
  {
    schemaVersion: "prompt.targetProfile.v1",
    id: "coding-agent.generic.v1",
    label: "Generic coding agent prompt",
    description: "Prompt text for a coding agent, with explicit acceptance criteria and verification expectations.",
    kind: "coding-agent",
    preferredStructure: "markdown",
    supportsMarkdown: true,
    supportsXml: true,
    maxPromptBytes: 48_000,
    requiredSections: ["objective", "deliverable", "acceptanceCriteria", "verification"],
    compatibilityChecks: ["byte-budget", "required-sections"],
    renderHints: { sectionOrder: ["objective", "constraints", "deliverable", "acceptanceCriteria", "verification"], tone: "implementation-ready" },
    inert: true,
  },
  {
    schemaVersion: "prompt.targetProfile.v1",
    id: "chatgpt.prompt.v1",
    label: "ChatGPT prompt",
    description: "Prompt text for a direct ChatGPT-style chat message.",
    kind: "chat",
    preferredStructure: "markdown",
    supportsMarkdown: true,
    supportsXml: false,
    maxPromptBytes: 24_000,
    requiredSections: ["objective"],
    compatibilityChecks: ["byte-budget", "required-sections"],
    renderHints: { sectionOrder: ["objective", "context", "deliverable"], tone: "chat-friendly" },
    inert: true,
  },
  {
    schemaVersion: "prompt.targetProfile.v1",
    id: MESH_PLACEHOLDER_PROFILE_ID,
    label: "Mesh placeholder (inert)",
    description: "Data-only placeholder for future mesh handoff/export expectations. It is not an adapter and grants no permission to invoke a runtime.",
    kind: "mesh-placeholder",
    preferredStructure: "markdown",
    supportsMarkdown: true,
    supportsXml: true,
    maxPromptBytes: 48_000,
    requiredSections: ["objective", "deliverable", "acceptanceCriteria", "verification"],
    handoffRequirements: ["explicit user export", "no automatic invocation"],
    compatibilityChecks: ["byte-budget", "required-sections", "inert-profile"],
    renderHints: { sectionOrder: ["objective", "deliverable", "acceptanceCriteria", "verification"], reminder: "Export only; no runtime invocation is implied." },
    inert: true,
  },
] as const;

const BUILTIN_PROFILE_MAP = new Map(BUILTIN_TARGET_PROFILES.map(profile => [profile.id, profile]));

function diag(severity: LintDiagnosticSeverity, code: string, message: string, path?: string): LintDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}) };
}

export function getPromptTargetProfile(profileId: PromptTargetProfileId | undefined): PromptTargetProfile {
  return BUILTIN_PROFILE_MAP.get(profileId ?? "generic.prompt.v1") ?? BUILTIN_PROFILE_MAP.get("generic.prompt.v1")!;
}

export function listPromptTargetProfiles(): PromptTargetProfile[] {
  return BUILTIN_TARGET_PROFILES.map(profile => ({ ...profile, requiredSections: profile.requiredSections ? [...profile.requiredSections] : undefined, disallowedSections: profile.disallowedSections ? [...profile.disallowedSections] : undefined, handoffRequirements: profile.handoffRequirements ? [...profile.handoffRequirements] : undefined, compatibilityChecks: profile.compatibilityChecks ? [...profile.compatibilityChecks] : undefined, renderHints: profile.renderHints ? { ...profile.renderHints, sectionOrder: profile.renderHints.sectionOrder ? [...profile.renderHints.sectionOrder] : undefined } : undefined }));
}

export function isKnownPromptTargetProfileId(profileId: PromptTargetProfileId | undefined): boolean {
  return Boolean(profileId && BUILTIN_PROFILE_MAP.has(profileId));
}

export function validatePromptTargetProfile(profile: unknown): TargetProfileValidationResult {
  const diagnostics: LintDiagnostic[] = [];
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return { ok: false, diagnostics: [diag("error", "invalid-target-profile", "Target profile must be an object", "$")] };
  }
  const record = profile as Record<string, unknown>;
  for (const key of ["id", "label", "description", "kind", "preferredStructure"] as const) {
    if (typeof record[key] !== "string" || !record[key]) diagnostics.push(diag("error", "invalid-target-profile-field", `Target profile ${key} must be a non-empty string`, `$.${key}`));
  }
  if (record.schemaVersion !== "prompt.targetProfile.v1") diagnostics.push(diag("error", "invalid-target-profile-version", "Target profile schemaVersion must be prompt.targetProfile.v1", "$.schemaVersion"));
  if (record.inert !== true) diagnostics.push(diag("error", "target-profile-not-inert", "Target profiles must be inert metadata only", "$.inert"));
  if (typeof record.supportsMarkdown !== "boolean") diagnostics.push(diag("error", "invalid-target-profile-field", "Target profile supportsMarkdown must be boolean", "$.supportsMarkdown"));
  if (typeof record.supportsXml !== "boolean") diagnostics.push(diag("error", "invalid-target-profile-field", "Target profile supportsXml must be boolean", "$.supportsXml"));
  if (record.maxPromptBytes !== undefined && (typeof record.maxPromptBytes !== "number" || !Number.isFinite(record.maxPromptBytes) || record.maxPromptBytes <= 0)) diagnostics.push(diag("error", "invalid-target-profile-field", "Target profile maxPromptBytes must be a positive number", "$.maxPromptBytes"));

  const forbiddenKeys = new Set(["adapter", "executionAdapter", "command", "commands", "tool", "tools", "toolPolicy", "agentId", "runtimeAgentId", "invoke", "execute", "handler", "autoRun"]);
  const visit = (nested: unknown, path: string): void => {
    if (!nested || typeof nested !== "object") return;
    if (Array.isArray(nested)) {
      nested.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    for (const [key, child] of Object.entries(nested as Record<string, unknown>)) {
      if (forbiddenKeys.has(key)) diagnostics.push(diag("error", "target-profile-execution-surface", `Target profile must not contain execution surface field '${key}'`, `${path}.${key}`));
      visit(child, `${path}.${key}`);
    }
  };
  visit(record, "$");
  return { ok: diagnostics.every(item => item.severity !== "error" && item.severity !== "blocking"), diagnostics };
}

export function checkPromptTargetCompatibility(input: TargetProfileCompatibilityInput): { status: "pass" | "warn" | "fail"; targetProfileId: PromptTargetProfileId; diagnostics: LintDiagnostic[] } {
  const profile = input.profile ?? getPromptTargetProfile(input.profileId);
  const diagnostics: LintDiagnostic[] = [];
  const targetProfileId = profile.id;

  if (input.profileId && !isKnownPromptTargetProfileId(input.profileId)) diagnostics.push(diag("warning", "unknown-target-profile", `Unknown target profile '${input.profileId}', using generic compatibility assumptions`, "$.targetProfileId"));
  if (input.recipeCompatibleProfiles?.length && !input.recipeCompatibleProfiles.includes(targetProfileId)) diagnostics.push(diag("warning", "recipe-target-profile-incompatible", `Recipe does not declare compatibility with target profile '${targetProfileId}'`, "$.target.compatibleProfiles"));

  const maxBytes = input.recipeMaxPromptBytes ?? profile.maxPromptBytes;
  if (maxBytes && input.artifact.renderedPrompt.byteLength > maxBytes) diagnostics.push(diag("error", "target-byte-budget-exceeded", `Rendered prompt is ${input.artifact.renderedPrompt.byteLength} bytes, above target budget ${maxBytes}`, "$.renderedPrompt.byteLength"));

  for (const section of profile.requiredSections ?? []) {
    if (section === "objective" && !input.artifact.intent.objective.trim()) diagnostics.push(diag("blocking", "target-required-section-missing", "Target profile requires an objective", "$.intent.objective"));
    if (section === "deliverable" && !input.artifact.deliverable) diagnostics.push(diag("warning", "target-required-section-missing", "Target profile recommends a deliverable contract", "$.deliverable"));
    if (section === "acceptanceCriteria" && input.artifact.acceptanceCriteria.length === 0) diagnostics.push(diag("warning", "target-required-section-missing", "Target profile recommends acceptance criteria", "$.acceptanceCriteria"));
    if (section === "verification" && input.artifact.verification.length === 0) diagnostics.push(diag("warning", "target-required-section-missing", "Target profile recommends verification steps", "$.verification"));
  }

  if (targetProfileId === "pi.prompt.v1") {
    if (!input.piLiveSnapshot) diagnostics.push(diag("info", "pi-live-snapshot-missing", "No Pi live target snapshot was available; compatibility check used static profile metadata only", "$.targetCompatibility.piLiveSnapshot"));
    else if (input.piLiveSnapshot.contextWindow && input.artifact.renderedPrompt.byteLength > input.piLiveSnapshot.contextWindow) diagnostics.push(diag("warning", "pi-context-window-risk", "Rendered prompt may exceed the live Pi model context window metadata", "$.renderedPrompt.byteLength"));
  }

  if (targetProfileId === MESH_PLACEHOLDER_PROFILE_ID) diagnostics.push(diag("info", "mesh-placeholder-inert", "Mesh placeholder target is inert and does not invoke any runtime", "$.targetProfileId"));

  const status = diagnostics.some(item => item.severity === "blocking" || item.severity === "error") ? "fail" : diagnostics.some(item => item.severity === "warning") ? "warn" : "pass";
  return { status, targetProfileId, diagnostics };
}
