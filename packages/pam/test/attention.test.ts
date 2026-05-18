import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatPamObjectRef } from "../src/core/objects";
import { getPamStore, refreshPamUi } from "../src/registerSupport";
import { deriveActionsForObject, executePamObjectAction } from "../src/services/actions";
import { serviceContext } from "../src/services/context";
import { attentionProjectionService, deriveAttentionItems, inspectPamObject } from "../src/services/projections";
import { MeshStore, sha256Text } from "../src/store";
import type { InvocationManifest } from "../src/types";
import { withEnv } from "./helpers";

async function tempStore(prefix = "pam-attention-test-") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}

async function seedAttentionState(store: MeshStore) {
  const old = "2026-05-15T00:00:00.000Z";
  const manifest: InvocationManifest = {
    invocationId: "inv-replay",
    runId: "run-ok",
    taskId: "task-invalid",
    agentId: "agent-1",
    revisionId: "rev-draft",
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
    modelConfig: { effectiveModel: "test/model" },
    inputHash: "input-hash",
    createdAt: old,
    replayInputRef: { path: "replay-inputs/inv-replay.json", sha256: "replay-sha", redactionPolicy: "PAM-REPLAY-INPUT-0" }
  };
  await mkdir(store.invocationManifestsDir, { recursive: true });
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestPath = join(store.invocationManifestsDir, "inv-replay.json");
  await writeFile(manifestPath, manifestText);

  await store.update("seed.attention", state => {
    state.runs["run-failed"] = { runId: "run-failed", status: "failed", rootTaskIds: ["task-failed"], createdAt: old, updatedAt: old };
    state.runs["run-stale"] = { runId: "run-stale", status: "running", rootTaskIds: [], createdAt: old, updatedAt: old };
    state.runs["run-ok"] = { runId: "run-ok", status: "succeeded", rootTaskIds: ["task-invalid"], createdAt: old, updatedAt: old };
    state.runs["run-outbox"] = { runId: "run-outbox", status: "running", rootTaskIds: ["task-outbox"], createdAt: old, updatedAt: old };
    state.runs["run-storm"] = { runId: "run-storm", status: "failed", rootTaskIds: ["storm-1", "storm-2", "storm-3"], createdAt: old, updatedAt: old };
    state.tasks["task-failed"] = { taskId: "task-failed", runId: "run-failed", agentId: "agent-1", prompt: "fail", status: "failed", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old, error: "boom" };
    state.tasks["task-invalid"] = { taskId: "task-invalid", runId: "run-ok", agentId: "agent-1", prompt: "typed", status: "succeeded", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old, structuredOutput: { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts: 0 } };
    state.tasks["task-outbox"] = { taskId: "task-outbox", runId: "run-outbox", agentId: "agent-1", prompt: "still running", status: "running", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old };
    state.tasks["storm-1"] = { taskId: "storm-1", runId: "run-storm", agentId: "agent-storm", prompt: "fail 1", status: "failed", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old };
    state.tasks["storm-2"] = { taskId: "storm-2", runId: "run-storm", agentId: "agent-storm", prompt: "fail 2", status: "failed", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old };
    state.tasks["storm-3"] = { taskId: "storm-3", runId: "run-storm", agentId: "agent-storm", prompt: "fail 3", status: "failed", depth: 0, remainingDepth: 3, createdAt: old, updatedAt: old };
    state.outbox.push("task-outbox");
    state.invocations ??= {};
    state.invocations["inv-replay"] = { invocationId: "inv-replay", runId: "run-ok", targetAgentId: "agent-1", taskId: "task-invalid", status: "succeeded", createdAt: old, updatedAt: old, completedAt: old, session: { sessionId: "sess-1", bindingStatus: "sdk-bound", interactable: false }, manifestRef: { path: manifestPath, sha256: sha256Text(manifestText) }, structuredOutput: { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts: 0 } };
    state.gateDecisions ??= {};
    state.gateDecisions["gate-block"] = { decisionId: "gate-block", gateId: "policy-read-only", status: "block", severity: "critical", reason: "write denied by read-only policy", runId: "run-ok", taskId: "task-invalid", invocationId: "inv-replay", agentId: "agent-1", evidenceRefs: [], createdAt: old };
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions["rev-draft"] = { agentId: "agent-1", revisionId: "rev-draft", status: "draft", persistence: "ephemeral", trustOrigin: "agent-created", sourceHash: "source", labels: [], createdAt: old, definitionKind: "agent", description: "Draft agent", inputSchema: {}, outputSchema: {}, rationale: "needs review" };
    state.flowGraphs ??= {};
    state.flowGraphs["graph-orphan"] = { graphId: "graph-orphan", flowId: "flow-1", kind: "test", status: "running", createdAt: old, updatedAt: old, nodes: [{ id: "missing", type: "invocation", invocationId: "missing-invocation" }], edges: [] };
  });
}

