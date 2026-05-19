import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveHunkInvocation, runHunkJson } from "../pi-extension/cli";

const originalCommand = process.env.HUNK_PI_COMMAND;
const tempDirs: string[] = [];

afterEach(() => {
  if (originalCommand === undefined) {
    delete process.env.HUNK_PI_COMMAND;
  } else {
    process.env.HUNK_PI_COMMAND = originalCommand;
  }

  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function writeFakeHunk(source: string) {
  const dir = mkdtempSync(join(tmpdir(), "hunk-pi-runner-"));
  tempDirs.push(dir);
  const binDir = join(dir, "bin");
  const script = join(binDir, "hunk.cjs");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(script, source);
  chmodSync(script, 0o755);
  process.env.HUNK_PI_COMMAND = script;
  return script;
}

describe("Hunk Pi extension CLI runner", () => {
  test("uses HUNK_PI_COMMAND and parses JSON stdout", async () => {
    const script = writeFakeHunk(`
      const fs = require("node:fs");
      const stdin = fs.readFileSync(0, "utf8");
      process.stdout.write(JSON.stringify({ args: process.argv.slice(2), stdin }));
    `);

    expect(resolveHunkInvocation()).toMatchObject({
      command: process.execPath,
      argsPrefix: [script],
      displayCommand: script,
    });

    await expect(runHunkJson(["session", "list", "--json"], undefined, { stdin: "payload" })).resolves.toEqual({
      args: ["session", "list", "--json"],
      stdin: "payload",
    });
  });

  test("throws clear errors for non-zero exits", async () => {
    writeFakeHunk(`
      process.stdout.write("partial out");
      process.stderr.write("bad news");
      process.exit(12);
    `);

    await expect(runHunkJson(["session", "list", "--json"])).rejects.toThrow(
      "Hunk command failed with exit code 12",
    );
    await expect(runHunkJson(["session", "list", "--json"])).rejects.toThrow("bad news");
  });

  test("throws clear errors for invalid JSON", async () => {
    writeFakeHunk(`
      process.stdout.write("not json");
    `);

    await expect(runHunkJson(["session", "list", "--json"])).rejects.toThrow(
      "did not emit valid JSON",
    );
  });

  test("terminates child processes on abort", async () => {
    writeFakeHunk(`
      setTimeout(() => process.stdout.write(JSON.stringify({ done: true })), 10_000);
    `);
    const controller = new AbortController();
    const promise = runHunkJson(["session", "list", "--json"], controller.signal);
    controller.abort();
    await expect(promise).rejects.toThrow("aborted");
  });
});
