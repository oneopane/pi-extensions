import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { MeshStore, now } from "../src/store";
import type { AttentionItem } from "../src/types";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-relation-test-")); return new MeshStore(join(root, "store"), root); }

describe("PAM relation and attention state", () => {
  test("relations persist and list by source or target ref", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    const edge = await repo.recordRelation({
      edgeId: "edge-1",
      from: { type: "run", id: "run-1" },
      to: { type: "task", id: "task-1" },
      relation: "contains",
      createdAt: now(),
      reason: "test relation"
    });

    expect(edge.edgeId).toBe("edge-1");
    expect((await store.load()).relations?.["edge-1"]?.relation).toBe("contains");
    expect(await repo.listRelations()).toHaveLength(1);
    expect((await repo.listRelations({ type: "run", id: "run-1" })).map(e => e.edgeId)).toEqual(["edge-1"]);
    expect((await repo.listRelations({ type: "task", id: "task-1" })).map(e => e.edgeId)).toEqual(["edge-1"]);
    expect(await repo.listRelations({ type: "agent", id: "agent-1" })).toEqual([]);
  });

  test("attention acknowledgement and resolution provenance persists without duplicating derived state", async () => {
    const store = await tempStore();
    const at = now();
    const item: AttentionItem = {
      itemId: "attn-1",
      severity: "warn",
      status: "acknowledged",
      kind: "approval-required",
      title: "Approval required",
      summary: "Draft revision is waiting for review.",
      objectRefs: [{ type: "revision", id: "rev-1" }],
      createdAt: at,
      updatedAt: at,
      dedupeKey: "approval-required:rev-1",
      acknowledgedBy: "operator",
      acknowledgedInSessionPath: "/tmp/session.jsonl",
      acknowledgedAt: at,
      resolvedBy: "operator",
      resolvedInSessionPath: "/tmp/session.jsonl",
      resolvedAt: at
    };

    await store.update("test.attention", state => { state.attentionItems ??= {}; state.attentionItems[item.itemId] = item; });
    const reloaded = await store.load();
    expect(reloaded.attentionItems?.["attn-1"]?.acknowledgedInSessionPath).toBe("/tmp/session.jsonl");
    expect(reloaded.attentionItems?.["attn-1"]?.resolvedAt).toBe(at);
    expect(reloaded.attentionItems?.["attn-1"]?.objectRefs).toEqual([{ type: "revision", id: "rev-1" }]);
  });
});
