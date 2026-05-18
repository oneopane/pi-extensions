import { describe, expect, test } from "bun:test";
import { appendLineSection, appendSection, createSectionBuilder, fromAppender, renderSections, section } from "../src/ui/toolBox/sections";

describe("toolBox sections", () => {
  test("empty sections are skipped", () => {
    expect(section("Empty:", [])).toBeUndefined();
    expect(section("Empty:", [undefined, ""])).toBeUndefined();
  });

  test("section order is stable without priorities", () => {
    const builder = createSectionBuilder();
    builder.append("First:", ["a"]);
    builder.append("Second:", ["b"]);
    expect(builder.list().map(item => item.title)).toEqual(["First:", "Second:"]);
  });

  test("priority sorting is stable", () => {
    const builder = createSectionBuilder();
    builder.append("Later:", ["b"], 10);
    builder.append("Earlier:", ["a"], -1);
    builder.append("Also later:", ["c"], 10);
    expect(builder.list().map(item => item.title)).toEqual(["Earlier:", "Later:", "Also later:"]);
  });

  test("renderSections indents items", () => {
    expect(renderSections([{ title: "Title:", lines: ["one", "two"] }])).toEqual(["Title:", "  one", "  two"]);
  });

  test("appendLineSection appends indented string sections", () => {
    const lines: string[] = [];
    appendLineSection(lines, "Outcome:", ["ok", undefined, "done"]);
    appendLineSection(lines, "Empty:", []);
    expect(lines).toEqual(["Outcome:", "  ok", "  done"]);
  });

  test("appendSection helper and appender adapter work", () => {
    const provider = fromAppender((builder, ctx) => {
      appendSection(builder, "Result:", [String(ctx.details.status)]);
    });
    const sections = provider({
      result: {},
      details: { status: "ok" },
      profile: { label: "Example" },
      mode: "normal",
      status: "completed",
      options: {},
      helpers: {} as any
    });
    expect(sections).toEqual([{ title: "Result:", lines: ["ok"], priority: undefined }]);
  });
});
