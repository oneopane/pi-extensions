import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  classifySessionShellCommand,
  formatSessionQueryResult,
  formatSessionReadResult,
  parseSessionFile,
  runSessionQuery,
  runSessionRead,
  runSessionReport,
} from "../src/session-axi/index";

function writeFixture(root: string): string {
  const file = join(root, "session.jsonl");
  const entries = [
    { type: "session", version: 3, id: "sess-1", timestamp: "2026-06-24T00:00:00.000Z", cwd: root },
    { type: "message", id: "u1", timestamp: "2026-06-24T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "hello session" }] } },
    { type: "message", id: "a1", timestamp: "2026-06-24T00:00:02.000Z", message: { role: "assistant", content: [{ type: "toolCall", id: "call-1", name: "bash", arguments: { command: "echo secret token=abc123" } }] } },
    { type: "message", id: "r1", timestamp: "2026-06-24T00:00:03.000Z", message: { role: "toolResult", toolCallId: "call-1", toolName: "bash", content: [{ type: "text", text: "ok" }], isError: false } },
    { type: "message", id: "a2", timestamp: "2026-06-24T00:00:04.000Z", message: { role: "assistant", content: [{ type: "text", text: "done" }] } },
  ];
  writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n", "utf8");
  return file;
}

describe("session-axi shared core", () => {
  test("parses redacted session entries and tool events", async () => {
    const root = mkdtempSync(join(tmpdir(), "session-axi-"));
    try {
      const file = writeFixture(root);
      const parsed = await parseSessionFile(file);
      expect(parsed.header?.id).toBe("sess-1");
      expect(parsed.totals.userMessages).toBe(1);
      expect(parsed.totals.assistantMessages).toBe(2);
      expect(parsed.totals.toolCalls).toBe(1);
      expect(parsed.totals.toolResults).toBe(1);
      expect(parsed.entries.find((entry) => entry.toolCalls.length)?.preview).toContain("token=<redacted>");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("queries, reads, and reports over allowed session roots", async () => {
    const root = mkdtempSync(join(tmpdir(), "session-axi-query-"));
    const previous = process.env.PI_CODING_AGENT_SESSION_DIR;
    process.env.PI_CODING_AGENT_SESSION_DIR = root;
    try {
      const file = writeFixture(root);
      const query = await runSessionQuery({ root, scope: "project", query: "hello", limit: 5 });
      expect(query.hits).toHaveLength(1);
      expect(formatSessionQueryResult(query)).toContain("session_query:");

      const read = await runSessionRead({ root, currentSessionFile: file, ref: "current", mode: "tools", includeToolArgs: true });
      expect(read.items.length).toBe(2);
      expect(formatSessionReadResult(read, { includeToolArgs: true })).toContain("tool_calls: 1");

      const report = await runSessionReport({ root, scope: "project", kind: "usage_stats" });
      expect(report.stats.toolCalls).toBe(1);
      expect(report.toolCounts.find((tool) => tool.toolName === "bash")?.calls).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_SESSION_DIR;
      else process.env.PI_CODING_AGENT_SESSION_DIR = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("classifies raw session-log shell inspection", () => {
    expect(classifySessionShellCommand("rg bash ~/.pi/agent/sessions")?.tool).toContain("session");
    expect(classifySessionShellCommand("bun run typecheck")).toBeUndefined();
  });
});
