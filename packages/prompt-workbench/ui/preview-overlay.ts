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
  return state.parsedOutput?.improvedPrompt ?? state.currentDraft ?? "";
}

export function getPreviewText(state: WorkbenchState): string {
  const prompt = getPromptDraft(state);
  const notes = state.parsedOutput ? composeWorkbenchNotesText(state.parsedOutput) : "";
  return [prompt, notes].filter(part => part.trim().length > 0).join("\n\n").trim();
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
      await copyToClipboard(draft);
      ctx.ui.notify("Copied improved prompt to clipboard.", "info");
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
    const text = getPromptDraft(state);
    if (text) await applyFinalPrompt(ctx, text, state.options);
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
