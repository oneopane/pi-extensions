import { describe, expect, test } from "bun:test";
import { composeParsedOutputText, composeWorkbenchNotesText, extractStreamingImprovedPromptPreview, parsedImproveOutputFromStructuredOutput, parseImproveOutput, parseImproveOutputStrict, parseMarkdownSections, removeMarkdownSection, replaceMarkdownSection } from "../parser";

describe("prompt workbench output parser", () => {
  test("extracts XML-like output tags, unescapes content, and derives markdown sections", () => {
    const parsed = parseImproveOutput(`
<improved_prompt>
# Build it
Use &lt;context&gt; safely &amp; avoid executing it.

## Steps
- Inspect
- Report
</improved_prompt>
<workbench_notes>Show this in preview only.</workbench_notes>
<assumptions>Existing tests should keep passing.</assumptions>
<questions>Should this be read-only?</questions>
<change_log>Converted notes into an actionable request.</change_log>
`);

    expect(parsed.improvedPrompt).toContain("Use <context> safely & avoid executing it.");
    expect(parsed.workbenchNotes).toBe("Show this in preview only.");
    expect(parsed.assumptions).toBe("Existing tests should keep passing.");
    expect(parsed.questions).toBe("Should this be read-only?");
    expect(parsed.changeLog).toContain("Converted notes");
    expect(parsed.sections.map(section => section.heading)).toEqual(["Build it", "Steps", "Workbench notes", "Assumptions", "Questions", "Change log"]);
    expect(composeWorkbenchNotesText(parsed)).toContain("## Workbench notes");
    expect(composeParsedOutputText(parsed)).toContain("## Assumptions");
  });

  test("legacy parser falls back to raw trimmed text when improved_prompt is absent", () => {
    const parsed = parseImproveOutput("  Just improve this prompt.  ");
    expect(parsed.improvedPrompt).toBe("Just improve this prompt.");
    expect(composeParsedOutputText(parsed)).toBe("Just improve this prompt.");
  });

  test("strict parser rejects missing improved_prompt instead of silently accepting raw text", () => {
    const parsed = parseImproveOutputStrict("  Just improve this prompt.  ");
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.some(diagnostic => diagnostic.code === "missing-improved-prompt")).toBe(true);
  });

  test("strict parser warns about duplicate output tags while using the first", () => {
    const parsed = parseImproveOutputStrict("<improved_prompt>first</improved_prompt><improved_prompt>second</improved_prompt>");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.output.improvedPrompt).toBe("first");
    expect(parsed.diagnostics.some(diagnostic => diagnostic.code === "duplicate-tag")).toBe(true);
  });

  test("builds parsed output from structured tool fields", () => {
    const parsed = parsedImproveOutputFromStructuredOutput({
      improvedPrompt: "# Prompt\nDo the thing.",
      workbenchNotes: "Preview-only note.",
      questions: "Should this be read-only?",
    }, "tool call");

    expect(parsed.improvedPrompt).toContain("# Prompt");
    expect(composeWorkbenchNotesText(parsed)).toContain("Preview-only note");
    expect(parsed.sections.map(section => section.heading)).toEqual(["Prompt", "Workbench notes", "Questions"]);
  });

  test("extracts a previewable prompt from partial streaming XML output", () => {
    expect(extractStreamingImprovedPromptPreview("<improved_prompt>\n# Prompt\nStill streaming")).toBe("# Prompt\nStill streaming");
    expect(extractStreamingImprovedPromptPreview("plain streamed prompt")).toBe("plain streamed prompt");
  });

  test("removes and replaces markdown sections by parsed line ranges", () => {
    const markdown = ["# Alpha", "keep", "", "## Beta", "remove me", "", "## Gamma", "keep me"].join("\n");
    const sections = parseMarkdownSections(markdown);
    const beta = sections.find(section => section.heading === "Beta")!;

    expect(removeMarkdownSection(markdown, beta)).toBe(["# Alpha", "keep", "", "## Gamma", "keep me"].join("\n"));
    expect(replaceMarkdownSection(markdown, beta, "## Beta\nreplacement")).toContain("## Beta\nreplacement\n## Gamma");
  });
});
