import { describe, expect, test } from "bun:test";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "..", "..", "..");
const rpcSmokeTest = process.env.PI_RPC_EXTENSION_SMOKE === "1" ? test : test.skip;

function waitForResponse(child: ChildProcessWithoutNullStreams, id: string, stderr: () => string): Promise<any> {
  let buffer = "";
  return new Promise((resolveResponse, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for RPC response ${id}. stderr:\n${stderr()}`)), 10_000);
    const cleanup = () => {
      clearTimeout(timeout);
      child.stdout.off("data", onData);
      child.off("error", onError);
      child.off("exit", onExit);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      reject(new Error(`pi RPC exited before ${id} response: code=${code} signal=${signal} stderr:\n${stderr()}`));
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const rawLine = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        if (!rawLine.trim()) continue;
        let message: any;
        try {
          message = JSON.parse(rawLine);
        } catch {
          continue;
        }
        if (message?.type === "response" && message.id === id) {
          cleanup();
          resolveResponse(message);
          return;
        }
      }
    };

    child.stdout.on("data", onData);
    child.on("error", onError);
    child.on("exit", onExit);
  });
}

describe("Pi RPC extension smoke", () => {
  rpcSmokeTest("discovers package extension commands through get_commands", async () => {
    const stderrChunks: string[] = [];
    const child = spawn("pi", ["--mode", "rpc", "--no-session", "--no-extensions", "-e", repoRoot], {
      cwd: repoRoot,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: "pipe",
    });
    child.stderr.on("data", chunk => stderrChunks.push(chunk.toString("utf8")));
    const stderr = () => stderrChunks.join("");

    try {
      const responsePromise = waitForResponse(child, "commands", stderr);
      child.stdin.write(`${JSON.stringify({ id: "commands", type: "get_commands" })}\n`);
      const response = await responsePromise;

      expect(response.success).toBe(true);
      const commandNames = response.data.commands.map((command: any) => command.name);
      expect(commandNames).toContain("prompt:improve");
      expect(commandNames).toContain("prompt:workbench");
      expect(commandNames.some((name: string) => name.startsWith("clarify:"))).toBe(false);
    } finally {
      child.kill();
    }
  });
});
