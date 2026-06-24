import { describe, expect, test } from "bun:test";
import { parseStatus, commandString, classifyOwnership, isJjShellCommand, type TouchRecord } from "../src/core";
import { __testing } from "../index";

describe("jj parsers and formatting", () => {
  test("parses jj status changed rows", () => {
    expect(parseStatus("M package.json\nA packages/jujutsu-axi/index.ts\nWorking copy has no changes.")).toEqual([
      { status: "M", path: "package.json" },
      { status: "A", path: "packages/jujutsu-axi/index.ts" },
    ]);
  });

  test("quotes command arguments safely", () => {
    expect(commandString(["jj", "commit", "-m", "hello world"])).toBe("jj commit -m 'hello world'");
  });

  test("detects direct jj shell commands", () => {
    expect(isJjShellCommand("jj status")).toBe(true);
    expect(isJjShellCommand("cd repo && jj commit -m hi")).toBe(true);
    expect(isJjShellCommand("/opt/homebrew/bin/jj log")).toBe(true);
    expect(isJjShellCommand("echo jj status")).toBe(false);
  });
});

describe("path ownership", () => {
  test("classifies unattributed, current, other, and shared paths", () => {
    const touches: TouchRecord[] = [
      { version: 1, timestamp: 1, repoRoot: "/r", sessionFile: "s1", toolName: "edit", operation: "write", paths: ["a.ts", "shared.ts"] },
      { version: 1, timestamp: 2, repoRoot: "/r", sessionFile: "s2", toolName: "edit", operation: "write", paths: ["b.ts", "shared.ts"] },
    ];
    expect(classifyOwnership([
      { status: "M", path: "a.ts" },
      { status: "M", path: "b.ts" },
      { status: "M", path: "shared.ts" },
      { status: "M", path: "c.ts" },
    ], touches, "s1").map((r) => [r.path, r.ownership])).toEqual([
      ["a.ts", "current_session"],
      ["b.ts", "other_session"],
      ["shared.ts", "shared_path"],
      ["c.ts", "unattributed"],
    ]);
  });
});

describe("message suggestions", () => {
  test("suggests domain messages", () => {
    expect(__testing.suggestMessage(["packages/workflows/index.ts"])).toBe("workflow: update orchestration");
    expect(__testing.suggestMessage(["README.md"])).toBe("docs: update documentation");
    expect(__testing.suggestMessage(["x.ts"], "feat: custom")).toBe("feat: custom");
  });
});
