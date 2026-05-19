import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import persistentAgentMesh from "../index";
import { MeshStore } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { callAgentService } from "../src/services/dispatch";
import { serviceContext } from "../src/services/context";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-agent-progress-test-")); return new MeshStore(join(root, "store"), root); }

const oldFake = process.env.PAM_FAKE_SDK_DISPATCH;
beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; });
afterEach(() => { if (oldFake === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH; else process.env.PAM_FAKE_SDK_DISPATCH = oldFake; });

describe("PAM agent-call progress", () => {
  test("callAgentService emits prepared refs and SDK progress callbacks", async () => {
    const store = await tempStore();
    await new RuntimeRepo(store).ensureAgentRecord({ agentId: "progress-agent", role: "test", model: "anthropic/test" });
    const progress: any[] = [];

    const result = await callAgentService(serviceContext(store), { agent: "progress-agent", task: "return progress" }, { onProgress: event => progress.push(event) });

    expect(result.status).toBe("succeeded");
    expect(progress.map(event => event.phase)).toContain("prepared");
    expect(progress.map(event => event.phase)).toContain("sdk-event");
    const prepared = progress.find(event => event.phase === "prepared");
    expect(prepared).toMatchObject({ runId: result.runId, taskId: result.taskId, invocationId: result.invocationId, status: "running" });
    expect(prepared.manifestRef).toEqual(result.manifestRef);
    const sdkEvent = progress.find(event => event.phase === "sdk-event");
    expect(sdkEvent.event.type).toBe("pam.fake_sdk_dispatch");
    expect(sdkEvent.eventCount).toBe(1);
  });

  test("registered pam_call_agent emits Pi onUpdate partial tool results", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-agent-progress-tool-test-"));
    const previousStoreDir = process.env.PAM_STORE_DIR;
    process.env.PAM_STORE_DIR = join(root, "store");
    try {
      const store = new MeshStore(process.env.PAM_STORE_DIR, process.cwd());
      await new RuntimeRepo(store).ensureAgentRecord({ agentId: "progress-tool-agent", role: "test", model: "anthropic/test" });
      const tools: Record<string, any> = {};
      persistentAgentMesh({ on() {}, registerTool(tool: any) { tools[tool.name] = tool; }, registerCommand() {}, registerMessageRenderer() {} } as any);
      const partials: any[] = [];

      const result = await tools.pam_call_agent.execute("tool-call-1", { agent: "progress-tool-agent", task: "return progress" }, undefined, (update: any) => partials.push(update), {});

      expect(result.details.status).toBe("succeeded");
      expect(partials.length).toBeGreaterThanOrEqual(2);
      expect(partials[0].details).toMatchObject({ agent: "progress-tool-agent", status: "running", runId: result.details.runId, invocationId: result.details.invocationId });
      expect(partials.some(update => update.details.progress?.latestEvent?.includes("pam.fake_sdk_dispatch"))).toBe(true);
      expect(partials.some(update => String(update.content?.[0]?.text ?? "").includes(`run=${result.details.runId}`))).toBe(true);
    } finally {
      if (previousStoreDir === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previousStoreDir;
    }
  });
});
