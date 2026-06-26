import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { registerFacadeTools } from "../src/facade/registerFacadeTools";
import { pamScratchpadFacadeService } from "../src/facade/scratchpadFacade";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;

beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); });
afterEach(() => { delete process.env.PAM_FAKE_SDK_DISPATCH; delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; });

async function ctx() {
  const root = await mkdtemp(join(tmpdir(), "pam-scratchpad-facade-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "scratch-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "scratch-agent", description: "Scratch", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

const source = `export default async function run(ctx){ await ctx.phase("go"); return await ctx.agent("scratch-agent", { task: ctx.input.task }); }`;

describe("pam_scratchpad facade", () => {
  test("registers compact facade tool", () => {
    const tools: string[] = [];
    registerFacadeTools({ registerTool(tool: any) { tools.push(tool.name); } } as any);
    expect(tools).toContain("pam_scratchpad");
  });

  test("previews and runs explicit TypeScript scratchpads", async () => {
    const c = await ctx();
    const preview = await pamScratchpadFacadeService(c, { action: "preview", source, policy: "read-only" });
    expect(preview.content[0].text).toContain("preview ok");
    expect((preview.details as any).contractVersion).toBe("pam.scratchpad.v1");
    expect((preview.details as any).agents).toEqual(["scratch-agent"]);

    const run = await pamScratchpadFacadeService(c, { action: "run", source, input: { task: "x" }, previewHash: (preview.details as any).sourceHash });
    expect((run.details as any).contractVersion).toBe("pam.scratchpad.v1");
    expect((run.details as any).status).toBe("succeeded");
    expect((run.details as any).programRunId).toBeString();
  });
});
