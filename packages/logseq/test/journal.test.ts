import { describe, expect, test } from "bun:test";
import { journalFileName, parseIsoDate } from "../src/journal";

describe("Logseq journal helpers", () => {
  test("formats classic journal file names", () => {
    expect(journalFileName("2026-06-15")).toBe("2026_06_15.md");
    expect(journalFileName(new Date(2026, 0, 5))).toBe("2026_01_05.md");
  });

  test("rejects invalid ISO dates", () => {
    expect(() => parseIsoDate("2026-02-30")).toThrow(/Invalid journal date/);
    expect(() => parseIsoDate("06/15/2026")).toThrow(/YYYY-MM-DD/);
  });
});
