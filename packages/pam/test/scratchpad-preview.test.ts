import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { createAgentService, serviceContext } from "../src/services";
import { buildPamScratchpadPreview } from "../src/scratchpad";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;

async function ctxWithAgent(id = "agent-a") {
  const root = await mkdtemp(join(tmpdir(), "pam-scratchpad-preview-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}.ts`), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: ${JSON.stringify(id)}, description: "Preview", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

describe("scratchpad preview", () => {
  test("extracts operations, literal agents, policies, labels, and missing agents", async () => {
    const c = await ctxWithAgent("agent-a");
    const source = `export default async function run(ctx) {
      await ctx.phase("Gather", { step: 1 });
      await ctx.defineAgent("inline-scout", { instructions: "Scout safely.", policy: "read-only" });
      const inline = await ctx.agent({ id: "inline-reviewer", instructions: "Review safely.", policy: "read-only" }, { task: "r" }, { label: "inline" });
      const a = await ctx.agent("agent-a", { task: ctx.input.task }, { policy: "read-only", label: "known" });
      const p = await ctx.parallel({ missing: () => ctx.agent("missing-agent", { task: "x" }, { label: "missing" }) });
      const pipe = await ctx.pipeline([{ task: "p" }], item => ctx.agent("agent-a", { task: item.task }));
      const only = ctx.outputOnly(a);
      await ctx.log("done");
      await ctx.evidence({ summary: "e", refs: ["artifact:e"] });
      return { inline, a, p, pipe, only };
    }`;
    const preview = await buildPamScratchpadPreview(c, source, { policy: "repo-edit" });
    expect(preview.contractVersion).toBe("pam.scratchpad.v1");
    expect(preview.agents).toEqual(["inline-reviewer", "agent-a", "missing-agent"]);
    expect(preview.inlineAgents).toEqual(["inline-scout", "inline-reviewer"]);
    expect(preview.missingAgents).toEqual(["missing-agent"]);
    expect(preview.policies).toEqual(["repo-edit", "read-only"]);
    expect(preview.labels).toEqual(["inline", "known", "missing"]);
    expect(preview.flowShape).toContain("agent");
    expect(preview.flowShape).toContain("parallel");
    expect(preview.flowShape).toContain("pipeline");
    expect(preview.flowShape).toContain("phase");
    expect(preview.flowShape).toContain("log");
    expect(preview.flowShape).toContain("evidence");
    expect(preview.flowShape).toContain("outputOnly");
    expect(preview.warnings.some(w => w.code === "missing_agent")).toBe(true);
    expect(preview.ok).toBe(false);
  });

  test("extracts mode-mapped policies as policy aliases", async () => {
    const c = await ctxWithAgent("agent-a");
    const source = `export default async function run(ctx) {
      await ctx.defineAgent("writer", { instructions: "Write safely.", mode: "write" });
      await ctx.agent("agent-a", { task: "read" }, { mode: "read", label: "read" });
      await ctx.agent("agent-a", { task: "explicit" }, { policy: "read-only", mode: "write", label: "explicit" });
      return await ctx.agent({ id: "verifier", instructions: "Verify with verify policy alias.", mode: "verify" }, { task: "v" });
    }`;
    const preview = await buildPamScratchpadPreview(c, source, { mode: "verify" });
    expect(preview.policies).toEqual(["verify", "repo-edit", "read-only"]);
    expect(preview.operations.filter(operation => operation.policy).map(operation => operation.policy)).toEqual(["repo-edit", "read-only", "read-only", "verify"]);
  });

  test("accepts existing durable freeform agent records", async () => {
    const c = await ctxWithAgent("agent-a");
    await createAgentService(c, { agentId: "pam-agent-freeform", role: "freeform" });
    const preview = await buildPamScratchpadPreview(c, `export default async function run(ctx) { return await ctx.agent("pam-agent-freeform", { task: "x" }); }`);
    expect(preview.agents).toEqual(["pam-agent-freeform"]);
    expect(preview.missingAgents).toEqual([]);
    expect(preview.ok).toBe(true);
  });

  test("warns on dynamic agent ids without executing source", async () => {
    const c = await ctxWithAgent("agent-a");
    const source = `export default async function run(ctx) { const id = ctx.input.agent; await ctx.log("not run"); return await ctx.agent(id, { task: "x" }); }`;
    const preview = await buildPamScratchpadPreview(c, source);
    expect(preview.warnings.some(w => w.code === "dynamic_agent")).toBe(true);
    expect(preview.agents).toEqual([]);
  });

  test("warns when a full child result is handed to another agent", async () => {
    const c = await ctxWithAgent("agent-a");
    const source = `export default async function run(ctx) {
      const first = await ctx.agent("agent-a", { task: "x" });
      const review = await ctx.agent("agent-a", { task: "review", first });
      const safe = await ctx.agent("agent-a", { task: "safe", first: ctx.outputOnly(first) });
      return { review, safe };
    }`;
    const preview = await buildPamScratchpadPreview(c, source);
    expect(preview.warnings.filter(w => w.code === "full_child_result_handoff")).toHaveLength(1);
  });
});
