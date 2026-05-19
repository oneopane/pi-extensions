import { describe, expect, test } from "bun:test";
import {
  formatCommentAdd,
  formatCommentApply,
  formatCommentClear,
  formatCommentList,
  formatCommentRemove,
  formatNavigate,
  formatReload,
  formatSessionContext,
  formatSessionGet,
  formatSessionList,
  formatSessionReview,
  textContent,
} from "../pi-extension/format";

describe("Hunk Pi extension formatters", () => {
  test("summarizes sessions and review data compactly", () => {
    expect(formatSessionList({ sessions: [] })).toBe("No active Hunk sessions.");
    expect(
      formatSessionList({
        sessions: [{ sessionId: "s1", title: "repo diff", repoRoot: "/repo", fileCount: 2 }],
      }),
    ).toContain("s1: repo diff (2 files, /repo)");

    expect(
      formatSessionGet({
        session: {
          sessionId: "s1",
          title: "repo diff",
          repoRoot: "/repo",
          cwd: "/repo",
          files: [{ hunkCount: 2 }, { hunks: [{}, {}] }],
          snapshot: { state: { selectedFilePath: "src/app.ts", selectedHunkIndex: 1 } },
        },
      }),
    ).toContain("2 files, 4 hunks");

    expect(
      formatSessionContext({
        context: {
          sessionId: "s1",
          title: "repo diff",
          selectedFile: { path: "src/app.ts" },
          selectedHunk: { index: 2 },
          repoRoot: "/repo",
          liveCommentCount: 3,
        },
      }),
    ).toContain("focus: src/app.ts hunk 3");

    const reviewSummary = formatSessionReview(
      {
        review: {
          sessionId: "s1",
          title: "repo diff",
          selectedFile: { path: "src/app.ts" },
          selectedHunk: { index: 0 },
          reviewNoteCount: 1,
          files: [
            { path: "src/app.ts", additions: 4, deletions: 2, hunkCount: 2, patch: "big diff" },
          ],
        },
      },
      { includePatch: true, includeNotes: true },
    );
    expect(reviewSummary).toContain("1 file, 2 hunks");
    expect(reviewSummary).toContain("patches: included; notes: included (1)");
    expect(reviewSummary).not.toContain("big diff");
  });

  test("summarizes side-effect results", () => {
    expect(formatNavigate({ result: { filePath: "src/app.ts", hunkIndex: 1 } })).toBe(
      "Focused src/app.ts hunk 2.",
    );
    expect(
      formatReload({ result: { sessionId: "s1", title: "repo diff", fileCount: 2, selectedFilePath: "README.md", selectedHunkIndex: 0 } }),
    ).toContain("Reloaded s1 with repo diff (2 files)");
    expect(
      formatCommentAdd({ result: { commentId: "c1", filePath: "README.md", line: 9, hunkIndex: 0 } }),
    ).toBe("Added comment c1 on README.md:9 (hunk 1).");
    expect(formatCommentApply({ result: { applied: [{ commentId: "c1" }, { commentId: "c2" }] } })).toBe(
      "Applied 2 comments: c1, c2.",
    );
    expect(
      formatCommentList({ comments: [{ commentId: "c1", filePath: "README.md", line: 3, summary: "Clarify" }] }),
    ).toContain("c1 README.md:3: Clarify");
    expect(formatCommentRemove({ result: { commentId: "c1", remainingCommentCount: 0 } })).toBe(
      "Removed comment c1; 0 comments remain.",
    );
    expect(formatCommentClear({ result: { removedCount: 2, remainingCommentCount: 1, filePath: "README.md" } })).toBe(
      "Cleared 2 comments from README.md; 1 comment remains.",
    );
  });

  test("truncates tool content summaries", () => {
    const content = textContent("x".repeat(8_200));
    expect(content[0].text.length).toBeLessThan(8_100);
    expect(content[0].text).toContain("summary truncated");
  });
});
