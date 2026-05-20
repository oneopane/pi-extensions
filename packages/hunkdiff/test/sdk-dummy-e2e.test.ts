import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDummySdkSession } from "../../../test/pi-sdk-session";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const originalCommand = process.env.HUNK_PI_COMMAND;
const tempDirs: string[] = [];

afterEach(() => {
  if (originalCommand === undefined) delete process.env.HUNK_PI_COMMAND;
  else process.env.HUNK_PI_COMMAND = originalCommand;
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function writeFakeHunkSessionList() {
  const dir = mkdtempSync(join(tmpdir(), "hunk-dummy-sdk-"));
  tempDirs.push(dir);
  const binDir = join(dir, "bin");
  const script = join(binDir, "hunk.cjs");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(script, `
    if (process.argv.slice(2).join(" ") !== "session list --json") {
      console.error("unexpected hunk args", process.argv.slice(2).join(" "));
      process.exit(2);
    }
    process.stdout.write(JSON.stringify({ sessions: [] }));
  `);
  chmodSync(script, 0o755);
  process.env.HUNK_PI_COMMAND = script;
}

describe("Hunkdiff dummy-model SDK e2e", () => {
  test("drives hunk_session_list through the normal SDK tool loop", async () => {
    writeFakeHunkSessionList();
    const { session, cleanup } = await createDummySdkSession({
      cwd: packageDir,
      rulesPath: "test/e2e-rules/hunk-session-list.rules.json",
      extensionPaths: ["pi-extension/index.ts"],
      tools: ["hunk_session_list"],
    });
    try {
      const toolEvents: string[] = [];
      session.subscribe((event: any) => {
        if (event.type === "tool_execution_start" || event.type === "tool_execution_end") toolEvents.push(`${event.type}:${event.toolName}`);
      });

      await session.prompt("please list hunk sessions");

      expect(toolEvents).toEqual(["tool_execution_start:hunk_session_list", "tool_execution_end:hunk_session_list"]);
      const final = session.messages.at(-1);
      expect(final?.role).toBe("assistant");
      if (final?.role === "assistant") {
        expect(final.content).toContainEqual({ type: "text", text: "Hunk session list completed deterministically." });
      }
    } finally {
      await cleanup();
    }
  });
});
