import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PromptTemplate, WorkbenchState } from "../types";
import { applyFinalPrompt, copyToClipboard } from "../editor-actions";
import { composeWorkbenchNotesText, parseImproveOutput } from "../parser";
import { addCorrectionNote, updateDraft, updateOptions, updateTemplate } from "../state";
import { editOptionsPanel } from "./options-panel";
import { editSections } from "./section-picker";
import { pickTemplate } from "./template-picker";
import { summarizeText } from "./common";
import { showGeneratingPreviewOverlay, showPreviewOverlay, type PreviewOverlayResult } from "./overlay-components";

export type PreviewAction = "accepted" | "cancelled" | "regenerate" | "correction";

export function getPromptDraft(state: WorkbenchState): string {
  return state.promptArtifact?.renderedPrompt.text ?? state.parsedOutput?.artifact?.renderedPrompt.text ?? state.parsedOutput?.improvedPrompt ?? state.currentDraft ?? "";
}

function list(items: string[]): string {
  return items.length ? items.map(item => `- ${item}`).join("\n") : "- none";
}

function artifactReviewText(state: WorkbenchState): string {
  const artifact = state.promptArtifact;
  if (!artifact) return "";
  const activeContext = state.contextBundle?.sources.filter(source => !source.omitted) ?? [];
  const omittedContext = state.contextBundle?.omittedSources ?? state.contextBundle?.sources.filter(source => source.omitted) ?? [];
  return [
    `# Prompt artifact review`,
    `**Artifact:** ${artifact.id}\n\n**Target profile:** ${artifact.targetCompatibility.targetProfileId}\n\n**Lint:** ${artifact.lint.status}\n\n**Target compatibility:** ${artifact.targetCompatibility.status}`,
    `## Objective\n\n${artifact.intent.objective || "_missing_"}`,
    artifact.deliverable ? `## Deliverable\n\n${list([artifact.deliverable.description, artifact.deliverable.kind ? `Kind: ${artifact.deliverable.kind}` : undefined, artifact.deliverable.format ? `Format: ${artifact.deliverable.format}` : undefined, ...(artifact.deliverable.requiredSections ?? []).map(section => `Required section: ${section}`), ...(artifact.deliverable.outputExpectations ?? []).map(item => `Expectation: ${item}`)].filter((item): item is string => Boolean(item)))}` : `## Deliverable\n\n_missing_`,
    `## Assumptions\n\n${list(artifact.assumptions.map(item => `${item.text}${item.confidence ? ` (confidence: ${item.confidence})` : ""}`))}`,
    `## Ambiguities\n\n${list(artifact.ambiguities.map(item => `${item.blocking ? "[blocking] " : ""}${item.text}`))}`,
    `## Open questions\n\n${list(artifact.openQuestions.map(item => `${item.blocking ? "[blocking] " : ""}${item.question}`))}`,
    `## Acceptance criteria\n\n${list(artifact.acceptanceCriteria.map(item => `${item.required === false ? "[optional] " : ""}${item.text}`))}`,
    `## Verification\n\n${list(artifact.verification.map(item => `${item.required === false ? "[optional] " : ""}${item.text}`))}`,
    `## Context evidence\n\n${list(activeContext.map(item => `${item.id} — ${item.title}; trust=${item.trust}; privacy=${item.privacyClass}; sha256=${item.sha256.slice(0, 12)}${item.truncated ? "; truncated" : ""}`))}`,
    `## Omitted context\n\n${list(omittedContext.map(item => `${item.id} — ${item.title}; reason=${item.omitReason ?? "omitted"}; trust=${item.trust}; privacy=${item.privacyClass}`))}`,
    `## Context claims\n\n${list(artifact.contextUsageClaims.map(item => `${item.sourceId}: ${item.usedFor.join(", ")}${item.note ? ` — ${item.note}` : ""}`))}`,
    `## Lint report (${artifact.lint.status})\n\n${list(artifact.lint.diagnostics.map(item => `${item.severity} ${item.code}: ${item.message}`))}`,
    `## Target compatibility (${artifact.targetCompatibility.status})\n\nTarget: ${artifact.targetCompatibility.targetProfileId}\n\n${list(artifact.targetCompatibility.diagnostics.map(item => `${item.severity} ${item.code}: ${item.message}`))}`,
    `## Provenance\n\n${list(Object.entries(artifact.provenance).map(([key, value]) => `${key}: ${String(value)}`))}`,
    `## Final prompt\n\n${artifact.renderedPrompt.text}`,
  ].join("\n\n");
}

export function getPreviewText(state: WorkbenchState): string {
  const prompt = getPromptDraft(state);
  const artifactReview = artifactReviewText(state);
  const notes = state.parsedOutput ? composeWorkbenchNotesText(state.parsedOutput) : "";
  const compliance = state.parsedOutput?.complianceDiagnostics?.length
    ? `## Output compliance diagnostics\n\n${state.parsedOutput.complianceDiagnostics.map(diagnostic => `- ${diagnostic.severity}: ${diagnostic.message}`).join("\n")}`
    : "";
  const lint = state.promptArtifact?.lint.diagnostics.length
    ? `## Artifact lint (${state.promptArtifact.lint.status})\n\n${state.promptArtifact.lint.diagnostics.map(diagnostic => `- ${diagnostic.severity}: ${diagnostic.message}`).join("\n")}`
    : "";
  return [artifactReview || prompt, !artifactReview ? notes : "", compliance, lint].filter(part => part.trim().length > 0).join("\n\n").trim();
}

