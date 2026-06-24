import { describe, expect, test } from "bun:test";
import { parseStatus, commandString, classifyOwnership, isJjShellCommand, parseWorkspaceList, splitChangeRange, type TouchRecord } from "../src/core";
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

  test("parses workspace list rows tolerantly", () => {
    expect(parseWorkspaceList("default: /repo/main (current)\ndocs: /repo/docs\nstale: /missing/path (stale)")).toEqual([
      { name: "default", path: "/repo/main", current: true, stale: false, raw: "default: /repo/main (current)" },
      { name: "docs", path: "/repo/docs", current: false, stale: false, raw: "docs: /repo/docs" },
      { name: "stale", path: "/missing/path", current: false, stale: true, raw: "stale: /missing/path (stale)" },
    ]);
  });

  test("splits jj change ranges for merge plans", () => {
    expect(splitChangeRange("abc::def")).toEqual({ first: "abc", last: "def" });
    expect(splitChangeRange("solo")).toEqual({ first: "solo", last: "solo" });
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

  test("classifies workspace ownership when session ownership is absent", () => {
    const touches: TouchRecord[] = [
      { version: 1, timestamp: 1, repoRoot: "/r", workspaceName: "w1", toolName: "jj_workspace_create", operation: "workspace_create", paths: ["a.ts", "shared.ts"] },
      { version: 1, timestamp: 2, repoRoot: "/r", workspaceName: "w2", toolName: "jj_workspace_create", operation: "workspace_create", paths: ["b.ts", "shared.ts"] },
    ];
    expect(classifyOwnership([
      { status: "M", path: "a.ts" },
      { status: "M", path: "b.ts" },
      { status: "M", path: "shared.ts" },
    ], touches, undefined, "w1").map((r) => [r.path, r.ownership])).toEqual([
      ["a.ts", "current_workspace"],
      ["b.ts", "other_workspace"],
      ["shared.ts", "shared_path"],
    ]);
  });
});

describe("message suggestions and dashboard compatibility", () => {
  test("suggests domain messages", () => {
    expect(__testing.suggestMessage(["packages/workflows/index.ts"])).toBe("workflow: update orchestration");
    expect(__testing.suggestMessage(["README.md"])).toBe("docs: update documentation");
    expect(__testing.suggestMessage(["x.ts"], "feat: custom")).toBe("feat: custom");
  });

  test("maps legacy workspace scopes to dashboard views", () => {
    expect(__testing.workspaceScopeToDashboardView()).toBe("current");
    expect(__testing.workspaceScopeToDashboardView("summary")).toBe("current");
    expect(__testing.workspaceScopeToDashboardView("merge_survey")).toBe("merge_survey");
  });

  test("orders workspace ranges by explicit merge order", () => {
    expect(__testing.orderWorkspaceRanges([
      { workspace: "b", range: "b1" },
      { workspace: "a", range: "a1" },
    ], ["a", "b"]).map((r) => r.workspace)).toEqual(["a", "b"]);
  });

  test("builds revsets for stack and revset diff inspection", () => {
    expect(__testing.revisionRevset({ revisions: ["abc", "def", "abc"] })).toBe("abc | def");
    expect(__testing.revisionRevset({ revset: "x::y", revisions: ["abc"] })).toBe("x::y");
    expect(__testing.diffRevsetArgs({ revisions: ["abc"] })).toEqual(["-r", "abc"]);
  });
});
