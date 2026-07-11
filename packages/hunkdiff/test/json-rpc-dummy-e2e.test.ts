import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dummyModelArgs, dummyModelEnv } from "../../../test/dummy-pi";
import { parseJsonLines } from "../../../test/pi-jsonl";
import { startPiRpc } from "../../../test/pi-rpc-process";

const repoRoot = resolve(import.meta.dir, "..", "..", "..");
const rulesPath = "packages/hunkdiff/test/e2e-rules/hunk-session-list.rules.json";
const extensionPath = "./packages/hunkdiff/pi-extension/index.ts";
const originalCommand = process.env.HUNK_PI_COMMAND;
const tempDirs: string[] = [];

function writeFakeHunkSessionList() {
  const dir = mkdtempSync(join(tmpdir(), "hunk-dummy-cli-"));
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
  return script;
}

afterEach(() => {
  if (originalCommand === undefined) delete process.env.HUNK_PI_COMMAND;
  else process.env.HUNK_PI_COMMAND = originalCommand;
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("Hunkdiff dummy-model CLI/RPC e2e", () => {
  test("drives hunk_session_list in JSON mode", () => {
    const hunkCommand = writeFakeHunkSessionList();
    const result = spawnSync("pi", ["--mode", "json", ...dummyModelArgs({ extension: extensionPath }), "please list hunk sessions"], {
      cwd: repoRoot,
      env: { ...dummyModelEnv({ rulesPath }), HUNK_PI_COMMAND: hunkCommand },
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    const events = parseJsonLines(result.stdout);
    expect(events.some(event => event.type === "tool_execution_start" && event.toolName === "hunk_session_list")).toBe(true);
    expect(events.some(event => event.type === "tool_execution_end" && event.toolName === "hunk_session_list")).toBe(true);
    expect(events.some(event => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta.includes("Hunk session list completed deterministically."))).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "agent_settled" });
  });

  test("drives hunk_session_list in RPC mode", async () => {
    const hunkCommand = writeFakeHunkSessionList();
    const rpc = startPiRpc(["--no-session", ...dummyModelArgs({ extension: extensionPath, noSession: false })], {
      cwd: repoRoot,
      env: { ...dummyModelEnv({ rulesPath }), HUNK_PI_COMMAND: hunkCommand },
    });

    try {
      const eventsPromise = rpc.waitForEvent(event => event.type === "agent_end", "agent_end");
      rpc.send({ id: "hunk-prompt", type: "prompt", message: "please list hunk sessions" });
      const events = await eventsPromise;
      expect(events).toContainEqual({ id: "hunk-prompt", type: "response", command: "prompt", success: true });
      expect(events.some(event => event.type === "tool_execution_start" && event.toolName === "hunk_session_list")).toBe(true);
      expect(events.some(event => event.type === "tool_execution_end" && event.toolName === "hunk_session_list")).toBe(true);
      expect(events.some(event => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta.includes("Hunk session list completed deterministically."))).toBe(true);
    } finally {
      rpc.close();
    }
  });
});
