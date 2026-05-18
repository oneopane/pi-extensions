import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getImprovementKit, installImprovementKit } from "../src/sdk";
import { registerPamImprovementKitDomain } from "../../pam/src/integrations/improvementKit";

describe("Improvement Kit SDK vs extension installer", () => {
  test("getImprovementKit is side-effect-free", async () => {
    const tools: string[] = [];
    const commands: string[] = [];
    const sessionHandlers: unknown[] = [];
    const pi = {
      on: (event: string, handler: unknown) => { if (event === "session_start") sessionHandlers.push(handler); },
      getCommands: () => [],
      getAllTools: () => [],
      registerTool: (tool: any) => tools.push(tool.name),
      registerCommand: (name: string) => commands.push(name)
    };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-sdk-test-"));

    const kit = getImprovementKit(pi as any, { storeDir: join(root, "store") });
    await kit.feedback.record({ body: "library-only" });

    expect(tools).toEqual([]);
    expect(commands).toEqual([]);
    expect(sessionHandlers).toEqual([]);
  });

  test("installImprovementKit registers extension surfaces once even after SDK access", async () => {
    const tools: string[] = [];
    const commands: string[] = [];
    const sessionHandlers: unknown[] = [];
    const pi = {
      on: (event: string, handler: unknown) => { if (event === "session_start") sessionHandlers.push(handler); },
      getCommands: () => [],
      getAllTools: () => [],
      registerTool: (tool: any) => tools.push(tool.name),
      registerCommand: (name: string) => commands.push(name)
    };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-install-test-"));

    const sdkKit = getImprovementKit(pi as any, { storeDir: join(root, "store") });
    const installedKit = installImprovementKit(pi as any);
    installImprovementKit(pi as any);

    expect(installedKit).toBe(sdkKit);
    expect(tools).toEqual(["feedback_record"]);
    expect(commands).toEqual(["fb", "form"]);
    expect(sessionHandlers).toHaveLength(1);
  });

  test("PAM adapter and standalone installer compose without duplicate generic surfaces", async () => {
    const tools: string[] = [];
    const commands: string[] = [];
    const pi = {
      on() {},
      getCommands: () => [],
      getAllTools: () => [],
      registerTool: (tool: any) => tools.push(tool.name),
      registerCommand: (name: string) => commands.push(name)
    };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-compose-test-"));
    const oldStore = process.env.IMPROVEMENT_KIT_STORE_DIR;
    process.env.IMPROVEMENT_KIT_STORE_DIR = join(root, "store");
    try {
      const pamKit = registerPamImprovementKitDomain(pi as any);
      expect(pamKit.feedback.getDomain("pam")?.displayName).toBe("Persistent Agent Mesh");
      expect(tools).toEqual([]);
      expect(commands).toEqual([]);

      const installedKit = installImprovementKit(pi as any, { storeDir: join(root, "other-store") });
      installImprovementKit(pi as any);

      expect(installedKit).toBe(pamKit);
      expect(tools).toEqual(["feedback_record"]);
      expect(commands).toEqual(["fb", "form"]);
    } finally {
      if (oldStore === undefined) delete process.env.IMPROVEMENT_KIT_STORE_DIR;
      else process.env.IMPROVEMENT_KIT_STORE_DIR = oldStore;
    }
  });
});
