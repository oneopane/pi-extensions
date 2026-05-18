import type { MarkdownSection, ParsedImproveOutput } from "./types";

function unescapeXml(value: string): string {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function extractTag(raw: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = raw.match(re);
  return match?.[1]?.trim() ? unescapeXml(match[1]!.trim()) : undefined;
}

export function parseMarkdownSections(markdown: string): MarkdownSection[] {
  const lines = markdown.split(/\r?\n/);
  const headings: Array<{ line: number; level: number; heading: string }> = [];
  lines.forEach((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) headings.push({ line: index, level: match[1]!.length, heading: match[2]!.trim() });
  });

  return headings.map((heading, index) => {
    const next = headings[index + 1];
    const endLine = next ? next.line - 1 : lines.length - 1;
    return {
      index,
      heading: heading.heading,
      level: heading.level,
      startLine: heading.line,
      endLine,
      text: lines.slice(heading.line, endLine + 1).join("\n"),
    };
  });
}

export function removeMarkdownSection(markdown: string, section: MarkdownSection): string {
  const lines = markdown.split(/\r?\n/);
  lines.splice(section.startLine, section.endLine - section.startLine + 1);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function replaceMarkdownSection(markdown: string, section: MarkdownSection, replacement: string): string {
  const lines = markdown.split(/\r?\n/);
  lines.splice(section.startLine, section.endLine - section.startLine + 1, ...replacement.split(/\r?\n/));
  return lines.join("\n").trim();
}

export function composeWorkbenchNotesText(parsed: Pick<ParsedImproveOutput, "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return [
    parsed.workbenchNotes?.trim() ? `## Workbench notes\n\n${parsed.workbenchNotes.trim()}` : "",
    parsed.assumptions?.trim() ? `## Assumptions\n\n${parsed.assumptions.trim()}` : "",
    parsed.questions?.trim() ? `## Questions\n\n${parsed.questions.trim()}` : "",
    parsed.changeLog?.trim() ? `## Change log\n\n${parsed.changeLog.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function composePromptPreviewText(parsed: Pick<ParsedImproveOutput, "improvedPrompt" | "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return [parsed.improvedPrompt.trim(), composeWorkbenchNotesText(parsed)]
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function composeParsedOutputText(parsed: Pick<ParsedImproveOutput, "improvedPrompt" | "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return composePromptPreviewText(parsed);
}

export function parseImproveOutput(raw: string): ParsedImproveOutput {
  const improvedPrompt = extractTag(raw, "improved_prompt") ?? raw.trim();
  const parsed = {
    improvedPrompt,
    workbenchNotes: extractTag(raw, "workbench_notes"),
    assumptions: extractTag(raw, "assumptions"),
    questions: extractTag(raw, "questions"),
    changeLog: extractTag(raw, "change_log"),
    raw,
    sections: [] as MarkdownSection[],
  };
  parsed.sections = parseMarkdownSections(composeParsedOutputText(parsed));
  return parsed;
}
