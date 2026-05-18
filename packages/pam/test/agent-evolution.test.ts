import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MeshStore } from "../src/store";
import { createFlow } from "../src/sdk";
import { serviceContext } from "../src/services";
import { approveAgentRevisionService, createAgentRevisionService, editAgentRevisionService } from "../src/services/agentEvolution";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-agent-evolution-test-")); return new MeshStore(join(root, "store"), root); }
function agentSource(id: string, description: string, defaultPolicy = "read-only") {
  return `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: ${JSON.stringify(id)},
  description: ${JSON.stringify(description)},
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: ${JSON.stringify(defaultPolicy)}, thinkingLevel: "off" },
  system: prompt.text("Created system"),
  task: ctx => \`Created task: \${ctx.input.task}\`
});
`;
}
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_MODE"] as const;
const oldEnv: Record<string, string | undefined> = {};
beforeEach(() => { for (const key of envKeys) oldEnv[key] = process.env[key]; process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "created ok" }); delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE; });
afterEach(() => { for (const key of envKeys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; } });

describe("agent creation and evolution services", () => {
  test("create_agent stores agent-created drafts that are blocked until approved", async () => {
    const store = await tempStore();
    const ctx = serviceContext(store);
    const revision = await createAgentRevisionService(ctx, { source: agentSource("created-agent", "Created draft"), rationale: "test create", createdByAgentId: "designer" });
    expect(revision.status).toBe("draft");
    expect(revision.trustOrigin).toBe("agent-created");
    expect(revision.persistence).toBe("ephemeral");
    expect(revision.sourcePath).toContain(join("agent-revisions", "sources"));
    expect(revision.sourcePath).toContain(revision.revisionId);
    expect(revision.sourcePath).not.toContain(join("agents", "created-agent.ts"));
    expect((await store.load()).typedRegistry?.agents?.["created-agent"]).toBeUndefined();

    const blocked = await createFlow({ store }).call("created-agent", { task: "before approval" });
    expect(blocked.status).toBe("failed");
    expect(blocked.error?.message).toContain("Unknown agent");

    const approved = await approveAgentRevisionService(ctx, revision.revisionId);
    expect(approved.status).toBe("active");
    expect((await store.load()).typedRegistry?.agents?.["created-agent"]?.currentRevisionId).toBe(revision.revisionId);
    const result = await createFlow({ store }).call<{ summary: string }>("created-agent", { task: "after approval" });
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ summary: "created ok" });
  });

  test("edit_agent creates revise/supersede/split draft metadata and approval archives active revision", async () => {
    const store = await tempStore();
    const ctx = serviceContext(store);
    const first = await createAgentRevisionService(ctx, { source: agentSource("edited-agent", "First"), persistence: "saved", saveToRegistry: true });
    await approveAgentRevisionService(ctx, first.revisionId);
    const second = await editAgentRevisionService(ctx, { agentId: "edited-agent", source: agentSource("edited-agent", "Second", "no-tools"), mode: "supersede", supersedes: [first.revisionId], splitFrom: "seed-agent", rationale: "improve behavior", labels: ["v2"] });
    expect(second.status).toBe("draft");
    expect(second.previousRevisionId).toBe(first.revisionId);
    expect(second.mode).toBe("supersede");
    expect(second.supersedes).toEqual([first.revisionId]);
    expect(second.splitFrom).toBe("seed-agent");
    expect(second.labels).toEqual(["v2"]);
    expect(first.sourcePath).toContain(join("agent-revisions", "sources"));
    expect(second.sourcePath).toContain(join("agent-revisions", "sources"));

    await approveAgentRevisionService(ctx, second.revisionId);
    const state = await store.load();
    expect(state.typedAgentRevisions?.[first.revisionId]?.status).toBe("approved");
    expect(state.typedAgentRevisions?.[second.revisionId]?.status).toBe("active");
    expect(state.typedRegistry?.agents?.["edited-agent"]?.description).toBe("Second");
    expect(state.typedRegistry?.agents?.["edited-agent"]?.sourcePath).toBe(second.sourcePath);
    const result = await createFlow({ store }).call<{ summary: string }>("edited-agent", { task: "policy check" });
    expect(result.status).toBe("succeeded");
    const manifest = JSON.parse(await readFile(result.manifestRef!.path, "utf8"));
    expect(manifest.policyId).toBe("no-tools");
  });

  test("create_agent rejects mismatched source ids", async () => {
    const store = await tempStore();
    await expect(createAgentRevisionService(serviceContext(store), { agentId: "expected-agent", source: agentSource("actual-agent", "Mismatch") })).rejects.toThrow("agentId mismatch");
  });
});
