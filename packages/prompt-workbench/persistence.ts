import { mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { promptArtifactHashInput, type LintSummary, type PromptArtifact, type PromptArtifactApprovalState, type PromptTargetProfileId } from "@oneopane/shared/prompt";
import type { ContextBundle, WorkbenchState } from "./types";

export type PromptWorkbenchPrivacyMode = "hashes-only" | "include-user-capture" | "include-context-excerpts";
export type PromptWorkbenchExportFormat = "artifact-json" | "handoff-envelope-json";

export interface PreparedPromptHandoffEnvelope {
  schemaVersion: "promptWorkbench.handoffEnvelope.v1";
  handoffKind: "prepared-prompt";
  artifactId: string;
  artifactSha256: string;
  targetProfileId: PromptTargetProfileId;
  approvalState: PromptArtifactApprovalState;
  preparedPrompt: string;
  preparedPromptSha256: string;
  manifestRefs: {
    generationManifestSha256?: string;
    recipeRenderManifestSha256?: string;
    contextBundleSha256?: string;
    rawCaptureSha256?: string;
  };
  diagnosticsSummary: {
    lint: LintSummary;
    lintDiagnosticCount: number;
    targetCompatibilityStatus: PromptArtifact["targetCompatibility"]["status"];
    targetDiagnosticCount: number;
  };
  preparationBoundary: {
    executionAllowed: false;
    executionAdapter: null;
    notes: string[];
  };
  exportedAt: string;
}

export interface CompactPromptArtifactManifestEntry {
  customType: "prompt-workbench:artifact-manifest";
  schemaVersion: "promptWorkbench.artifactManifest.v1";
  persistenceNote: "custom-entry-not-in-llm-context";
  stateId: string;
  artifactId: string;
  artifactSha256: string;
  finalPromptSha256: string;
  targetProfileId?: PromptTargetProfileId;
  approvalState: PromptArtifactApprovalState;
  lintStatus: PromptArtifact["lint"]["status"];
  targetCompatibilityStatus: PromptArtifact["targetCompatibility"]["status"];
  recipeId?: string;
  manifestRefs: PreparedPromptHandoffEnvelope["manifestRefs"];
  privacyMode: PromptWorkbenchPrivacyMode;
  storedAt: string;
}

export function createPreparedPromptHandoffEnvelope(artifact: PromptArtifact): PreparedPromptHandoffEnvelope {
  return {
    schemaVersion: "promptWorkbench.handoffEnvelope.v1",
    handoffKind: "prepared-prompt",
    artifactId: artifact.id,
    artifactSha256: promptArtifactHashInput(artifact),
    targetProfileId: artifact.provenance.targetProfileId ?? artifact.renderedPrompt.targetProfileId ?? "generic.prompt.v1",
    approvalState: artifact.approvalState,
    preparedPrompt: artifact.renderedPrompt.text,
    preparedPromptSha256: artifact.finalPromptSha256,
    manifestRefs: {
      generationManifestSha256: artifact.provenance.generationManifestSha256,
      recipeRenderManifestSha256: artifact.provenance.recipeRenderManifestSha256,
      contextBundleSha256: artifact.provenance.contextBundleSha256,
      rawCaptureSha256: artifact.provenance.rawCaptureSha256,
    },
    diagnosticsSummary: {
      lint: artifact.lint.summary,
      lintDiagnosticCount: artifact.lint.diagnostics.length,
      targetCompatibilityStatus: artifact.targetCompatibility.status,
      targetDiagnosticCount: artifact.targetCompatibility.diagnostics.length,
    },
    preparationBoundary: {
      executionAllowed: false,
      executionAdapter: null,
      notes: [
        "This envelope is an inert prepared-prompt export.",
        "It contains no permission to execute, submit, invoke PAM, or call downstream tools.",
      ],
    },
    exportedAt: new Date().toISOString(),
  };
}

export function createCompactPromptArtifactManifest(state: WorkbenchState, privacyMode: PromptWorkbenchPrivacyMode = "hashes-only"): CompactPromptArtifactManifestEntry | undefined {
  const artifact = state.promptArtifact;
  if (!artifact) return undefined;
  return {
    customType: "prompt-workbench:artifact-manifest",
    schemaVersion: "promptWorkbench.artifactManifest.v1",
    stateId: state.id,
    artifactId: artifact.id,
    artifactSha256: promptArtifactHashInput(artifact),
    finalPromptSha256: artifact.finalPromptSha256,
    persistenceNote: "custom-entry-not-in-llm-context",
    targetProfileId: artifact.provenance.targetProfileId,
    approvalState: artifact.approvalState,
    lintStatus: artifact.lint.status,
    targetCompatibilityStatus: artifact.targetCompatibility.status,
    recipeId: state.recipeId,
    manifestRefs: {
      generationManifestSha256: artifact.provenance.generationManifestSha256,
      recipeRenderManifestSha256: artifact.provenance.recipeRenderManifestSha256,
      contextBundleSha256: artifact.provenance.contextBundleSha256,
      rawCaptureSha256: artifact.provenance.rawCaptureSha256,
    },
    privacyMode,
    storedAt: new Date().toISOString(),
  };
}

export async function persistCompactPromptArtifactEntry(pi: unknown, state: WorkbenchState): Promise<void> {
  const entry = createCompactPromptArtifactManifest(state);
  if (!entry) return;
  const anyPi = pi as any;
  if (typeof anyPi.appendEntry === "function") {
    // Pi session-format docs: `custom` entries are extension state and do not participate in LLM context.
    await anyPi.appendEntry({ type: "custom", customType: entry.customType, data: entry });
  }
  if (typeof anyPi.events?.emit === "function") {
    anyPi.events.emit("prompt-workbench:artifact-prepared", {
      artifactId: entry.artifactId,
      artifactSha256: entry.artifactSha256,
      finalPromptSha256: entry.finalPromptSha256,
      targetProfileId: entry.targetProfileId,
      lintStatus: entry.lintStatus,
      approvalState: entry.approvalState,
      executionAllowed: false,
    });
  }
}

export interface PromptWorkbenchExportOptions {
  includeRawCapture?: boolean;
  includeContextExcerpts?: boolean;
  rawCapture?: string;
  contextBundle?: ContextBundle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isCompactPromptArtifactManifestEntry(value: unknown): value is CompactPromptArtifactManifestEntry {
  return isRecord(value)
    && value.customType === "prompt-workbench:artifact-manifest"
    && value.schemaVersion === "promptWorkbench.artifactManifest.v1"
    && typeof value.stateId === "string"
    && typeof value.artifactId === "string"
    && typeof value.artifactSha256 === "string"
    && typeof value.finalPromptSha256 === "string";
}

function customEntryData(entry: unknown): unknown {
  if (!isRecord(entry)) return undefined;
  if (entry.type === "custom" && entry.customType === "prompt-workbench:artifact-manifest") return entry.data;
  if (entry.type === "custom" && isRecord(entry.data) && entry.data.customType === "prompt-workbench:artifact-manifest") return entry.data;
  if (entry.customType === "prompt-workbench:artifact-manifest") return entry;
  return undefined;
}

export function findLatestCompactPromptArtifactManifestEntry(entries: readonly unknown[]): CompactPromptArtifactManifestEntry | undefined {
  let latest: CompactPromptArtifactManifestEntry | undefined;
  let latestTime = -1;
  entries.forEach((entry, index) => {
    const data = customEntryData(entry);
    if (!isCompactPromptArtifactManifestEntry(data)) return;
    const entryTime = Date.parse((isRecord(entry) && typeof entry.timestamp === "string" ? entry.timestamp : data.storedAt) ?? "") || index;
    if (!latest || entryTime >= latestTime) {
      latest = data;
      latestTime = entryTime;
    }
  });
  return latest;
}

async function readActiveBranchEntries(pi: unknown): Promise<unknown[]> {
  const anyPi = pi as any;
  if (typeof anyPi.getActiveBranchEntries === "function") return await anyPi.getActiveBranchEntries();
  if (typeof anyPi.session?.getBranch === "function") return await anyPi.session.getBranch();
  if (typeof anyPi.sessionManager?.getBranch === "function") return await anyPi.sessionManager.getBranch();
  if (typeof anyPi.getEntries === "function") return await anyPi.getEntries();
  if (typeof anyPi.session?.getEntries === "function") return await anyPi.session.getEntries();
  return [];
}

export async function rehydratePromptWorkbenchFromActiveBranch(pi: unknown, state?: WorkbenchState): Promise<CompactPromptArtifactManifestEntry | undefined> {
  const entries = await readActiveBranchEntries(pi);
  const manifest = findLatestCompactPromptArtifactManifestEntry(entries);
  if (manifest && state) {
    state.persistedArtifactManifest = manifest;
    state.targetProfileId ??= manifest.targetProfileId;
    state.recipeId ??= manifest.recipeId;
  }
  return manifest;
}

export function exportPromptArtifactJson(artifact: PromptArtifact, options: PromptWorkbenchExportOptions = {}): string {
  const payload: Record<string, unknown> = {
    ...artifact,
    exportPrivacy: {
      rawCaptureIncluded: Boolean(options.includeRawCapture),
      contextExcerptsIncluded: Boolean(options.includeContextExcerpts),
      defaultPersistence: "hashes-and-refs",
    },
  };
  if (options.includeRawCapture) payload.exportedRawCapture = options.rawCapture ?? null;
  if (options.includeContextExcerpts) {
    payload.exportedContextExcerpts = (options.contextBundle?.sources ?? [])
      .filter(source => !source.omitted)
      .map(source => ({ id: source.id, title: source.title, trust: source.trust, privacyClass: source.privacyClass, sha256: source.sha256, text: source.text, truncated: source.truncated }));
  }
  return JSON.stringify(payload, null, 2);
}

export function defaultPromptWorkbenchExportFilename(artifact: PromptArtifact, format: PromptWorkbenchExportFormat): string {
  const safeId = artifact.id.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "prompt-artifact";
  const hash = promptArtifactHashInput(artifact).slice(0, 12);
  const suffix = format === "handoff-envelope-json" ? "handoff-envelope" : "artifact";
  return `${safeId}-${hash}-${suffix}.json`;
}

async function destinationIsDirectory(path: string): Promise<boolean> {
  if (path.endsWith("/") || path.endsWith("\\")) return true;
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return extname(basename(path)) === "";
  }
}

export async function writePromptWorkbenchExport(path: string, content: string, options: { artifact?: PromptArtifact; format?: PromptWorkbenchExportFormat } = {}): Promise<string> {
  const resolved = resolve(path);
  const out = options.artifact && options.format && await destinationIsDirectory(resolved)
    ? join(resolved, defaultPromptWorkbenchExportFilename(options.artifact, options.format))
    : resolved;
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, content, "utf8");
  return out;
}
