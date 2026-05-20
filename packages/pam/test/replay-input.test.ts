import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { createInvocationManifest } from "../src/core/runtime/manifest";
import { loadInvocationManifestService, manifestReplayEligibilityService, replayManifestService } from "../src/services/manifests";
import { serviceContext } from "../src/services/context";
import { MeshStore, sha256Text } from "../src/store";
import type { MeshTask, PamRunAgentRequest } from "../src/types";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-replay-input-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}

async function seedManifestFixture(store: MeshStore, invocationId = "inv-source") {
  const repo = new RuntimeRepo(store);
  const { agent } = await ensureTypedAgentFixture(store, { agentId: "agent-1", role: "worker", model: "test/model", systemPrompt: "You are a test agent.", executionPolicy: { dispatchBackend: "sdk" }, defaults: { model: "test/model", policy: "policy-1" } });
  const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "Do the replayable work" }) as MeshTask;
  await writeFile(join(store.cwd, "artifact.txt"), "artifact evidence\n");
  const request: PamRunAgentRequest = { agent: agent.agentId, task: "Do the replayable work", context: "ctx", artifacts: ["artifact.txt"], model: "test/model", policy: "policy-1", timeoutMs: 1234 };
  const manifest = await createInvocationManifest(store, { invocationId, request, task, agent, executionPolicy: { dispatchBackend: "sdk", policyId: "policy-1" }, resolvedPolicy: { policyId: "policy-1", policyHash: "policy-hash", executionPolicy: { dispatchBackend: "sdk", policyId: "policy-1" }, availableTools: ["read"], manifestSnapshot: { policyId: "policy-1", availableTools: ["read"] }, limits: {} as any } as any });
  return { agent, task, request, manifest };
}

describe("PAM replay input snapshots", () => {
  test("new manifests persist replay input snapshots with checksum refs", async () => {
    const { store } = await tempStore();
    const { task, request, manifest } = await seedManifestFixture(store);

    expect(manifest.replayInputRef?.path).toContain("replay-inputs/inv-source.json");
    expect(manifest.replayInputRef?.redactionPolicy).toBe("PAM-REPLAY-INPUT-0");
    const text = await readFile(manifest.replayInputRef!.path, "utf8");
    expect(sha256Text(text)).toBe(manifest.replayInputRef!.sha256);
    const replayInput = JSON.parse(text);
    expect(replayInput.artifactType).toBe("pamReplayInput");
    expect(replayInput.invocationId).toBe("inv-source");
    expect(replayInput.runId).toBe(task.runId);
    expect(replayInput.request).toMatchObject(request);
    expect(replayInput.replayMode).toBe("rendered-prompt");
    expect(replayInput.revisionId).toBe(manifest.revisionId);
    expect(replayInput.policyId).toBe("policy-1");
    expect(replayInput.modelId).toBe("model");
    expect(replayInput.prompt).toBe(task.prompt);
    expect(replayInput.renderedPrompt).toBe(task.prompt);
    expect(replayInput.redactionPolicy).toBe("PAM-REPLAY-INPUT-0");

    const eligibility = await manifestReplayEligibilityService(serviceContext(store), "inv-source");
    expect(eligibility.replayable).toBe(true);
    expect(eligibility.replayInput?.request.agent).toBe("agent-1");
  });

  test("composite replay snapshots are preserved but explicitly deferred", async () => {
    const { store } = await tempStore();
    const repo = new RuntimeRepo(store);
    const { agent } = await ensureTypedAgentFixture(store, { agentId: "composite-1", role: "composite", systemPrompt: "Composite", executionPolicy: { dispatchBackend: "sdk" } });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "Composite prompt" }) as MeshTask;
    const request = { agent: agent.agentId, task: "Composite prompt", compositeInput: { task: "compose" } } as PamRunAgentRequest & { compositeInput: unknown };
    const manifest = await createInvocationManifest(store, { invocationId: "inv-composite", request, task, agent, executionPolicy: { dispatchBackend: "sdk" }, resolvedPolicy: { policyId: "default", policyHash: "hash", executionPolicy: { dispatchBackend: "sdk" }, availableTools: [], manifestSnapshot: {}, limits: {} as any } as any });
    const snapshot = JSON.parse(await readFile(manifest.replayInputRef!.path, "utf8"));
    expect(snapshot.replayMode).toBe("composite-input");
    expect(snapshot.compositeInput).toEqual({ task: "compose" });
    const eligibility = await manifestReplayEligibilityService(serviceContext(store), manifest.invocationId);
    expect(eligibility.replayable).toBe(false);
    expect(eligibility.reason).toContain("Composite input replay");
  });

  test("manifest replay creates a new invocation with parent provenance", async () => {
    const previousFake = process.env.PAM_FAKE_SDK_DISPATCH;
    const previousStructured = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_FAKE_SDK_DISPATCH = "1";
    process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
    try {
      const { store } = await tempStore();
      const { manifest } = await seedManifestFixture(store);
      const result = await replayManifestService(serviceContext(store), manifest.invocationId, { timeoutMs: 1 });
      const state = await store.load();
      const replayed = state.invocations?.[result.invocationId!];

      expect(result.runId).toBeTruthy();
      expect(result.invocationId).not.toBe(manifest.invocationId);
      expect(replayed?.parentInvocationId).toBe(manifest.invocationId);
      expect(replayed?.manifestRef).toBeTruthy();
      expect(replayed?.status).toBe("failed");
      const relations = Object.values(state.relations ?? {});
      expect(relations.some(edge => edge.relation === "replayed-from" && edge.from.type === "manifest" && edge.from.id === result.invocationId && edge.to.id === manifest.invocationId && edge.reason?.includes("timeoutMs"))).toBe(true);
      expect(relations.some(edge => edge.relation === "rerun-of" && edge.from.type === "run" && edge.from.id === result.runId && edge.to.id === manifest.runId)).toBe(true);

      await writeFile(join(store.invocationManifestsDir, `${result.invocationId}.json`), "{\"tampered\":true}\n");
      await expect(loadInvocationManifestService(serviceContext(store), result.invocationId!)).rejects.toThrow("Manifest checksum mismatch");
    } finally {
      if (previousFake === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH;
      else process.env.PAM_FAKE_SDK_DISPATCH = previousFake;
      if (previousStructured === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
      else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = previousStructured;
    }
  });
});
