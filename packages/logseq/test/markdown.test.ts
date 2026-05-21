import { describe, expect, test } from "bun:test";
import { appendBlockToContent, formatLogseqBlocks } from "../src/markdown";

describe("Logseq Markdown helpers", () => {
  test("formats simple blocks", () => {
    expect(formatLogseqBlocks(["first", "second"])).toBe("- first\n- second\n");
  });

  test("formats nested blocks with tab indentation", () => {
    expect(formatLogseqBlocks([{ text: "parent", children: [{ text: "child" }] }])).toBe("- parent\n\t- child\n");
  });

  test("indents multiline continuation lines", () => {
    expect(formatLogseqBlocks(["line one\nline two"])).toBe("- line one\n  line two\n");
  });

  test("appends after a single trailing newline", () => {
    expect(appendBlockToContent("- old\n\n", ["new"])).toBe("- old\n- new\n");
  });
});
