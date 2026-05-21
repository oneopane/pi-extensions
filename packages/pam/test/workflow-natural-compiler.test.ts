import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { buildNaturalWorkflowCompilerPrompt } from "../src/workflows/prompts";
import { compileNaturalWorkflow } from "../src/workflows/naturalCompiler";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function ctx() {
  const root = await mkdtemp(join(tmpdir(), "pam-workflow-compiler-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "compiler-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "compiler-agent", description: "Compiler visible", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

describe("natural workflow compiler", () => {
  test("prompt includes agents and validates compiler output", async () => {
    const c = await ctx();
    const prompt = await buildNaturalWorkflowCompilerPrompt(c, "run compiler-agent");
    expect(prompt).toContain("compiler-agent");
    const source = `export default async function run(ctx){ return await ctx.flow.call("compiler-agent", { task: ctx.input.task }); }`;
    const result = await compileNaturalWorkflow(c, "run compiler-agent", { mockSource: source });
    expect(result.ok).toBe(true);
    expect(result.source).toContain("compiler-agent");
    const invalid = await compileNaturalWorkflow(c, "bad", { mockSource: `import fs from "fs"; export default async function run(ctx){}` });
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics.some(d => d.code === "import_disallowed")).toBe(true);
  });
  test("returns unavailable without adapter instead of passthrough and accepts injected compiler", async () => {
    const c = await ctx();
    const unavailable = await compileNaturalWorkflow(c, "run compiler-agent");
    expect(unavailable.ok).toBe(false);
    expect(unavailable.diagnostics.some(d => d.code === "compiler_unavailable")).toBe(true);
    const source = `export default async function run(ctx){ return await ctx.flow.call("compiler-agent", { task: ctx.input.task }); }`;
    const injected = await compileNaturalWorkflow(c, "run compiler-agent", { compiler: { async complete() { return { text: source, model: "test-compiler" }; } } });
    expect(injected.ok).toBe(true);
    expect(injected.model).toBe("test-compiler");
  });
});
