import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { buildPamWorkflowPreview } from "../src/workflows/preview";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function ctxWithAgent(id = "agent-a") {
  const root = await mkdtemp(join(tmpdir(), "pam-workflow-preview-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}.ts`), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: ${JSON.stringify(id)}, description: "Preview", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

describe("workflow preview", () => {
  test("extracts calls, parallel usage, policies, and missing agents", async () => {
    const ctx = await ctxWithAgent("agent-a");
    const source = `export default async function run(ctx) {\n  const result = await ctx.flow.parallel({\n    a: ctx.flow.call("agent-a", { task: ctx.input.task }, { policy: "read-only" }),\n    b: ctx.flow.call("missing-agent", { task: ctx.input.task })\n  });\n  return result;\n}`;
    const preview = await buildPamWorkflowPreview(ctx, source);
    expect(preview.agents).toEqual(["agent-a", "missing-agent"]);
    expect(preview.policies).toEqual(["read-only"]);
    expect(preview.flowShape).toContain("parallel");
    expect(preview.flowShape).toContain("call");
    expect(preview.missingAgents).toEqual(["missing-agent"]);
    expect(preview.warnings.some(w => w.code === "missing_agent")).toBe(true);
  });
});
