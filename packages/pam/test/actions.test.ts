import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deriveActionsForObject, executePamObjectAction } from "../src/services/actions";
import { serviceContext } from "../src/services/context";
import { MeshStore, now, sha256Text } from "../src/store";
import type { InvocationManifest } from "../src/types";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-actions-test-")); const store = new MeshStore(join(root, "store"), root); await store.init(); return { root, store }; }

async function seedActionState(store: MeshStore) {
  const at = now();
  const manifest: InvocationManifest = {
    invocationId: "inv-1",
    runId: "run-1",
    taskId: "task-1",
    agentId: "agent-1",
    requestedAgentId: "agent-1",
    revisionId: "rev-1",
    agentDefinitionHash: "hash-agent",
    renderedSystemPrompt: { path: "/tmp/system.txt", sha256: "system" },
    renderedTaskPrompt: { path: "/tmp/task.txt", sha256: "task" },
    promptFragmentRefs: [],
    promptFragmentHashes: {},
    availableTools: ["read"],
    toolSchemasHash: "tools",
    toolPromptSnippetsHash: "snippets",
    policyId: "policy-1",
    policyHash: "policy-hash",
    policyRenderedConfig: { readOnly: true },
    policyEnforcementSnapshot: { availableTools: ["read"] },
    modelConfig: { effectiveModel: "test/model" },
    inputHash: "input-hash",
    createdAt: at
  };
  await mkdir(store.invocationManifestsDir, { recursive: true });
  const path = join(store.invocationManifestsDir, "inv-1.json");
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
  const manifestRef = { path, sha256: sha256Text(`${JSON.stringify(manifest, null, 2)}\n`) };
  const replayableManifest: InvocationManifest = { ...manifest, invocationId: "inv-replay", runId: "run-replay", taskId: "task-replay", replayInputRef: { path: join(store.invocationsDir, "replay-inputs", "inv-replay.json"), sha256: "snapshot", redactionPolicy: "PAM-REPLAY-INPUT-0" } };
  const replayablePath = join(store.invocationManifestsDir, "inv-replay.json");
  await writeFile(replayablePath, `${JSON.stringify(replayableManifest, null, 2)}\n`);
  const replayableRef = { path: replayablePath, sha256: sha256Text(`${JSON.stringify(replayableManifest, null, 2)}\n`) };
  await store.update("seed.actions", state => {
    state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
    state.runs["run-replay"] = { runId: "run-replay", status: "failed", rootTaskIds: ["task-replay"], createdAt: at, updatedAt: at };
    state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "Do the work", status: "failed", depth: 0, remainingDepth: 3, createdAt: at, updatedAt: at };
    state.tasks["task-replay"] = { taskId: "task-replay", runId: "run-replay", agentId: "agent-1", prompt: "Replay the work", status: "failed", depth: 0, remainingDepth: 3, createdAt: at, updatedAt: at };
    state.invocations ??= {};
    state.invocations["inv-1"] = { invocationId: "inv-1", runId: "run-1", targetAgentId: "agent-1", taskId: "task-1", status: "failed", createdAt: at, updatedAt: at, session: { sessionId: "sess-1", sessionPath: "/tmp/session.jsonl", bindingStatus: "sdk-bound", interactable: true }, manifestRef };
    state.invocations["inv-replay"] = { invocationId: "inv-replay", runId: "run-replay", targetAgentId: "agent-1", taskId: "task-replay", status: "failed", createdAt: at, updatedAt: at, session: { sessionId: "sess-2", bindingStatus: "sdk-bound", interactable: false }, manifestRef: replayableRef };
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions["rev-1"] = { agentId: "agent-1", revisionId: "rev-1", status: "draft", persistence: "ephemeral", trustOrigin: "agent-created", sourceHash: "source-hash", labels: [], createdAt: at, definitionKind: "agent", description: "Draft agent", inputSchema: {}, outputSchema: {} };
    state.attentionItems ??= {};
    state.attentionItems["attn-1"] = { itemId: "attn-1", severity: "warn", status: "open", kind: "approval-required", title: "Approval required", summary: "rev-1 is draft", objectRefs: [{ type: "revision", id: "rev-1" }], createdAt: at, updatedAt: at, dedupeKey: "approval-required:rev-1" };
  });
}

