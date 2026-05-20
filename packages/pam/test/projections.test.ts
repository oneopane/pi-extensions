import { describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { inspectPamObject, lineageProjectionService, listPamObjects, searchPamObjects, timelineProjectionService } from "../src/services/projections";
import { serviceContext } from "../src/services/context";
import { openPamObjectInspector } from "../src/ui/inspectView";
import { openPamPalette } from "../src/ui/objectShell";
import { now, sha256Text } from "../src/store";
import type { MeshStore } from "../src/store";
import type { InvocationManifest } from "../src/types";
import { tempDurableStore } from "./helpers";

async function tempStore() { return tempDurableStore("pam-projections-test-"); }

async function seedProjectionState(store: MeshStore) {
  const at = now();
  const manifestPath = join(store.invocationManifestsDir, "inv-1.json");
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
    modelProvider: "test",
    modelId: "model",
    inputHash: "input-hash",
    createdAt: at
  };
  await mkdir(store.invocationManifestsDir, { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const manifestRef = { path: manifestPath, sha256: sha256Text(`${JSON.stringify(manifest, null, 2)}\n`) };

  await store.update("seed.projections", state => {
    state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
    state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "Do the work", status: "failed", depth: 0, remainingDepth: 3, createdAt: at, updatedAt: at, error: "boom" };
    state.invocations ??= {};
    state.invocations["inv-1"] = { invocationId: "inv-1", runId: "run-1", targetAgentId: "agent-1", taskId: "task-1", status: "failed", createdAt: at, updatedAt: at, completedAt: at, session: { sessionId: "sess-1", sessionPath: "/tmp/session.jsonl", bindingStatus: "sdk-bound", interactable: true }, manifestRef, structuredOutput: { status: "output_invalid", failureKind: "model_never_called_final_tool", repairAttempts: 0 }, error: "output invalid" };
    state.agents["agent-1"] = { agentId: "agent-1", role: "worker", status: "enabled", session: { sessionId: "agent-1", bindingStatus: "missing", interactable: false }, cwd: store.cwd, maxDepth: 3, remainingDepth: 3, createdAt: at, updatedAt: at };
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions["rev-1"] = { agentId: "agent-1", revisionId: "rev-1", status: "draft", persistence: "ephemeral", trustOrigin: "agent-created", sourceHash: "source-hash", labels: [], createdAt: at, definitionKind: "agent", description: "Draft agent", inputSchema: {}, outputSchema: {} };
    state.typedRegistry = { agents: { "agent-1": { id: "agent-1", kind: "agent", description: "Typed agent", currentRevisionId: "rev-1", status: "draft", trustOrigin: "agent-created", sourceHash: "source-hash", inputSchema: {}, outputSchema: {}, defaults: { policy: "policy-1" } } }, prompts: {}, policies: { "policy-1": { id: "policy-1", description: "Read only", sourcePath: "/tmp/policy.ts", sourceHash: "policy-source", trustOrigin: "human-authored", policyHash: "policy-hash", updatedAt: at, definition: { id: "policy-1", description: "Read only", allowTools: ["read"] } as any } } };
    state.artifacts["artifact-1"] = { artifactId: "artifact-1", path: "artifact.json", mimeType: "application/json", policyDecision: "allowed" };
    state.flowGraphs ??= {};
    state.flowGraphs["graph-1"] = { graphId: "graph-1", flowId: "flow-1", kind: "composite", status: "failed", createdAt: at, updatedAt: at, nodes: [{ id: "node-1", type: "invocation", invocationId: "inv-1", runId: "run-1", status: "failed" }], edges: [] };
    state.attentionItems ??= {};
    state.attentionItems["attn-1"] = { itemId: "attn-1", severity: "error", status: "open", kind: "run-failed", title: "Run failed", summary: "run-1 failed", objectRefs: [{ type: "run", id: "run-1" }], createdAt: at, updatedAt: at, dedupeKey: "run-failed:run-1" };
  });

  await new RuntimeRepo(store).recordRelation({ edgeId: "edge-rerun", from: { type: "run", id: "run-2" }, to: { type: "run", id: "run-1" }, relation: "rerun-of", createdAt: at });
}

const SEEDED_REFS = [
  { type: "run", id: "run-1" },
  { type: "task", id: "task-1" },
  { type: "invocation", id: "inv-1" },
  { type: "manifest", id: "inv-1" },
  { type: "agent", id: "agent-1" },
  { type: "revision", id: "rev-1" },
  { type: "policy", id: "policy-1" },
  { type: "artifact", id: "artifact-1" },
  { type: "flowGraph", id: "graph-1" },
  { type: "attentionItem", id: "attn-1" }
] as const;

describe("PAM projection services", () => {
  test("every object type can be inspected from seeded state", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const ctx = serviceContext(store);

    for (const ref of SEEDED_REFS) {
      const projection = await inspectPamObject(ctx, ref);
      expect(projection.ref).toEqual(ref);
      expect(projection.title.length).toBeGreaterThan(0);
      expect(projection.actions.some(action => action.kind === "inspect")).toBe(true);
    }
  });

  test("inspect UI entrypoint emits projection messages for every object type in no-UI and interactive modes", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const serviceCtx = serviceContext(store);
    const sent: any[] = [];
    const pi = { sendMessage: (message: any) => sent.push(message) } as any;
    const rendered: string[] = [];
    const interactiveCtx = {
      hasUI: true,
      ui: {
        custom: async (factory: any) => {
          const component = factory({ requestRender() {} }, { fg: (_name: string, text: string) => text, bg: (_name: string, text: string) => text }, {}, () => undefined);
          rendered.push(component.render(120).join("\n"));
          return null;
        },
        notify() {}
      }
    };

    for (const ref of SEEDED_REFS) {
      const noUiProjection = await openPamObjectInspector(pi, { hasUI: false }, serviceCtx, ref);
      expect(noUiProjection.ref).toEqual(ref);
      const interactiveProjection = await openPamObjectInspector(pi, interactiveCtx, serviceCtx, ref);
      expect(interactiveProjection.ref).toEqual(ref);
    }

    expect(sent.filter(message => message.customType === "pam-object-projection")).toHaveLength(SEEDED_REFS.length * 2);
    expect(rendered).toHaveLength(SEEDED_REFS.length);
    expect(rendered.every(text => text.includes("PAM Inspect"))).toBe(true);
  });

  test("inspector shortcuts route to timeline, lineage, and topology views", async () => {
    for (const shortcut of ["t", "l", "g"] as const) {
      const { store } = await tempStore();
      await seedProjectionState(store);
      const serviceCtx = serviceContext(store);
      const sent: any[] = [];
      let customCalls = 0;
      const titles: string[] = [];
      const ctx = {
        hasUI: true,
        ui: {
          custom: async (factory: any) => {
            customCalls += 1;
            let selected: any = null;
            const component = factory({ requestRender() {} }, { fg: (_name: string, text: string) => text, bg: (_name: string, text: string) => text }, {}, (value: any) => { selected = value; });
            const text = component.render(120).join("\n");
            titles.push(text.split("\n")[0]);
            if (customCalls === 1) component.handleInput(shortcut);
            return selected;
          },
          notify() {}
        }
      };
      await openPamObjectInspector({ sendMessage: (message: any) => sent.push(message) } as any, ctx, serviceCtx, { type: "run", id: "run-1" });
      expect(titles[0]).toContain("PAM Inspect");
      expect(titles[1]).toContain(shortcut === "t" ? "PAM Timeline" : shortcut === "l" ? "PAM Lineage" : "PAM Topology");
    }
  });

  test("/pam palette MVP is attention-first and preserves focused-object handoff", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const serviceCtx = serviceContext(store);
    const selectedTitles: string[] = [];
    const sent: any[] = [];
    const ctx = {
      hasUI: true,
      ui: {
        select: async (title: string, labels: string[]) => { selectedTitles.push(title); return labels[0]; },
        custom: async () => null,
        notify() {}
      }
    };

    const ref = await openPamPalette({ sendMessage: (message: any) => sent.push(message) } as any, ctx, serviceCtx);

    expect(selectedTitles).toEqual(["PAM attention and objects"]);
    expect(ref?.type).toBe("attentionItem");
    expect(sent.some(message => message.customType === "pam-object-projection" && message.details?.projection?.ref?.type === "attentionItem")).toBe(true);
  });

  test("failed runs derive error severity and semantic relation matrix", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const ctx = serviceContext(store);
    const replayPath = join(store.invocationsDir, "replay-inputs", "inv-1.json");
    await mkdir(join(store.invocationsDir, "replay-inputs"), { recursive: true });
    await writeFile(replayPath, `${JSON.stringify({ artifactType: "pamReplayInput", replayMode: "typed-input", request: { artifacts: ["artifact.json"] } }, null, 2)}\n`);
    const original = JSON.parse(await readFile(join(store.invocationManifestsDir, "inv-1.json"), "utf8"));
    original.replayInputRef = { path: replayPath, sha256: sha256Text(await readFile(replayPath, "utf8")) };
    await writeFile(join(store.invocationManifestsDir, "inv-1.json"), `${JSON.stringify(original, null, 2)}\n`);
    await store.update("seed.relation-matrix", state => {
      state.gateDecisions ??= {};
      state.gateDecisions["gate-1"] = { decisionId: "gate-1", gateId: "tool-policy", status: "block", severity: "critical", reason: "blocked by policy", runId: "run-1", taskId: "task-1", invocationId: "inv-1", agentId: "agent-1", evidenceRefs: [], createdAt: now(), metadata: { policyId: "policy-1" } };
      state.typedAgentRevisions!["rev-1"].status = "approved";
    });
    await store.record("pam.agent_revision.approved", [{ revisionId: "rev-1", agentId: "agent-1", status: "approved" }], { inputs: [{ revisionId: "rev-1" }] });
    await store.record("pam.artifact.produced", [{ invocationId: "inv-1", artifactId: "artifact-1" }], { runId: "run-1", inputs: [], outputs: [{ invocationId: "inv-1", artifactId: "artifact-1" }], causality: { runId: "run-1", taskId: "task-1" }, artifactLinks: [{ artifactId: "artifact-1", path: "artifact.json" }] as any });

    const run = await inspectPamObject(ctx, { type: "run", id: "run-1" });
    expect(run.severity).toBe("error");
    expect(run.relations.some(rel => rel.ref.type === "task" && rel.ref.id === "task-1")).toBe(true);
    expect(run.relations.some(rel => rel.ref.type === "flowGraph" && rel.ref.id === "graph-1")).toBe(true);
    const task = await inspectPamObject(ctx, { type: "task", id: "task-1" });
    expect(task.relations.some(rel => rel.relation === "governed-by" && rel.ref.type === "policy")).toBe(true);
    expect(task.relations.some(rel => rel.relation === "consumed" && rel.ref.type === "agent")).toBe(true);
    expect(task.relations.some(rel => rel.relation === "consumed" && rel.ref.type === "artifact")).toBe(true);
    expect(task.relations.some(rel => rel.relation === "blocked-by" && rel.ref.type === "policy")).toBe(true);
    const invocation = await inspectPamObject(ctx, { type: "invocation", id: "inv-1" });
    expect(invocation.relations.some(rel => rel.relation === "consumed" && rel.ref.type === "agent")).toBe(true);
    expect(invocation.relations.some(rel => rel.relation === "produced" && rel.ref.type === "artifact")).toBe(true);
    const agent = await inspectPamObject(ctx, { type: "agent", id: "agent-1" });
    expect(agent.relations.some(rel => rel.relation === "governed-by" && rel.ref.type === "policy")).toBe(true);
    const revision = await inspectPamObject(ctx, { type: "revision", id: "rev-1" });
    expect(revision.relations.some(rel => rel.relation === "approved-by")).toBe(true);
    const manifest = await inspectPamObject(ctx, { type: "manifest", id: "inv-1" });
    expect(manifest.relations.some(rel => rel.relation === "rendered-from" && rel.ref.type === "revision" && rel.ref.id === "rev-1")).toBe(true);
    expect(manifest.relations.some(rel => rel.relation === "governed-by" && rel.ref.type === "policy" && rel.ref.id === "policy-1")).toBe(true);
    expect(manifest.relations.some(rel => rel.relation === "contains" && rel.ref.type === "run")).toBe(true);
    expect((await timelineProjectionService(ctx, { type: "run", id: "run-1" })).map(event => event.timestamp)).toEqual(run.timeline.map(event => event.timestamp));
    const lineage = await lineageProjectionService(ctx, { type: "run", id: "run-1" });
    expect(lineage.edges.some(edge => edge.relation === "rerun-of")).toBe(true);
  });

  test("list and search use projection text and include orphan manifest files", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const ctx = serviceContext(store);
    const orphan: InvocationManifest = { invocationId: "orphan-manifest", runId: "old-run", agentId: "agent-1", revisionId: "rev-old", agentDefinitionHash: "hash", renderedSystemPrompt: { path: "/tmp/s", sha256: "s" }, renderedTaskPrompt: { path: "/tmp/t", sha256: "t" }, promptFragmentRefs: [], promptFragmentHashes: {}, availableTools: ["read"], toolSchemasHash: "tools", toolPromptSnippetsHash: "snips", policyId: "policy-1", policyHash: "policy", policyRenderedConfig: {}, modelConfig: {}, inputHash: "orphan-input", createdAt: now() };
    await writeFile(join(store.invocationManifestsDir, "orphan-manifest.json"), `${JSON.stringify(orphan, null, 2)}\n`);
    await writeFile(join(store.invocationManifestsDir, "malformed.json"), `{not json\n`);

    expect(await listPamObjects(ctx, "run", { query: "failed" })).toHaveLength(1);
    expect((await listPamObjects(ctx, "manifest")).some(result => result.ref.id === "orphan-manifest")).toBe(true);
    const direct = await inspectPamObject(ctx, { type: "manifest", id: "orphan-manifest" });
    expect(direct.title).toContain("orphan-manifest");
    expect((await searchPamObjects(ctx, "orphan-input", { types: ["manifest"] })).some(result => result.ref.id === "orphan-manifest")).toBe(true);
    const results = await searchPamObjects(ctx, "output invalid", { limit: 5 });
    expect(results.some(result => result.ref.type === "invocation" && result.ref.id === "inv-1")).toBe(true);
  });

  test("search indexes event-only dimensions", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    await store.record("pam.tool.observed", [{ invocationId: "inv-1", toolName: "bash", failureKind: "tool_payload_schema_invalid", artifactPath: "artifact.json" }], { runId: "run-1", inputs: [{ toolName: "bash" }], outputs: [{ invocationId: "inv-1", toolName: "bash", failureKind: "tool_payload_schema_invalid", artifactPath: "artifact.json" }], causality: { runId: "run-1", taskId: "task-1" } });
    const ctx = serviceContext(store);

    expect((await searchPamObjects(ctx, "tool_payload_schema_invalid")).some(result => result.ref.type === "run" && result.ref.id === "run-1")).toBe(true);
    expect((await searchPamObjects(ctx, "toolName\":\"bash")).some(result => result.ref.type === "task" && result.ref.id === "task-1")).toBe(true);
  });

  test("builtin policies are inspectable and listed with typed policies", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const ctx = serviceContext(store);
    const builtin = await inspectPamObject(ctx, { type: "policy", id: "read-only" });

    expect(builtin.title).toBe("Policy read-only");
    expect(builtin.sections?.map(section => section.title)).toContain("Enforced tool allowlist");
    expect((builtin.raw as any).sourcePath).toBe("builtin:read-only");
    const policies = await listPamObjects(ctx, "policy");
    expect(policies.some(policy => policy.ref.id === "read-only")).toBe(true);
    expect(policies.some(policy => policy.ref.id === "policy-1")).toBe(true);
  });

  test("projection sections include documented semantic debugging surfaces", async () => {
    const { store } = await tempStore();
    await seedProjectionState(store);
    const ctx = serviceContext(store);
    const titles = async (ref: Parameters<typeof inspectPamObject>[1]) => (await inspectPamObject(ctx, ref)).sections?.map(section => section.title) ?? [];

    expect(await titles({ type: "run", id: "run-1" })).toEqual(expect.arrayContaining(["Overview", "Tasks", "Invocations", "Gates", "Artifacts", "Recent events"]));
    expect(await titles({ type: "task", id: "task-1" })).toEqual(expect.arrayContaining(["Prompt", "Task", "Invocations", "Artifacts", "Policy"]));
    expect(await titles({ type: "invocation", id: "inv-1" })).toEqual(expect.arrayContaining(["Status", "Agent/caller/target", "Structured output", "Usage/cost", "Manifest", "Activities", "Session ref"]));
    expect(await titles({ type: "manifest", id: "inv-1" })).toEqual(expect.arrayContaining(["Execution identity", "Rendered prompts", "Input hash", "Policy snapshot", "Tool surface", "Model config", "Replay eligibility"]));
    expect(await titles({ type: "agent", id: "agent-1" })).toEqual(expect.arrayContaining(["Durable record", "Typed definition", "Default policy", "Revisions", "Recent invocations"]));
    expect(await titles({ type: "revision", id: "rev-1" })).toEqual(expect.arrayContaining(["Trust", "Revision", "Rendered manifests"]));
    expect(await titles({ type: "policy", id: "policy-1" })).toEqual(expect.arrayContaining(["Authored policy", "Enforced tool allowlist", "Limits", "Filesystem", "Recent decisions"]));
    expect(await titles({ type: "artifact", id: "artifact-1" })).toEqual(expect.arrayContaining(["Artifact", "Provenance", "Excerpt policy"]));
    expect(await titles({ type: "flowGraph", id: "graph-1" })).toEqual(expect.arrayContaining(["Topology tree", "Nodes", "Edges", "Failed/blocked critical path"]));
  });
});
