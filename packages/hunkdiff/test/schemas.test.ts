import { describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import {
  buildCommentAddArgs,
  buildCommentApplyCommand,
  buildCommentClearArgs,
  buildCommentListArgs,
  buildCommentRemoveArgs,
  buildContextArgs,
  buildGetArgs,
  buildListArgs,
  buildNavigateArgs,
  buildReloadArgs,
  buildReviewArgs,
} from "../pi-extension/schemas";

const cwd = realpathSync.native(process.cwd());
const missingWindow = "/tmp/window-does-not-exist";
const missingRepo = "/repo-does-not-exist";

describe("Hunk Pi extension argv builders", () => {
  test("builds selector-based inspect commands", () => {
    expect(buildListArgs()).toEqual(["session", "list", "--json"]);
    expect(buildGetArgs({ repo: "." })).toEqual(["session", "get", "--repo", cwd, "--json"]);
    expect(buildContextArgs({ sessionId: "s1" })).toEqual(["session", "context", "s1", "--json"]);
    expect(buildReviewArgs({ repo: ".", includePatch: true, includeNotes: true })).toEqual([
      "session",
      "review",
      "--repo",
      cwd,
      "--include-patch",
      "--include-notes",
      "--json",
    ]);
  });

  test("validates navigate target modes", () => {
    expect(buildNavigateArgs({ repo: ".", filePath: "src/app.ts", hunk: 2 })).toEqual([
      "session",
      "navigate",
      "--repo",
      cwd,
      "--file",
      "src/app.ts",
      "--hunk",
      "2",
      "--json",
    ]);
    expect(buildNavigateArgs({ sessionId: "s1", commentDirection: "next" })).toEqual([
      "session",
      "navigate",
      "s1",
      "--next-comment",
      "--json",
    ]);
    expect(() => buildNavigateArgs({ repo: ".", filePath: "src/app.ts" })).toThrow(
      "exactly one",
    );
    expect(() =>
      buildNavigateArgs({ repo: ".", filePath: "src/app.ts", hunk: 1, newLine: 4 }),
    ).toThrow("exactly one");
    expect(() => buildNavigateArgs({ repo: ".", commentDirection: "prev", filePath: "x" })).toThrow(
      "must not include filePath",
    );
  });

  test("builds reload commands without shell concatenation", () => {
    expect(
      buildReloadArgs({
        repo: ".",
        command: "diff",
        target: "main...feature",
        pathspecs: ["src/ui", "README.md"],
        staged: true,
        excludeUntracked: true,
      }),
    ).toEqual([
      "session",
      "reload",
      "--repo",
      cwd,
      "--json",
      "--",
      "diff",
      "--staged",
      "--exclude-untracked",
      "main...feature",
      "--",
      "src/ui",
      "README.md",
    ]);

    expect(buildReloadArgs({ sessionPath: missingWindow, source: missingRepo, command: "show" })).toEqual([
      "session",
      "reload",
      "--session-path",
      missingWindow,
      "--source",
      missingRepo,
      "--json",
      "--",
      "show",
    ]);
    expect(() => buildReloadArgs({ repo: ".", sessionId: "s1", command: "diff" })).toThrow(
      "only one",
    );
    expect(() => buildReloadArgs({ repo: ".", command: "show", staged: true })).toThrow(
      "staged",
    );
  });

  test("validates comment target modes and clear confirmation", () => {
    expect(
      buildCommentAddArgs({ repo: ".", filePath: "README.md", newLine: 12, summary: "Tighten" }),
    ).toEqual([
      "session",
      "comment",
      "add",
      "--repo",
      cwd,
      "--file",
      "README.md",
      "--summary",
      "Tighten",
      "--new-line",
      "12",
      "--json",
    ]);
    expect(() =>
      buildCommentAddArgs({ repo: ".", filePath: "README.md", oldLine: 1, newLine: 2, summary: "x" }),
    ).toThrow("exactly one");

    const batch = buildCommentApplyCommand({
      sessionId: "s1",
      focus: true,
      comments: [
        { filePath: "README.md", hunkNumber: 2, summary: "Explain" },
        { filePath: "src/app.ts", oldLine: 7, summary: "Check", author: "Pi" },
      ],
    });
    expect(batch.args).toEqual([
      "session",
      "comment",
      "apply",
      "s1",
      "--stdin",
      "--focus",
      "--json",
    ]);
    expect(JSON.parse(batch.stdin)).toEqual({
      comments: [
        { filePath: "README.md", hunkNumber: 2, summary: "Explain" },
        { filePath: "src/app.ts", oldLine: 7, summary: "Check", author: "Pi" },
      ],
    });
    expect(() =>
      buildCommentApplyCommand({
        repo: ".",
        comments: [{ filePath: "README.md", hunk: 1, newLine: 2, summary: "x" }],
      }),
    ).toThrow("exactly one");

    expect(buildCommentListArgs({ repo: ".", filePath: "README.md", type: "user" })).toEqual([
      "session",
      "comment",
      "list",
      "--repo",
      cwd,
      "--file",
      "README.md",
      "--type",
      "user",
      "--json",
    ]);
    expect(buildCommentRemoveArgs({ repo: ".", commentId: "c1" })).toEqual([
      "session",
      "comment",
      "rm",
      "--repo",
      cwd,
      "c1",
      "--json",
    ]);
    expect(buildCommentClearArgs({ repo: ".", filePath: "README.md", confirm: true })).toEqual([
      "session",
      "comment",
      "clear",
      "--repo",
      cwd,
      "--file",
      "README.md",
      "--yes",
      "--json",
    ]);
    expect(() => buildCommentClearArgs({ repo: ".", confirm: false })).toThrow("confirm");
  });
});
