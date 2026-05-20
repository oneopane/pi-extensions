import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { createIsolatedPiEnvironment } from "../../../test/pi-isolation";
import { startPiRpc } from "../../../test/pi-rpc-process";

const repoRoot = resolve(import.meta.dir, "..", "..", "..");
const rpcSmokeTest = process.env.PI_IMPROVEMENT_KIT_RPC_SMOKE === "1" ? test : test.skip;

describe("Improvement Kit RPC command smoke", () => {
  rpcSmokeTest("discovers /fb and /form with an isolated Improvement Kit store", async () => {
    const isolated = await createIsolatedPiEnvironment("improvement-kit-rpc-");
    const storeDir = join(isolated.root, "improvement-kit-store");
    const rpc = startPiRpc(["--no-session", "--no-extensions", "-e", "./packages/improvement-kit/index.ts"], {
      cwd: repoRoot,
      env: { ...isolated.env, IMPROVEMENT_KIT_STORE_DIR: storeDir }
    });

    try {
      const responsePromise = rpc.waitForResponse("commands");
      rpc.send({ id: "commands", type: "get_commands" });
      const response = await responsePromise;

      expect(response.success).toBe(true);
      const commands = response.data.commands as Array<{ name: string; description?: string; sourceInfo?: { path?: string } }>;
      const commandNames = commands.map(command => command.name);
      expect(commandNames).toContain("fb");
      expect(commandNames).toContain("form");
      const fb = commands.find(command => command.name === "fb");
      expect(fb?.description).toContain("Improvement Kit feedback");
      expect(fb?.sourceInfo?.path).toEndWith("packages/improvement-kit/index.ts");
    } finally {
      rpc.close();
      await isolated.cleanup();
    }
  });
});
