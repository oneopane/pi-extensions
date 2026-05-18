import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MeshStore } from "../src/store";
import { approveAgentRevision, reloadRegistry, validateRegistryDefinition } from "../src/registry";
import { serviceContext } from "../src/services";
import { listTypedRegistryAgentsService, reloadTypedRegistryService, showTypedRegistryPolicyService } from "../src/services/registry";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-registry-test-")); return { root, store: new MeshStore(join(root, "store"), root) }; }
async function writeModule(path: string, source: string) { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source); }

function agentSource(id: string, description = "Test typed agent") {
  return `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: ${JSON.stringify(id)},
  description: ${JSON.stringify(description)},
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("You are a test agent."),
  task: ctx => ctx.input.task
});
`;
}

describe("typed registry", () => {
  test("discovers project and global TypeScript definitions with trust origins", async () => {
    const { root, store } = await tempStore();
    await writeModule(join(root, ".pi", "pam", "agents", "repo-summarizer.ts"), agentSource("repo-summarizer"));
    await writeModule(join(store.dir, "policies", "cheap-read-only.ts"), `import { definePolicy } from ${JSON.stringify(sdkUrl)}; export default definePolicy({ id: "cheap-read-only", tools: { allow: ["read"], deny: ["bash"] } });`);
    await writeModule(join(root, ".pi", "pam", "prompts", "repo-style.ts"), `import { definePrompt } from ${JSON.stringify(sdkUrl)}; export default definePrompt({ id: "repo-style", tags: ["style"], content: "Prefer focused modules." });`);

    const snapshot = await reloadRegistry(store, { cwd: root });
    expect(snapshot.errors).toEqual([]);
    expect(snapshot.agents.find(a => a.id === "repo-summarizer")?.trustOrigin).toBe("project-local");
    expect(snapshot.prompts.find(p => p.id === "repo-style")?.trustOrigin).toBe("project-local");
    expect(snapshot.policies.find(p => p.id === "cheap-read-only")?.trustOrigin).toBe("human-authored");
    expect(snapshot.policies.find(p => p.id === "read-only")?.sourcePath).toBe("builtin:read-only");

    const state = await store.load();
    const revision = Object.values(state.typedAgentRevisions ?? {}).find(r => r.agentId === "repo-summarizer");
    expect(revision?.status).toBe("active");
    expect(revision?.sourcePath).toContain(join("agent-revisions", "sources"));
    expect(revision?.sourcePath).toContain(revision!.revisionId);
    expect(await readFile(revision!.sourcePath!, "utf8")).toContain("repo-summarizer");
    expect(revision?.inputSchema).toEqual({ type: "object", properties: { task: { type: "string" } }, required: ["task"], additionalProperties: false });
  });

  test("requires default exports and rejects wrong directory kinds without Markdown support", async () => {
    const { root, store } = await tempStore();
    const bad = join(root, ".pi", "pam", "agents", "bad.ts");
    await writeModule(bad, `import { definePrompt } from ${JSON.stringify(sdkUrl)}; export default definePrompt({ id: "bad", content: "not an agent" });`);
    await writeModule(join(root, ".pi", "pam", "agents", "named-only.ts"), `export const value = 1;`);
    await writeModule(join(root, ".pi", "pam", "agents", "markdown.md"), `# not supported`);

    const snapshot = await reloadRegistry(store, { cwd: root });
    expect(snapshot.agents).toEqual([]);
    expect(snapshot.errors.length).toBe(2);
    expect(snapshot.errors.map(e => e.error).join("\n")).toContain("expected agent definition");
    expect(snapshot.errors.map(e => e.error).join("\n")).toContain("missing default export");
    expect((await validateRegistryDefinition(store, bad)).ok).toBe(false);
  });

  test("tracks changed source as a new revision and approves draft revisions", async () => {
    const { root, store } = await tempStore();
    const agentPath = join(root, ".pi", "pam", "agents", "changing-agent.ts");
    await writeModule(agentPath, agentSource("changing-agent", "First description"));
    await reloadRegistry(store, { cwd: root });
    const first = (await store.load()).typedRegistry?.agents?.["changing-agent"];
    expect(first?.description).toBe("First description");

    await writeModule(agentPath, agentSource("changing-agent", "Second description"));
    await reloadRegistry(store, { cwd: root });
    const state = await store.load();
    const second = state.typedRegistry?.agents?.["changing-agent"];
    expect(second?.description).toBe("Second description");
    expect(second?.currentRevisionId).not.toBe(first?.currentRevisionId);
    expect(state.typedAgentRevisions?.[second!.currentRevisionId].previousRevisionId).toBe(first?.currentRevisionId);

    const draft = { ...state.typedAgentRevisions![second!.currentRevisionId], revisionId: "draft-revision", status: "draft" as const, sourceHash: "draft-source" };
    state.typedAgentRevisions![draft.revisionId] = draft;
    await store.save(state);
    const approved = await approveAgentRevision(store, draft.revisionId);
    expect(approved.status).toBe("active");
    const finalState = await store.load();
    expect(finalState.typedRegistry?.agents?.["changing-agent"]?.currentRevisionId).toBe("draft-revision");
    expect(finalState.typedRegistry?.agents?.["changing-agent"]?.sourcePath).toBe(draft.sourcePath);
  });

  test("approving a draft updates the active pointer without rewriting revision sources", async () => {
    const { root, store } = await tempStore();
    const agentPath = join(root, ".pi", "pam", "agents", "pointer-agent.ts");
    await writeModule(agentPath, agentSource("pointer-agent", "Active description"));
    await reloadRegistry(store, { cwd: root });
    const state = await store.load();
    const active = state.typedRegistry!.agents["pointer-agent"];
    const activeRevision = state.typedAgentRevisions![active.currentRevisionId];
    const draftPath = join(store.agentRevisionsDir, "sources", "draft-pointer-revision.ts");
    await writeModule(draftPath, agentSource("pointer-agent", "Draft description"));
    const draft = { ...activeRevision, revisionId: "draft-pointer-revision", previousRevisionId: activeRevision.revisionId, status: "draft" as const, description: "Draft description", sourcePath: draftPath, sourceHash: "draft-pointer-source" };
    state.typedAgentRevisions![draft.revisionId] = draft;
    await store.save(state);
    const beforeActiveSource = await readFile(activeRevision.sourcePath!, "utf8");
    const beforeDraftSource = await readFile(draftPath, "utf8");

    await approveAgentRevision(store, draft.revisionId);

    const finalState = await store.load();
    expect(finalState.typedRegistry!.agents["pointer-agent"].currentRevisionId).toBe(draft.revisionId);
    expect(finalState.typedRegistry!.agents["pointer-agent"].sourcePath).toBe(draftPath);
    expect(finalState.typedAgentRevisions![activeRevision.revisionId].sourcePath).toBe(activeRevision.sourcePath);
    expect(finalState.typedAgentRevisions![activeRevision.revisionId].sourceHash).toBe(activeRevision.sourceHash);
    expect(finalState.typedAgentRevisions![draft.revisionId].sourcePath).toBe(draftPath);
    expect(finalState.typedAgentRevisions![draft.revisionId].sourceHash).toBe("draft-pointer-source");
    expect(await readFile(activeRevision.sourcePath!, "utf8")).toBe(beforeActiveSource);
    expect(await readFile(draftPath, "utf8")).toBe(beforeDraftSource);
  });

  test("reload cache-busts unchanged agent dependencies", async () => {
    const { root, store } = await tempStore();
    const libPath = join(root, ".pi", "pam", "lib", "shared.ts");
    const agentPath = join(root, ".pi", "pam", "agents", "dependency-agent.ts");
    await writeModule(libPath, `import { z } from ${JSON.stringify(sdkUrl)};\n(globalThis as any).__pamDependencyDescription = "First description";\nexport const Output = z.object({ first: z.string() });`);
    await writeModule(agentPath, `import { defineAgent, z } from ${JSON.stringify(sdkUrl)};\nimport { Output } from "../lib/shared";\nimport "../lib/shared";\nexport default defineAgent({ id: "dependency-agent", description: (globalThis as any).__pamDependencyDescription, input: z.object({ task: z.string() }), output: Output, task: ctx => ctx.input.task });`);

    await reloadRegistry(store, { cwd: root });
    const first = (await store.load()).typedRegistry?.agents?.["dependency-agent"];
    expect(first?.description).toBe("First description");
    expect(first?.outputSchema.properties).toHaveProperty("first");

    await writeModule(libPath, `import { z } from ${JSON.stringify(sdkUrl)};\n(globalThis as any).__pamDependencyDescription = "Second description";\nexport const Output = z.object({ second: z.string() });`);
    await reloadRegistry(store, { cwd: root });
    const second = (await store.load()).typedRegistry?.agents?.["dependency-agent"];
    expect(second?.description).toBe("Second description");
    expect(second?.outputSchema.properties).toHaveProperty("second");
  });

  test("persists typed agent routing metadata", async () => {
    const { root, store } = await tempStore();
    await writeModule(join(root, ".pi", "pam", "agents", "metadata-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: "metadata-agent",
  description: "Agent with routing metadata",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "read-only" },
  metadata: { category: "exploration", cost: "FREE", triggers: [{ domain: "Metadata", trigger: "metadata route test" }], useWhen: ["route test"], avoidWhen: ["no metadata needed"] },
  system: prompt.text("test"),
  task: ctx => ctx.input.task
});`);
    await reloadRegistry(store, { cwd: root });
    const agent = (await store.load()).typedRegistry?.agents?.["metadata-agent"];
    expect(agent?.metadata?.category).toBe("exploration");
    expect(agent?.metadata?.cost).toBe("FREE");
    expect(agent?.metadata?.triggers?.[0]?.trigger).toBe("metadata route test");
    expect(agent?.metadata?.useWhen).toContain("route test");
  });

  test("service API wraps reload/list/show registry operations", async () => {
    const { root, store } = await tempStore();
    await writeModule(join(root, ".pi", "pam", "agents", "service-agent.ts"), agentSource("service-agent"));
    const ctx = serviceContext(store);
    const snapshot = await reloadTypedRegistryService(ctx, { cwd: root });
    expect(snapshot.errors).toEqual([]);
    expect((await listTypedRegistryAgentsService(ctx)).map(a => a.id)).toContain("service-agent");
    expect((await showTypedRegistryPolicyService(ctx, "read-only")).definition.tools?.allow).toContain("read");
  });
});
