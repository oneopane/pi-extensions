import { describe, expect, test } from "bun:test";
import { escapePiPromptTemplatePlaceholders, renderPiPromptTemplateMarkdown, sanitizePiPromptTemplateName } from "../src/prompt/pi-template";

describe("Pi prompt-template Markdown rendering", () => {
  test("renders frontmatter with YAML-safe string values", () => {
    const result = renderPiPromptTemplateMarkdown({
      description: "Review: plan with \"quotes\"",
      argumentHint: "[focus: \"security\"]",
      bodyMarkdown: "# Prompt\n\nReview the plan.",
    });

    expect(result.markdown).toStartWith('---\ndescription: "Review: plan with \\"quotes\\""\nargument-hint: "[focus: \\"security\\"]"\n---');
    expect(result.markdown).toContain("# Prompt\n\nReview the plan.");
  });

  test("sanitizes command names and returns commands-directory-friendly file names", () => {
    expect(sanitizePiPromptTemplateName("/Prompt: Review Plan!")).toBe("prompt-review-plan");

    const result = renderPiPromptTemplateMarkdown({
      commandName: "/Prompt: Review Plan!",
      description: "Review",
      bodyMarkdown: "Body",
    });

    expect(result.commandName).toBe("prompt-review-plan");
    expect(result.fileName).toBe("prompt-review-plan.md");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "pi-prompt-template-normalized-name" }));
  });

  test("records diagnostics for empty names", () => {
    const result = renderPiPromptTemplateMarkdown({
      commandName: "   ",
      description: "Review",
      bodyMarkdown: "Body",
    });

    expect(result.commandName).toBe("prompt-template");
    expect(result.fileName).toBe("prompt-template.md");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "pi-prompt-template-empty-name", severity: "warning" }));
  });

  test("runtime arguments section emits exactly one live $ARGUMENTS and escapes body placeholders", () => {
    const result = renderPiPromptTemplateMarkdown({
      description: "Review",
      bodyMarkdown: "Body mentions $ARGUMENTS, $@, $1, $25, and ${file} literally.",
      escapeExistingPlaceholders: true,
      runtimeArguments: {
        enabled: true,
        heading: "Runtime arguments",
        description: "Use these as latest constraints.",
      },
    });

    expect(result.markdown.match(/\$ARGUMENTS/g)).toHaveLength(1);
    expect(result.markdown).toContain("Body mentions ＄ARGUMENTS, ＄@, ＄1, ＄25, and ＄{file} literally.");
    expect(result.markdown).toContain("## Runtime arguments\n\nUse these as latest constraints.\n\n$ARGUMENTS");
  });

  test("omits runtime arguments section when disabled", () => {
    const result = renderPiPromptTemplateMarkdown({
      description: "Review",
      bodyMarkdown: "Body mentions $ARGUMENTS literally.",
      escapeExistingPlaceholders: true,
      runtimeArguments: { enabled: false },
    });

    expect(result.markdown).not.toContain("## Runtime arguments");
    expect(result.markdown).not.toContain("$ARGUMENTS");
    expect(result.markdown).toContain("＄ARGUMENTS");
  });

  test("renders sanitized metadata comments", () => {
    const result = renderPiPromptTemplateMarkdown({
      description: "Review",
      bodyMarkdown: "Body",
      metadataComment: { schemaVersion: "v1", exportedAt: "now", executionAllowed: false, skipped: undefined },
    });

    expect(result.markdown).toContain("<!-- schemaVersion=v1 exportedAt=now executionAllowed=false -->");
  });

  test("placeholder escaping neutralizes all supported placeholder forms", () => {
    expect(escapePiPromptTemplatePlaceholders("$ARGUMENTS $@ $1 $20 ${path.to.value}")).toBe("＄ARGUMENTS ＄@ ＄1 ＄20 ＄{path.to.value}");
  });
});