async function applyPreviewChoice(ctx: ExtensionCommandContext, state: WorkbenchState, templates: Map<string, PromptTemplate> | undefined, choice: PreviewOverlayResult | string | undefined): Promise<PreviewAction | undefined> {
  const draft = getPromptDraft(state);
  if (!choice || choice === "Cancel" || choice === "cancel") return "cancelled";
  if (typeof choice === "object") {
    if (choice.action === "correction" && choice.note.trim()) {
      addCorrectionNote(state, choice.note.trim());
      return "correction";
    }
    return undefined;
  }
  if (choice === "accept" || (typeof choice === "string" && choice.startsWith("Accept"))) {
    const warning = state.parsedOutput?.complianceDiagnostics?.find(diagnostic => diagnostic.severity === "warning" || diagnostic.severity === "error");
    if (warning) ctx.ui.notify(`Accepting with Prompt Workbench output warning: ${warning.message}`, warning.severity === "error" ? "error" : "warning");
    const lintWarning = state.promptArtifact?.lint.status === "fail" || state.promptArtifact?.ambiguities.some(item => item.blocking) || state.promptArtifact?.openQuestions.some(item => item.blocking);
    if (lintWarning) ctx.ui.notify("Accepting a prompt artifact with failing lint or blocking ambiguity. Review before submitting it elsewhere.", "warning");
    await applyFinalPrompt(ctx, draft, state.options);
    return "accepted";
  }
  if (choice === "edit" || choice === "Edit generated prompt") {
    const edited = await ctx.ui.editor("Edit improved prompt", draft);
    if (edited !== undefined) {
      const parsed = parseImproveOutput(edited);
      updateDraft(state, parsed.improvedPrompt, parsed);
    }
  } else if (choice === "regenerate" || choice === "Regenerate") return "regenerate";
  else if (choice === "template" || choice === "Change template") {
    if (!templates) {
      ctx.ui.notify("Template picker is unavailable in this flow.", "warning");
      return undefined;
    }
    const template = await pickTemplate(ctx, templates, state.templateId);
    if (template) {
      updateTemplate(state, template);
      return "regenerate";
    }
  } else if (choice === "options" || choice === "Options") {
    updateOptions(state, await editOptionsPanel(ctx, state.options));
    return "regenerate";
  }
  else if (choice === "correction" || choice === "Add correction note") {
    const note = await ctx.ui.editor("Correction note", "");
    if (note?.trim()) {
      addCorrectionNote(state, note.trim());
      return "correction";
    }
  } else if (choice === "copy" || choice === "Copy") {
    try {
      const warning = state.parsedOutput?.complianceDiagnostics?.find(diagnostic => diagnostic.severity === "warning" || diagnostic.severity === "error");
      if (warning) ctx.ui.notify(`Copying with Prompt Workbench output warning: ${warning.message}`, warning.severity === "error" ? "error" : "warning");
      if (state.promptArtifact?.lint.status === "fail") ctx.ui.notify("Copying a prompt artifact with failing lint. Review before submitting it elsewhere.", "warning");
      await copyToClipboard(draft);
      ctx.ui.notify("Copied rendered prompt artifact prompt to clipboard.", "info");
    } catch (err) {
      ctx.ui.notify(`Copy failed: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  } else if (choice === "sections" || choice === "Sections") {
    const result = await editSections(ctx, draft);
    const parsed = parseImproveOutput(result.markdown);
    updateDraft(state, parsed.improvedPrompt, parsed);
    if (result.action === "refine") {
      addCorrectionNote(state, result.correctionNote);
      return "correction";
    }
  }
  return undefined;
}

export async function showPreview(ctx: ExtensionCommandContext, state: WorkbenchState, templates?: Map<string, PromptTemplate>): Promise<PreviewAction> {
  if (!ctx.hasUI) {
    // No-UI/RPC-safe fallback: report state to the caller but never mutate editor or submit prompts.
    return "accepted";
  }

  while (true) {
    const draft = getPromptDraft(state);
    const preview = getPreviewText(state);
    let choice: PreviewOverlayResult | string | undefined;
    if (typeof ctx.ui.custom === "function") {
      try {
        choice = await showPreviewOverlay(ctx, preview, state.template.label);
      } catch (err) {
        ctx.ui.notify(`Preview overlay unavailable, using menu fallback: ${err instanceof Error ? err.message : String(err)}`, "warning");
      }
    }
    choice ??= await ctx.ui.select("Improved prompt preview", [
      `Accept: ${summarizeText(draft, 100)}`,
      "Edit generated prompt",
      "Regenerate",
      "Add correction note",
      "Change template",
      "Options",
      "Copy",
      "Sections",
      "Cancel",
    ]);

    const result = await applyPreviewChoice(ctx, state, templates, choice);
    if (result) return result;
  }
}

export async function generateAndShowPreviewInOverlay(
  ctx: ExtensionCommandContext,
  state: WorkbenchState,
  generate: (onStreamUpdate?: () => void) => Promise<void>,
  templates?: Map<string, PromptTemplate>,
): Promise<PreviewAction> {
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    await generate();
    return showPreview(ctx, state, templates);
  }

  let useGeneratingOverlay = true;
  while (true) {
    const preview = () => getPreviewText(state);
    const choice = useGeneratingOverlay
      ? await showGeneratingPreviewOverlay(ctx, preview, () => state.template.label, generate)
      : await showPreviewOverlay(ctx, preview(), state.template.label);
    useGeneratingOverlay = false;
    const result = await applyPreviewChoice(ctx, state, templates, choice);
    if (result) return result;
  }
}
