import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createIsolatedPiEnvironment } from "../../../test/pi-isolation";
import { startPiRpc } from "../../../test/pi-rpc-process";

const repoRoot = resolve(import.meta.dir, "..", "..", "..");
const rpcSmokeTest = process.env.PI_RPC_EXTENSION_SMOKE === "1" ? test : test.skip;

describe("Pi RPC extension smoke", () => {
  rpcSmokeTest("discovers package extension commands through get_commands", async () => {
    const isolated = await createIsolatedPiEnvironment("pi-rpc-smoke-");
    const rpc = startPiRpc(["--no-session", "--no-extensions", "-e", repoRoot], { cwd: repoRoot, env: isolated.env });

    try {
      const responsePromise = rpc.waitForResponse("commands");
      rpc.send({ id: "commands", type: "get_commands" });
      const response = await responsePromise;

      expect(response.success).toBe(true);
      const commandNames = response.data.commands.map((command: any) => command.name);
      expect(commandNames).toContain("prompt:improve");
      expect(commandNames).toContain("prompt:workbench");
      expect(commandNames).toContain("handoff");
      expect(commandNames).toContain("handoff:rfc");
      expect(commandNames.some((name: string) => name.startsWith("clarify:"))).toBe(false);
      expect(commandNames).toContain("logseq");
    } finally {
      rpc.close();
      await isolated.cleanup();
    }
  }, 10_000);
});
