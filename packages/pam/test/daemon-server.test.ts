import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { PamDaemonClient } from "../src/core/executor/daemonClient";
import { discoverPamDaemonEndpoint } from "../src/core/executor/daemonProcess";
import { readActiveSessionRegistry } from "../src/core/executor/activeSessionRegistry";
import { startPamDaemonServer } from "../src/core/executor/daemonServer";
import { serviceContext } from "../src/services";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-daemon-server-test-")); return new MeshStore(join(root, "store"), root); }

describe("PAM daemon server executor routing", () => {
  test("routes submit/status/await through daemon with fake SDK worker", async () => {
    const previous = process.env.PAM_FAKE_SDK_DISPATCH;
    const previousStructured = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_FAKE_SDK_DISPATCH = "1";
    process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "daemon-agent", role: "test", model: "anthropic/test", sessionPath: join(store.cwd, "daemon-session.jsonl") });
    const server = await startPamDaemonServer(serviceContext(store), { daemonId: "daemon-test", heartbeatIntervalMs: 1000 });
    try {
      expect(await discoverPamDaemonEndpoint(store)).toBe(server.endpoint);
      const client = new PamDaemonClient({ endpoint: server.endpoint });

      const spawned = await client.submit({ agent: "daemon-agent", task: "daemon fake worker" });
      expect(spawned.backgroundId).toBeTruthy();
      expect(spawned.status).toBe("running");
      expect(spawned.processJobRef?.kind).toBe("process-axi");

      const status = await client.status({ backgroundId: spawned.backgroundId, includeResult: false });
      expect(status.backgroundId).toBe(spawned.backgroundId);
      expect(status.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);

      const activeDuringRun = await readActiveSessionRegistry(store);
      expect(activeDuringRun.byBackgroundId[spawned.backgroundId]?.workerId).toBe("daemon-test");

      const interrupted = await client.interrupt({ backgroundId: spawned.backgroundId, mode: "soft", reason: "test live soft interrupt" });
      expect(interrupted.effective).toBe(true);
      expect(interrupted.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
      expect(interrupted.summary).toContain("daemon session worker");

      const resumed = await client.resume({ backgroundId: spawned.backgroundId, message: "live follow-up", timeoutMs: 5000 });
      expect(resumed.resumedFromBackgroundId).toBe(spawned.backgroundId);
      expect(resumed.finalResponse).toContain("pam.fake_sdk_dispatch");

      const awaited = await client.await({ backgroundId: spawned.backgroundId, timeoutMs: 5000, pollIntervalMs: 50, includeResult: true });
      expect(awaited.timedOut).toBe(false);
      expect(awaited.status).toBe("succeeded");
      expect(awaited.result).toBeDefined();
      expect(awaited.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
      expect(awaited.result?.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
      expect(awaited.structuredOutput?.output).toEqual({ summary: "ok" });

      const terminalFirst = await client.await({ backgroundId: spawned.backgroundId, timeoutMs: 5000, pollIntervalMs: 50, includeResult: true });
      expect(terminalFirst.timedOut).toBe(false);
      expect(terminalFirst.status).toBe("succeeded");
      expect(terminalFirst.result).toBeDefined();
      expect(terminalFirst.processJobRef?.jobId).toBe(spawned.processJobRef?.jobId);
      expect(terminalFirst.structuredOutput?.output).toEqual({ summary: "ok" });
      const activeAfterAwait = await readActiveSessionRegistry(store);
      expect(activeAfterAwait.byBackgroundId[spawned.backgroundId]).toBeUndefined();
    } finally {
      await server.close();
      if (previous === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH;
      else process.env.PAM_FAKE_SDK_DISPATCH = previous;
      if (previousStructured === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
      else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = previousStructured;
    }
  });
});
