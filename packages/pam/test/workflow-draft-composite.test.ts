import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { createWorkflowCompositeDraft } from "../src/workflows/draftComposite";

async function makeCtx() { const root = await mkdtemp(join(tmpdir(), "pam-draft-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); return { ctx: serviceContext(store), store }; }

describe("workflow composite draft", () => {
  test("creates draft revision that is not active", async () => {
    const { ctx, store } = await makeCtx();
    const source = `export default async function run(ctx){ return { summary: ctx.input.task ?? "ok" }; }`;
    const result = await createWorkflowCompositeDraft(ctx, { source, name: "draft-workflow" });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.revision.status).toBe("draft");
    expect(result.revision.persistence).toBe("saved");
    expect(result.revision.rationale).toContain("Approval is required");
    const state = await store.load();
    expect(state.typedAgentRevisions?.[result.revision.revisionId]?.status).toBe("draft");
    expect(state.typedAgentRevisions?.[result.revision.revisionId]?.persistence).toBe("saved");
    expect(state.typedRegistry?.agents?.[result.revision.agentId]?.status).not.toBe("active");
  });
});
