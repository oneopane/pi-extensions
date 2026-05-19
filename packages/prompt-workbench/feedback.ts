import { promptArtifactHashInput } from "@oneopane/shared/prompt";
import type { WorkbenchState } from "./types";

export type PromptWorkbenchOutcome = "accepted" | "rejected" | "manual-edited" | "downstream-success" | "downstream-failure";

export interface PromptWorkbenchFeedbackRecord {
  schemaVersion: "promptWorkbench.feedback.v1";
  artifactId?: string;
  artifactSha256?: string;
  finalPromptSha256?: string;
  recipeId?: string;
  outcome: PromptWorkbenchOutcome;
  manuallyEdited?: boolean;
  recipeQualityNotes?: string;
  missingContextOrConstraints?: string;
  downstreamNotes?: string;
  privacyMode: "metadata-only" | "include-notes";
  recordedAt: string;
}

export function createPromptWorkbenchFeedback(state: WorkbenchState, input: Omit<PromptWorkbenchFeedbackRecord, "schemaVersion" | "artifactId" | "artifactSha256" | "finalPromptSha256" | "recipeId" | "privacyMode" | "recordedAt"> & { privacyMode?: PromptWorkbenchFeedbackRecord["privacyMode"] }): PromptWorkbenchFeedbackRecord {
  const artifact = state.promptArtifact;
  const privacyMode = input.privacyMode ?? "metadata-only";
  return {
    schemaVersion: "promptWorkbench.feedback.v1",
    artifactId: artifact?.id,
    artifactSha256: artifact ? promptArtifactHashInput(artifact) : undefined,
    finalPromptSha256: artifact?.finalPromptSha256,
    recipeId: state.recipeId,
    outcome: input.outcome,
    manuallyEdited: input.manuallyEdited,
    ...(privacyMode === "include-notes" ? {
      recipeQualityNotes: input.recipeQualityNotes,
      missingContextOrConstraints: input.missingContextOrConstraints,
      downstreamNotes: input.downstreamNotes,
    } : {}),
    privacyMode,
    recordedAt: new Date().toISOString(),
  };
}

export async function persistPromptWorkbenchFeedback(pi: unknown, record: PromptWorkbenchFeedbackRecord): Promise<void> {
  const anyPi = pi as any;
  if (typeof anyPi.appendEntry === "function") await anyPi.appendEntry({ type: "custom", customType: "prompt-workbench:feedback", data: record });
}