describe("PAM attention projection", () => {
  test("derives attention with stable dedupe IDs and no duplicates", async () => {
    const { store } = await tempStore();
    await seedAttentionState(store);
    const ctx = serviceContext(store);

    const first = await deriveAttentionItems(ctx, { now: "2026-05-15T02:30:00.000Z", staleRunningMs: 60 * 60 * 1000 });
    const second = await deriveAttentionItems(ctx, { now: "2026-05-15T02:45:00.000Z", staleRunningMs: 60 * 60 * 1000 });

    const keys = second.map(item => item.dedupeKey).sort();
    expect(keys).toContain("run-failed:run-failed");
    expect(keys).toContain("output-invalid:task:task-invalid");
    expect(keys).toContain("output-invalid:invocation:inv-replay");
    expect(keys).toContain("stale-running:run:run-stale");
    expect(keys).toContain("stale-outbox:task:task-outbox");
    expect(keys).toContain("retry-storm:agent:agent-storm");
    expect(keys).toContain("policy-blocked:gate:gate-block");
    expect(keys).toContain("audit-gap:run:run-failed");
    expect(keys).toContain("approval-required:revision:rev-draft");
    expect(keys).toContain("orphaned-flow:graph-orphan");
    expect(keys).toContain("manifest-replayable:inv-replay");
    expect(new Set(second.map(item => item.itemId)).size).toBe(second.length);
    expect(second.find(item => item.dedupeKey === "run-failed:run-failed")?.itemId).toBe("attn-run-failed:run-failed");
    expect(second.find(item => item.dedupeKey === "run-failed:run-failed")?.itemId).toBe(first.find(item => item.dedupeKey === "run-failed:run-failed")?.itemId);
  });

  test("acknowledge and resolve provenance survives derivation", async () => {
    const { store } = await tempStore();
    await seedAttentionState(store);
    const ctx = serviceContext(store);
    await deriveAttentionItems(ctx, { now: "2026-05-15T02:30:00.000Z" });

    const ref = { type: "attentionItem", id: "attn-run-failed:run-failed" } as const;
    const acknowledge = (await deriveActionsForObject(ctx, ref)).find(action => action.kind === "acknowledge")!;
    await executePamObjectAction(ctx, acknowledge, { operator: "tester", sessionPath: "/tmp/session.jsonl" });
    await deriveAttentionItems(ctx, { now: "2026-05-15T02:45:00.000Z" });

    let item = (await store.load()).attentionItems?.[ref.id];
    expect(item?.status).toBe("acknowledged");
    expect(item?.acknowledgedBy).toBe("tester");
    expect(item?.acknowledgedInSessionPath).toBe("/tmp/session.jsonl");

    const resolve = (await deriveActionsForObject(ctx, ref)).find(action => action.kind === "resolve-attention")!;
    await executePamObjectAction(ctx, resolve, { operator: "tester", sessionPath: "/tmp/session.jsonl" });
    await deriveAttentionItems(ctx, { now: "2026-05-15T03:00:00.000Z" });

    item = (await store.load()).attentionItems?.[ref.id];
    expect(item?.status).toBe("resolved");
    expect(item?.resolvedBy).toBe("tester");
    expect(item?.resolvedInSessionPath).toBe("/tmp/session.jsonl");
  });

  test("attention item projection rebuilds from durable attention events when cache is empty", async () => {
    const { store } = await tempStore();
    await seedAttentionState(store);
    const ctx = serviceContext(store);
    await deriveAttentionItems(ctx, { now: "2026-05-15T02:30:00.000Z" });
    await store.update("clear.attention.cache", state => { state.attentionItems = {}; });

    const projection = await inspectPamObject(ctx, { type: "attentionItem", id: "attn-run-failed:run-failed" });

    expect(projection.status).toBe("open");
    expect(projection.title).toBe("Run run-failed failed");
    expect(projection.provenance).toEqual([{ type: "run", id: "run-failed" }]);
    expect((await store.load()).attentionItems).toEqual({});
  });

  test("stale derived attention auto-retires when underlying conditions clear", async () => {
    const { store } = await tempStore();
    await seedAttentionState(store);
    const ctx = serviceContext(store);
    await deriveAttentionItems(ctx, { now: "2026-05-15T02:30:00.000Z", staleRunningMs: 60 * 60 * 1000 });

    await store.update("seed.attention.clear", state => {
      state.runs["run-failed"].status = "succeeded";
      state.runs["run-failed"].updatedAt = "2026-05-15T02:45:00.000Z";
      state.tasks["task-failed"].status = "succeeded";
      state.tasks["task-failed"].updatedAt = "2026-05-15T02:45:00.000Z";
    });
    await deriveAttentionItems(ctx, { now: "2026-05-15T03:00:00.000Z", staleRunningMs: 60 * 60 * 1000 });

    const retired = (await store.load()).attentionItems?.["attn-run-failed:run-failed"];
    expect(retired?.status).toBe("resolved");
    expect(retired?.resolvedBy).toBe("system:auto-retire");
    const visible = await attentionProjectionService(ctx);
    expect(visible.some(item => item.ref.id === "attn-run-failed:run-failed")).toBe(false);
  });

  test("attention projections and refreshPamUi are attention-first", async () => {
    const { root } = await tempStore("pam-attention-ui-test-");
    const storeRoot = join(root, "runtime-store");
    await withEnv({ PAM_STORE_DIR: storeRoot }, async () => {
      const store = getPamStore(storeRoot, process.cwd());
      await store.init();
      await seedAttentionState(store);

      const attention = await attentionProjectionService(serviceContext(store), { limit: 3 });
      expect(attention.length).toBeGreaterThan(0);
      expect(attention[0].ref.type).toBe("attentionItem");
      expect(formatPamObjectRef(attention[0].ref)).toStartWith("attentionItem:attn-");

      const status: Record<string, string> = {};
      const widgets: Record<string, string[]> = {};
      const snapshot = await refreshPamUi({ hasUI: true, ui: { setStatus: (key: string, value: string) => { status[key] = value; }, setWidget: (key: string, lines: string[]) => { widgets[key] = lines; } } });

      expect(snapshot.attention.open).toBeGreaterThan(0);
      expect(status.pam).toContain("PAM: attention=");
      expect(widgets.pam).toEqual([]);
    });
  });

  test("refreshPamUi suppresses dashboard noise when attention is clear", async () => {
    const { root } = await tempStore("pam-attention-clear-ui-test-");
    const storeRoot = join(root, "runtime-store");
    await withEnv({ PAM_STORE_DIR: storeRoot }, async () => {
      const store = getPamStore(storeRoot, process.cwd());
      await store.init();

      const status: Record<string, string> = {};
      const widgets: Record<string, string[]> = {};
      const snapshot = await refreshPamUi({ hasUI: true, ui: { setStatus: (key: string, value: string) => { status[key] = value; }, setWidget: (key: string, lines: string[]) => { widgets[key] = lines; } } });

      expect(snapshot.attention.open).toBe(0);
      expect(status.pam).toBe("PAM: attention clear");
      expect(widgets.pam).toEqual([]);
    });
  });
});
