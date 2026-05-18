import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { MarkdownSection } from "../types";
import { parseMarkdownSections, removeMarkdownSection, replaceMarkdownSection } from "../parser";

export type SectionEditResult =
  | { action: "updated"; markdown: string }
  | { action: "refine"; markdown: string; correctionNote: string };

export async function editSections(ctx: ExtensionCommandContext, markdown: string): Promise<SectionEditResult> {
  if (!ctx.hasUI) return { action: "updated", markdown };
  let current = markdown;

  while (true) {
    const sections = parseMarkdownSections(current);
    if (sections.length === 0) {
      ctx.ui.notify("No Markdown headings found to edit/remove.", "warning");
      return { action: "updated", markdown: current };
    }
    const labels = ["Done", ...sections.map((section) => `${section.index + 1}. ${"#".repeat(section.level)} ${section.heading}`)];
    const choice = await ctx.ui.select("Sections", labels);
    if (!choice || choice === "Done") return { action: "updated", markdown: current };
    const section = sections[labels.indexOf(choice) - 1] as MarkdownSection | undefined;
    if (!section) continue;
    const action = await ctx.ui.select(`Section: ${section.heading}`, ["Edit section", "Remove section", "Refine section", "Back"]);
    if (action === "Remove section") current = removeMarkdownSection(current, section);
    else if (action === "Refine section") {
      const note = await ctx.ui.editor(`Refine section: ${section.heading}`, "");
      if (note?.trim()) {
        return {
          action: "refine",
          markdown: current,
          correctionNote: `Only revise the section \"${section.heading}\" according to this note: ${note.trim()}\nKeep other sections semantically unchanged.`,
        };
      }
    } else if (action === "Edit section") {
      const edited = await ctx.ui.editor(`Edit section: ${section.heading}`, section.text);
      if (edited !== undefined) current = replaceMarkdownSection(current, section, edited);
    }
  }
}
