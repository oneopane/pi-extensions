import { describe, expect, test } from "bun:test";
import { classifySessionShellCommand, formatSessionQueryResult } from "@oneopane/shared/session-axi";

describe("session-axi extension helpers", () => {
  test("formats empty query output", () => {
    const text = formatSessionQueryResult({ kind: "session_query", mode: "recent", scope: "project", total: 0, sessions: [], hits: [], scannedFiles: 0, warnings: [], truncated: false });
    expect(text).toContain("session_query:");
    expect(text).toContain("0 results");
  });

  test("recognizes session JSONL shell commands", () => {
    expect(classifySessionShellCommand("python3 - <<'PY'\nfrom pathlib import Path\nPath('~/.pi/agent/sessions').expanduser()\nPY")?.tool).toContain("session");
    expect(classifySessionShellCommand("rg -n Runtime packages")?.tool).toBeUndefined();
  });
});
