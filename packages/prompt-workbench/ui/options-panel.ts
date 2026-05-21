import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { ImproveOptions } from "../types";
import { renderOptionsSummary } from "../options";

async function pick<T extends string>(ctx: ExtensionCommandContext, title: string, current: T, values: readonly T[]): Promise<T> {
  const labels = values.map((value) => `${value === current ? "✓ " : "  "}${value}`);
  const choice = await ctx.ui.select(title, labels);
  if (!choice) return current;
  return values[labels.indexOf(choice)] ?? current;
}

export async function editOptionsPanel(ctx: ExtensionCommandContext, options: ImproveOptions): Promise<ImproveOptions> {
  if (!ctx.hasUI) return options;
  let next = { ...options };
  while (true) {
    const choice = await ctx.ui.select("Output settings", [
      `Output structure: ${next.outputStructure}`,
      `Verbosity: ${next.verbosity}`,
      `Tone: ${next.tone}`,
      `Assumptions: ${next.assumptionsPolicy}`,
      `Questions: ${next.questionsPolicy}`,
      `Acceptance criteria: ${next.acceptanceCriteria}`,
      `Context policy: ${next.contextPolicy}`,
      `Final behavior: ${next.finalPromptBehavior}`,
      `Preserve user voice: ${next.preserveUserVoice}`,
      `Resolve contradictions: ${next.resolveContradictions}`,
      `Latest note wins: ${next.latestNoteWins}`,
      "Done",
    ]);
    if (!choice || choice === "Done") return next;
    if (choice.startsWith("Output structure")) next.outputStructure = await pick(ctx, "Output structure", next.outputStructure, ["structured-sections", "concise-paragraph", "checklist", "questions-only"] as const);
    else if (choice.startsWith("Verbosity")) next.verbosity = await pick(ctx, "Verbosity", next.verbosity, ["concise", "balanced", "detailed"] as const);
    else if (choice.startsWith("Tone")) next.tone = await pick(ctx, "Tone", next.tone, ["direct", "collaborative", "strict", "neutral"] as const);
    else if (choice.startsWith("Assumptions")) next.assumptionsPolicy = await pick(ctx, "Assumptions", next.assumptionsPolicy, ["include", "omit", "only-if-needed"] as const);
    else if (choice.startsWith("Questions")) next.questionsPolicy = await pick(ctx, "Questions", next.questionsPolicy, ["include-in-output", "omit", "max-3", "max-5"] as const);
    else if (choice.startsWith("Acceptance")) next.acceptanceCriteria = await pick(ctx, "Acceptance criteria", next.acceptanceCriteria, ["none", "add-if-useful", "required"] as const);
    else if (choice.startsWith("Context")) next.contextPolicy = await pick(ctx, "Context policy", next.contextPolicy, ["raw-only", "raw-plus-session-tail", "custom"] as const);
    else if (choice.startsWith("Final")) next.finalPromptBehavior = await pick(ctx, "Final behavior", next.finalPromptBehavior, ["replace-editor", "copy-only"] as const);
    else if (choice.startsWith("Preserve")) next.preserveUserVoice = !next.preserveUserVoice;
    else if (choice.startsWith("Resolve")) next.resolveContradictions = !next.resolveContradictions;
    else if (choice.startsWith("Latest")) next.latestNoteWins = !next.latestNoteWins;
    ctx.ui.notify(renderOptionsSummary(next), "info");
  }
}
