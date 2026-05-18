import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, now } from "../src/store";
import { serviceContext } from "../src/services/context";
import { candidatePamRefs, pickPamRef } from "../src/ui/refPicker";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-ref-picker-test-")); const store = new MeshStore(join(root, "store"), root); await store.init(); return store; }

describe("PAM ref picker", () => {
  test("filters candidate refs by allowed type and query", async () => {
    const store = await tempStore();
    const at = now();
    await store.update("seed.refPicker", state => { state.runs["run-picker"] = { runId: "run-picker", status: "open", rootTaskIds: [], createdAt: at, updatedAt: at }; state.invocations ??= {}; state.invocations["inv-picker"] = { invocationId: "inv-picker", runId: "run-picker", targetAgentId: "agent-picker", status: "succeeded", createdAt: at, updatedAt: at, session: { sessionId: "s", bindingStatus: "missing", interactable: false } }; });
    const ctx = serviceContext(store);
    expect((await candidatePamRefs(ctx, { allowedTypes: ["invocation"], query: "inv-picker" })).map(ref => `${ref.type}:${ref.id}`)).toEqual(["invocation:inv-picker"]);
    expect(await pickPamRef({ hasUI: false }, ctx, { allowedTypes: ["run"] })).toEqual({ type: "run", id: "run-picker" });
  });
});