describe("PAM object actions", () => {
  test("draft revisions derive approval action", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const actions = await deriveActionsForObject(serviceContext(store), { type: "revision", id: "rev-1" });
    const approve = actions.find(action => action.kind === "approve");
    expect(approve?.enabled).toBe(true);
    expect(approve?.risk).toBe("review");
    expect(approve?.requiresConfirmation).toBe(true);
  });

  test("invocations with manifests derive manifest and safe session actions", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const actions = await deriveActionsForObject(serviceContext(store), { type: "invocation", id: "inv-1" });
    expect(actions.find(action => action.kind === "open-manifest")?.enabled).toBe(true);
    const session = actions.find(action => action.kind === "open-session");
    expect(session?.enabled).toBe(true);
    expect(session?.metadata?.sessionPath).toBe("/tmp/session.jsonl");
  });

  test("old manifests disable replay with a reason", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const actions = await deriveActionsForObject(serviceContext(store), { type: "manifest", id: "inv-1" });
    const replay = actions.find(action => action.kind === "replay");
    expect(replay?.enabled).toBe(false);
    expect(replay?.reasonDisabled).toContain("no replay input");
  });

  test("replayable manifests enable run rerun and invocation retry actions", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const ctx = serviceContext(store);

    const runActions = await deriveActionsForObject(ctx, { type: "run", id: "run-replay" });
    const rerun = runActions.find(action => action.kind === "rerun");
    expect(rerun?.enabled).toBe(true);
    expect(rerun?.metadata?.manifestId).toBe("inv-replay");
    expect(rerun?.requiresConfirmation).toBe(true);

    const invocationActions = await deriveActionsForObject(ctx, { type: "invocation", id: "inv-replay" });
    const retry = invocationActions.find(action => action.kind === "retry");
    expect(retry?.enabled).toBe(true);
    expect(retry?.requiresConfirmation).toBe(true);

    const taskActions = await deriveActionsForObject(ctx, { type: "task", id: "task-replay" });
    expect(taskActions.find(action => action.kind === "retry")?.target).toEqual({ type: "invocation", id: "inv-replay" });
  });

  test("documented secondary actions are enabled or explicitly deferred", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    await store.update("seed.secondaryActions", state => {
      state.artifacts["artifact-1"] = { artifactId: "artifact-1", path: "artifact.json", policyDecision: "allowed" };
      state.flowGraphs ??= {};
      state.flowGraphs["graph-1"] = { graphId: "graph-1", flowId: "flow-1", kind: "test", status: "failed", createdAt: now(), updatedAt: now(), nodes: [], edges: [] };
    });
    const ctx = serviceContext(store);

    const agentActions = await deriveActionsForObject(ctx, { type: "agent", id: "agent-1" });
    expect(agentActions.some(action => action.kind === "approve" && action.target.type === "revision" && action.enabled)).toBe(true);

    const artifactActions = await deriveActionsForObject(ctx, { type: "artifact", id: "artifact-1" });
    expect(artifactActions.find(action => action.kind === "open-artifact")?.enabled).toBe(true);
    expect(artifactActions.find(action => action.kind === "audit")?.reasonDisabled).toContain("deferred");

    const graphActions = await deriveActionsForObject(ctx, { type: "flowGraph", id: "graph-1" });
    expect(graphActions.find(action => action.kind === "open-topology")?.enabled).toBe(true);
  });

  test("deferred diff/audit action execution returns explicit messages instead of throwing", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const ctx = serviceContext(store);
    const diff = (await deriveActionsForObject(ctx, { type: "manifest", id: "inv-1" })).find(action => action.kind === "diff")!;
    await expect(executePamObjectAction(ctx, { ...diff, enabled: true })).resolves.toMatchObject({ ok: true });
    await expect(executePamObjectAction(ctx, { actionId: "audit:artifact", kind: "audit", label: "Audit artifact", target: { type: "artifact", id: "missing" }, enabled: true, reasonDisabled: "Artifact audit deferred" })).resolves.toMatchObject({ ok: true });
  });

  test("attention acknowledge action persists status provenance", async () => {
    const { store } = await tempStore();
    await seedActionState(store);
    const ctx = serviceContext(store);
    const acknowledge = (await deriveActionsForObject(ctx, { type: "attentionItem", id: "attn-1" })).find(action => action.kind === "acknowledge")!;
    const projection = await executePamObjectAction(ctx, acknowledge, { operator: "tester", sessionPath: "/tmp/test-session.jsonl" });
    expect("ref" in projection && projection.ref.type).toBe("attentionItem");
    const item = (await store.load()).attentionItems?.["attn-1"];
    expect(item?.status).toBe("acknowledged");
    expect(item?.acknowledgedBy).toBe("tester");
    expect(item?.acknowledgedInSessionPath).toBe("/tmp/test-session.jsonl");
  });
});
