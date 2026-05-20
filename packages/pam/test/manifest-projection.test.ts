import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { createInvocationManifest } from "../src/core/runtime/manifest";
import { deriveActionsForObject } from "../src/services/actions";
import { serviceContext } from "../src/services/context";
import { inspectPamObject } from "../src/services/projections";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import type { InvocationManifest, MeshTask, PamRunAgentRequest } from "../src/types";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-manifest-projection-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  return { root, store };
}

async function createReplayableManifest(store: MeshStore, invocationId = "inv-proj") {
  const repo = new RuntimeRepo(store);
  const { agent } = await ensureTypedAgentFixture(store, { agentId: "agent-1", role: "worker", model: "test/model", systemPrompt: "System prompt", executionPolicy: { dispatchBackend: "sdk" }, defaults: { model: "test/model", policy: "policy-1" } });
  const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "Task prompt", executionPolicy: { dispatchBackend: "sdk" } }) as MeshTask;
  const request: PamRunAgentRequest = { agent: agent.agentId, task: "Task prompt", context: "ctx", model: "test/model", policy: "policy-1" };
  return createInvocationManifest(store, { invocationId, request, task, agent, executionPolicy: { dispatchBackend: "sdk", policyId: "policy-1" }, resolvedPolicy: { policyId: "policy-1", policyHash: "policy-hash", executionPolicy: { dispatchBackend: "sdk", policyId: "policy-1" }, availableTools: ["read", "write"], manifestSnapshot: { policyId: "policy-1", availableTools: ["read", "write"], runtimeGuards: ["prompt-limit"] }, limits: {} as any } as any });
}

async function createLegacyManifest(store: MeshStore): Promise<InvocationManifest> {
  const at = new Date().toISOString();
  const manifest: InvocationManifest = {
    invocationId: "inv-legacy",
    runId: "run-legacy",
    taskId: "task-legacy",
    agentId: "agent-1",
    revisionId: "rev-agent-1",
    agentDefinitionHash: "hash",
    renderedSystemPrompt: { path: "/missing/system.txt", sha256: "missing" },
    renderedTaskPrompt: { path: "/missing/task.txt", sha256: "missing" },
    promptFragmentRefs: [],
    promptFragmentHashes: {},
    availableTools: ["read"],
    toolSchemasHash: "tools",
    toolPromptSnippetsHash: "snippets",
    policyId: "legacy-policy",
    policyHash: "policy-hash",
    policyRenderedConfig: {},
    modelConfig: { effectiveModel: "test/model" },
    modelProvider: "test",
    modelId: "model",
    inputHash: "input",
    createdAt: at
  };
  await writeFile(join(store.invocationManifestsDir, "inv-legacy.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

describe("PAM manifest projections", () => {
  test("replayable manifests expose prompts, policy, tools, model, and replay eligibility", async () => {
    const { store } = await tempStore();
    await createReplayableManifest(store);
    const projection = await inspectPamObject(serviceContext(store), { type: "manifest", id: "inv-proj" });

    expect(projection.status).toBe("replayable");
    expect(projection.sections?.map(section => section.title)).toEqual(["Execution identity", "Rendered prompts", "Input hash", "Policy snapshot", "Tool surface", "Model config", "Replay eligibility"]);
    const prompts = projection.sections?.find(section => section.title === "Rendered prompts")?.content as any;
    expect(prompts.systemText).toBe("System prompt");
    expect(prompts.taskText).toBe("Task prompt");
    const replay = projection.sections?.find(section => section.title === "Replay eligibility")?.content as any;
    expect(replay.replayable).toBe(true);
    expect(replay.replayInputRef.redactionPolicy).toBe("PAM-REPLAY-INPUT-0");
    expect(replay.replayInput).toBeUndefined();
    expect(replay.replayInputSummary.agentId).toBe("agent-1");
    expect(replay.replayInputSummary.requestFields).toContain("agent");

    const replayAction = (await deriveActionsForObject(serviceContext(store), { type: "manifest", id: "inv-proj" })).find(action => action.kind === "replay");
    expect(replayAction?.enabled).toBe(true);
    expect(replayAction?.requiresConfirmation).toBe(true);
  });

  test("old manifests remain inspectable and explain disabled replay", async () => {
    const { store } = await tempStore();
    await createLegacyManifest(store);
    const projection = await inspectPamObject(serviceContext(store), { type: "manifest", id: "inv-legacy" });
    const replay = projection.sections?.find(section => section.title === "Replay eligibility")?.content as any;
    const action = projection.actions.find(action => action.kind === "replay");

    expect(projection.status).toBe("snapshot");
    expect(replay.replayable).toBe(false);
    expect(action?.enabled).toBe(false);
    expect(action?.reasonDisabled).toContain("no replay input");
  });
});
