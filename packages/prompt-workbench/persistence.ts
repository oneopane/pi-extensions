import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promptArtifactHashInput, type LintSummary, type PromptArtifact, type PromptArtifactApprovalState, type PromptTargetProfileId } from "@oneopane/shared/prompt";
import type { WorkbenchState } from "./types";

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

export function exportPromptArtifactJson(artifact: PromptArtifact, options: { includeRawCapture?: boolean; includeContextExcerpts?: boolean } = {}): string {
  return JSON.stringify({
    ...artifact,
    exportPrivacy: {
      rawCaptureIncluded: Boolean(options.includeRawCapture),
      contextExcerptsIncluded: Boolean(options.includeContextExcerpts),
      defaultPersistence: "hashes-and-refs",
    },
  }, null, 2);
}

export async function writePromptWorkbenchExport(path: string, content: string): Promise<string> {
  const out = resolve(path);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, content, "utf8");
  return out;
}
