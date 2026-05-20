import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { InvocationRunner } from "../src/core/runtime/invocationRunner";
import { SdkSessionWorkerBackend } from "../src/core/runtime/sdkSessionWorkerBackend";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-sdk-session-worker-test-")); return new MeshStore(join(root, "store"), root); }

describe("SdkSessionWorkerBackend", () => {
  test("executes prepared SDK work preserving session refs and policy allowlists", async () => {
    const previous = process.env.PAM_FAKE_SDK_DISPATCH;
    const previousStructured = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_FAKE_SDK_DISPATCH = "1";
    process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "worker-agent", role: "test", model: "anthropic/test", executionPolicy: { dispatchBackend: "sdk", tools: "allowlist", toolAllowlist: ["read"] } as any });
    try {
      const runner = new InvocationRunner(store);
      const prepared = await runner.prepareInvocation({ agent: "worker-agent", task: "check explicit tools", target: "reuse", queuePolicy: "immediate" });
      const result = await new SdkSessionWorkerBackend(store).execute({ task: prepared.task, agent: prepared.agent, agentLookupId: prepared.request.agent, resolvedPolicy: prepared.resolvedPolicy });

      expect(result.execution.status).toBe("succeeded");
      expect(result.execution.finalResponse).toContain("pam.fake_sdk_dispatch");
      const activity: any = result.execution.activities?.[0];
      expect(activity.toolNames).toEqual(["read"]);
      expect(result.execution.session?.sessionPath).toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH;
      else process.env.PAM_FAKE_SDK_DISPATCH = previous;
      if (previousStructured === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
      else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = previousStructured;
    }
  });
});
