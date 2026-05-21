import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PromptTemplate, WorkbenchState } from "../types";
import { describeContextSources } from "../context";
import { renderOptionsSummary } from "../options";
import { replaceCorrectionNotes, updateContextSources, updateOptions, updateRawCapture, updateTemplate } from "../state";
import { editContextPicker } from "./context-picker";
import { editOptionsPanel } from "./options-panel";
import { pickTemplate } from "./template-picker";
import { summarizeText } from "./common";
import { showWorkbenchOverlay, type WorkbenchOverlayConfig } from "./overlay-components";

export async function configureWorkbench(
  ctx: ExtensionCommandContext,
  state: WorkbenchState,
  templates: Map<string, PromptTemplate>,
  config: WorkbenchOverlayConfig = {},
): Promise<"generate" | "cancel"> {
  if (!ctx.hasUI) return "generate";
  while (true) {
    let choice: string | undefined;
    if (typeof ctx.ui.custom === "function") {
      try {
        choice = await showWorkbenchOverlay(ctx, state, templates, config);
      } catch (err) {
        ctx.ui.notify(`Workbench overlay unavailable, using menu fallback: ${err instanceof Error ? err.message : String(err)}`, "warning");
      }
    }
    const choices = [
      `${config.generateLabel ?? "Generate"} with ${state.template.label}`,
      `Edit raw capture: ${summarizeText(state.rawCapture)}`,
      ...(templates.size > 0 ? [`Choose prompt shape: ${state.template.label}`] : []),
      `Output settings: ${renderOptionsSummary(state.options)}`,
      `Context: ${describeContextSources(state.contextSources)}`,
      `Revision notes: ${state.correctionNotes.length}`,
      "Cancel",
    ];
    choice ??= await ctx.ui.select(config.title ?? "Prompt workbench", choices);
    if (!choice || choice === "Cancel" || choice === "cancel") return "cancel";
    if (choice === "generate" || (typeof choice === "string" && choice.startsWith("Generate"))) return "generate";
    if (choice === "raw" || (typeof choice === "string" && choice.startsWith("Edit raw"))) {
      const edited = await ctx.ui.editor("Raw capture", state.rawCapture);
      if (edited !== undefined) updateRawCapture(state, edited);
    } else if (choice === "template" || (typeof choice === "string" && (choice.startsWith("Choose template") || choice.startsWith("Choose prompt shape")))) {
      const template = await pickTemplate(ctx, templates, state.templateId);
      if (template) updateTemplate(state, template);
    } else if (choice === "options" || (typeof choice === "string" && (choice.startsWith("Options") || choice.startsWith("Output settings")))) {
      updateOptions(state, await editOptionsPanel(ctx, state.options));
    } else if (choice === "context" || (typeof choice === "string" && choice.startsWith("Context"))) {
      const result = await editContextPicker(ctx, state.contextSources, state.options);
      updateContextSources(state, result.sources);
      if (result.options) updateOptions(state, result.options);
    } else if (choice === "corrections" || (typeof choice === "string" && (choice.startsWith("Correction notes") || choice.startsWith("Revision notes")))) {
      const existing = state.correctionNotes.map((note) => note.text).join("\n\n---\n\n");
      const edited = await ctx.ui.editor("Revision notes (separate notes with ---)", existing);
      if (edited !== undefined) replaceCorrectionNotes(state, edited.split(/^---$/m));
    }
  }
}
