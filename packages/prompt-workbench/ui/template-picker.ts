import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PromptTemplate } from "../types";

export async function pickTemplate(ctx: ExtensionCommandContext, templates: Map<string, PromptTemplate>, currentId: string): Promise<PromptTemplate | undefined> {
  if (!ctx.hasUI) return undefined;
  const sorted = [...templates.values()].sort((a, b) => a.label.localeCompare(b.label));
  const labels = sorted.map((template) => `${template.id === currentId ? "✓ " : "  "}${template.label} — ${template.description} [${template.id}]`);
  const choice = await ctx.ui.select("Template", labels);
  if (!choice) return undefined;
  const index = labels.indexOf(choice);
  return sorted[index];
}
