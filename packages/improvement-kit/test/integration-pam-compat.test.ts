import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getImprovementKit } from "../src/sdk";
import { ImprovementKitStore } from "@oneopane/shared/storage";
import { registerPamImprovementKitDomain } from "../../pam/src/integrations/improvementKit";
import { MeshStore } from "../../pam/src/store";
import { serviceContext } from "../../pam/src/services/context";
import { improveService } from "../../pam/src/services/improvement";

let root = "";
let oldKitStore: string | undefined;
let oldMirror: string | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ik-pam-compat-"));
  oldKitStore = process.env.IMPROVEMENT_KIT_STORE_DIR;
  oldMirror = process.env.PAM_FEEDBACK_LEGACY_MIRROR;
  process.env.IMPROVEMENT_KIT_STORE_DIR = join(root, "kit");
  delete process.env.PAM_FEEDBACK_LEGACY_MIRROR;
});

afterEach(async () => {
  if (oldKitStore === undefined) delete process.env.IMPROVEMENT_KIT_STORE_DIR; else process.env.IMPROVEMENT_KIT_STORE_DIR = oldKitStore;
  if (oldMirror === undefined) delete process.env.PAM_FEEDBACK_LEGACY_MIRROR; else process.env.PAM_FEEDBACK_LEGACY_MIRROR = oldMirror;
  await rm(root, { recursive: true, force: true });
});

describe("Improvement Kit + PAM compatibility integration", () => {
  test("PAM domain registration and wrapper service record into kit store", async () => {
    const commands: string[] = [];
    const tools: string[] = [];
    const pi = {
      on() {},
      getCommands: () => [],
      getAllTools: () => [],
      registerCommand(name: string) { commands.push(name); },
      registerTool(tool: any) { tools.push(tool.name); }
    } as any;

    const kit = registerPamImprovementKitDomain(pi);
    expect(commands).toEqual([]);
    expect(tools).toEqual([]);
    expect(getImprovementKit(pi).feedback.getDomain("pam")?.displayName).toBe("Persistent Agent Mesh");
    expect(kit.feedback.getDomain("pam")?.categories.some(category => category.id === "protocol")).toBe(true);

    const pamStore = new MeshStore(join(root, "pam-store"), root);
    await pamStore.init();
    const result = await improveService(serviceContext(pamStore), { action: "note", note: "compat note", topic: "migration" });

    const kitState = await new ImprovementKitStore(process.env.IMPROVEMENT_KIT_STORE_DIR).load();
    const records = Object.values(kitState.feedbackRecords);
    expect(result.record.id).toMatch(/^fb-/);
    expect(records).toHaveLength(1);
    expect(records[0].domain).toBe("pam");
    expect(records[0].body).toBe("compat note");

    const pamEvents = await pamStore.readEvents();
    expect(pamEvents.some(event => event.eventType.startsWith("self_improvement."))).toBe(false);
  });
});
