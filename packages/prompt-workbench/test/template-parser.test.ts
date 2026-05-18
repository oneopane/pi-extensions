import { describe, expect, test } from "bun:test";
import { parsePromptTemplate } from "../template-parser";

function template(frontmatter: string, body = "Improve the user's rough notes.") {
  return `---\n${frontmatter.trim()}\n---\n\n${body}\n`;
}

describe("prompt template parser", () => {
  test("parses required metadata, default options, selection hints, and body", () => {
    const parsed = parsePromptTemplate(template(`
id: test-template
label: Test Template
description: Useful for tests
defaultOptions:
  verbosity: detailed
  tone: collaborative
  preserveUserVoice: true
selectionHints:
  - coding
  - read-only
`), "fixture.md");

    expect(parsed.id).toBe("test-template");
    expect(parsed.label).toBe("Test Template");
    expect(parsed.description).toBe("Useful for tests");
    expect(parsed.defaultOptions).toEqual({ verbosity: "detailed", tone: "collaborative", preserveUserVoice: true });
    expect(parsed.selectionHints).toEqual(["coding", "read-only"]);
    expect(parsed.body).toBe("Improve the user's rough notes.");
  });

  test("requires YAML frontmatter and required fields", () => {
    expect(() => parsePromptTemplate("No frontmatter", "missing.md")).toThrow(/missing YAML frontmatter/);
    expect(() => parsePromptTemplate(template("id: only-id"), "missing-fields.md")).toThrow(/missing required field\(s\): label, description/);
  });

  test("rejects invalid default option keys and values", () => {
    expect(() => parsePromptTemplate(template(`
id: bad-key
label: Bad Key
description: Has an unknown option
defaultOptions:
  madeUp: true
`), "bad-key.md")).toThrow(/unknown option 'madeUp'/);

    expect(() => parsePromptTemplate(template(`
id: bad-value
label: Bad Value
description: Has an invalid value
defaultOptions:
  verbosity: extremely
`), "bad-value.md")).toThrow(/defaultOptions\.verbosity has invalid value 'extremely'/);
  });

  test("rejects empty template bodies", () => {
    expect(() => parsePromptTemplate(template(`
id: empty
label: Empty
description: Empty body
`, ""), "empty.md")).toThrow(/empty body/);
  });
});
