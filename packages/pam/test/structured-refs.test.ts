import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { createFlow } from "../src/flow";
import { readStructuredReferences, validateStructuredArtifact } from "../src/structuredRefs";
import { registerOpsTools } from "../src/registerOpsTools";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const oldFakeDispatch = process.env.PAM_FAKE_SDK_DISPATCH;
const oldFakeOutput = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;

afterEach(() => {
  if (oldFakeDispatch === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH; else process.env.PAM_FAKE_SDK_DISPATCH = oldFakeDispatch;
  if (oldFakeOutput === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = oldFakeOutput;
});

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-structured-refs-")); return { root, store: new MeshStore(join(root, "store"), root), cleanup: () => rm(root, { recursive: true, force: true }) }; }

describe("structured PAM reference and artifact schemas", () => {
  test("reference validation accepts existing line ranges and rejects missing paths", async () => {
    const { root, cleanup } = await tempStore();
    try {
      await writeFile(join(root, "sample.ts"), "export const a = 1;\nexport const b = 2;\n");
      const artifact = { id: "artifact-1", refs: [{ id: "REF-1", path: "sample.ts", startLine: 1, endLine: 2 }], gaps: [{ id: "GAP-1", fixIds: ["FIX-1"] }], fixes: [{ id: "FIX-1", resolves: ["GAP-1"], task: "fix" }] };
      const valid = await validateStructuredArtifact({ artifact, cwd: root });
      expect(valid.ok).toBe(true);
      expect(valid.references.map(r => r.id)).toContain("REF-1");

      const invalid = await validateStructuredArtifact({ artifact: { refs: [{ id: "BAD", path: "missing.ts", startLine: 1 }], fixes: [{ id: "FIX-2", resolves: ["GAP-missing"], task: "fix" }] }, cwd: root });
      expect(invalid.ok).toBe(false);
      expect(invalid.issues.some(i => i.code === "path-missing")).toBe(true);
      expect(invalid.issues.some(i => i.code === "unresolved-id-link")).toBe(true);
    } finally { await cleanup(); }
  });

  test("reference read and registered tools return bounded line ranges", async () => {
    const { root, cleanup } = await tempStore();
    try {
      await writeFile(join(root, "sample.ts"), "one\ntwo\nthree\n");
      const direct = await readStructuredReferences({ refs: [{ path: "sample.ts", startLine: 2, endLine: 3 }], cwd: root });
      expect(direct.reads[0].content).toContain("2: two");
      expect(direct.reads[0].content).toContain("3: three");

      const tools: Record<string, any> = {};
      registerOpsTools({ registerTool(tool: any) { tools[tool.name] = tool; } } as any);
      const toolResult = await tools.pam_ref_validate.execute("validate", { cwd: root, artifact: { refs: [{ path: "sample.ts", startLine: 1 }] } });
      expect(toolResult.details.ok).toBe(true);
      const queryResult = await tools.pam_artifact_query.execute("query", { artifact: { requirements: [{ id: "R1", requirement: "do it" }] }, id: "R1" });
      expect(queryResult.details.found[0].id).toBe("R1");
    } finally { await cleanup(); }
  });

  test("registry loads relative shared schema imports and flow validates structured input/output", async () => {
    const { root, store, cleanup } = await tempStore();
    try {
      await mkdir(join(root, ".pi", "pam", "lib"), { recursive: true });
      await mkdir(join(root, ".pi", "pam", "agents"), { recursive: true });
      await writeFile(join(root, ".pi", "pam", "lib", "schemas.ts"), `import { z } from ${JSON.stringify(sdkUrl)};\nexport const RichOutput = z.object({ status: z.string(), summary: z.string(), references: z.array(z.object({ id: z.string(), path: z.string(), startLine: z.optional(z.integer()), endLine: z.optional(z.integer()) })) });\n`);
      await writeFile(join(root, ".pi", "pam", "agents", "rich-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nimport { RichOutput } from "../lib/schemas";\nexport default defineAgent({ id: "rich-agent", description: "Rich schema test agent", input: z.object({ objective: z.string(), refs: z.optional(z.array(z.object({ path: z.string() }))) }), output: RichOutput, defaults: { policy: "read-only" }, system: prompt.text("Return structured output."), task: ctx => ctx.input.objective });\n`);
      const snapshot = await reloadRegistry(store, { cwd: root });
      expect(snapshot.errors).toEqual([]);
      const source = await readFile((await store.load()).typedRegistry!.agents["rich-agent"].sourcePath!, "utf8");
      expect(source).toContain(join(root, ".pi", "pam", "lib", "schemas"));

      await expect(createFlow({ store }).call("rich-agent", { objective: 42 }).run()).rejects.toThrow(/expected string/);
      process.env.PAM_FAKE_SDK_DISPATCH = "1";
      process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ status: "ok", summary: "done", references: [{ id: "REF-1", path: "sample.ts", startLine: 1 }] });
      const result = await createFlow({ store }).call("rich-agent", { objective: "do it" }).run();
      expect(result.status).toBe("succeeded");
      expect((result.output as any).references[0].id).toBe("REF-1");
    } finally { await cleanup(); }
  });
});
