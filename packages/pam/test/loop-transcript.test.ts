import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readLoopTranscriptTail } from "../src/ui/loopTranscript";

async function tempSession(lines: unknown[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pam-loop-transcript-"));
  const path = join(dir, "session.jsonl");
  await writeFile(path, lines.map(line => typeof line === "string" ? line : JSON.stringify(line)).join("\n") + "\n");
  return path;
}

describe("loop transcript tail", () => {
  test("renders a bounded active branch transcript from a Pi session file", async () => {
    const session = await tempSession([
      { type: "session", timestamp: "2026-01-01T00:00:00.000Z" },
      { id: "1", type: "message", timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "Please implement feature" } },
      { id: "2", parentId: "1", type: "message", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "Working on it" }, { type: "toolCall", name: "read" }] } },
      { id: "3", parentId: "2", type: "message", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "toolResult", content: "file contents" } }
    ]);

    const tail = await readLoopTranscriptTail(session, { maxEntries: 2 });
    expect(tail.truncated).toBe(true);
    expect(tail.rollup).toMatchObject({ messages: 3, toolCalls: 1, toolResults: 1, parseErrors: 0 });
    expect(tail.lines.map(line => line.text)).toEqual(["assistant: Working on it tool call read", "toolResult: file contents"]);
    expect(tail.lines[0].kind).toBe("tool");
  });

  test("falls back to bounded JSONL tail and reports parse warnings", async () => {
    const session = await tempSession([
      { id: "1", type: "message", message: { role: "user", content: "hello" } },
      "not-json",
      { id: "2", type: "custom", summary: "custom event" }
    ]);

    const tail = await readLoopTranscriptTail(session, { preferActiveBranch: false, maxBytes: 1024, maxEntries: 10 });
    expect(tail.warnings.some(warning => warning.includes("Unexpected"))).toBe(true);
    expect(tail.lines[0].text).toBe("user: hello");
    expect(tail.lines[1].text).toContain("parse error:");
    expect(tail.lines[2].text).toBe("custom: custom event");
  });

  test("returns clear warnings for missing session files", async () => {
    const noPath = await readLoopTranscriptTail(undefined);
    expect(noPath.warnings[0]).toContain("No session file");

    const missing = await readLoopTranscriptTail("/definitely/missing/session.jsonl");
    expect(missing.lines).toEqual([]);
    expect(missing.warnings.join("\n")).toContain("Unable to read session file");
  });
});
