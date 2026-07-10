import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { registerFacadeTools } from "../src/facade/registerFacadeTools";
import { pamArtifactsFacadeService } from "../src/facade/artifactsFacade";
import { pamScratchpadFacadeService } from "../src/facade/scratchpadFacade";
import { getPamStore } from "../src/registerSupport";
import { ensureTypedAgentFixture } from "./helpers";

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

const source = `export default async function run(ctx){ await ctx.phase("go"); const result = await ctx.agent("scratch-agent", { task: ctx.input.task }, { label: "worker" }); await ctx.log("after agent"); return result; }`;

describe("pam_scratchpad facade", () => {
  test("registers compact facade tool", () => {
    const tools: string[] = [];
    registerFacadeTools({ registerTool(tool: any) { tools.push(tool.name); } } as any);
    expect(tools).toContain("pam_scratchpad");
  });

  test("previews and runs explicit TypeScript scratchpads", async () => {
    const c = await ctx();
    await writeFile(join(c.store.cwd, "scratch.ts"), source);
    const pathPreview = await pamScratchpadFacadeService(c, { action: "preview", sourcePath: "scratch.ts", policy: "read-only" });
    expect(pathPreview.content[0].text).toContain("preview ok");
    expect((pathPreview.details as any).sourcePath).toBe(join(c.store.cwd, "scratch.ts"));

    const preview = await pamScratchpadFacadeService(c, { action: "preview", source, policy: "read-only" });
    expect(preview.content[0].text).toContain("preview ok");
    expect(preview.content[0].text).toContain(`sourceHash=${(preview.details as any).sourceHash}`);
    expect(preview.content[0].text).toContain(`previewHash=${(preview.details as any).sourceHash}`);
    expect((preview.details as any).contractVersion).toBe("pam.scratchpad.v1");
    expect((preview.details as any).issues).toEqual([]);
    expect((preview.details as any).next.length).toBeLessThanOrEqual(3);
    expect((preview.details as any).agents).toEqual(["scratch-agent"]);

    const run = await pamScratchpadFacadeService(c, { action: "run", sourcePath: "scratch.ts", input: { task: "x" }, previewHash: (pathPreview.details as any).sourceHash });
    expect((run.details as any).contractVersion).toBe("pam.scratchpad.v1");
    expect((run.details as any).status).toBe("succeeded");
    expect((run.details as any).issues).toEqual([]);
    expect((run.details as any).programRunId).toBeString();
    expect((run.details as any).finalOutputPreview).toContain('"summary": "ok"');
    expect((run.details as any).phases.map((phase: any) => phase.title)).toEqual(["go"]);
    expect((run.details as any).logs.map((log: any) => log.message)).toEqual(["after agent"]);
    expect((run.details as any).childInvocationRefs[0]).toMatchObject({ agentId: "scratch-agent", label: "worker", phase: "go", policy: "read-only" });
    expect((run.details as any).childInvocationRefs[0].worktreeScope).toBeDefined();
    expect((run.details as any).next[0]).toMatchObject({ tool: "pam_scratchpad", action: "show", id: (run.details as any).programRunId });
    expect((run.details as any).next[1]).toMatchObject({ tool: "pam_artifacts", action: "run-evidence", id: (run.details as any).programRunId, idKind: "programRunId" });
    expect(run.content[0].text).toContain(`sourceHash=${(preview.details as any).sourceHash}`);
    expect(run.content[0].text).toContain('"summary": "ok"');

    const show = await pamScratchpadFacadeService(c, { action: "show", programRunId: (run.details as any).programRunId });
    expect((show.details as any).status).toBe("succeeded");
    expect((show.details as any).finalOutputPreview).toContain('"summary": "ok"');
    expect((show.details as any).finalOutputRefs.length).toBeGreaterThan(0);
    expect((show.details as any).phases.map((phase: any) => phase.title)).toEqual(["go"]);
    expect((show.details as any).logs.map((log: any) => log.message)).toEqual(["after agent"]);
    expect((show.details as any).childInvocationRefs[0]).toMatchObject({ agentId: "scratch-agent", label: "worker", phase: "go" });
    expect((show.details as any).childInvocationRefs[0].worktreeScope).toEqual((run.details as any).childInvocationRefs[0].worktreeScope);
    expect(show.content[0].text).toContain("PAM scratchpad show succeeded");
    expect(show.content[0].text).toContain("✓ go 1/1");

    const evidence = await pamArtifactsFacadeService(c, { action: "run-evidence", programRunId: (run.details as any).programRunId } as any);
    expect((evidence.details as any).status).toBe("ok");
    expect((evidence.details as any).payload.counts.programEvents).toBeGreaterThan(0);
    expect((evidence.details as any).finalOutputRefs.length).toBeGreaterThan(0);
    expect((evidence.details as any).issues.some((issue: any) => issue.code === "target-not-found")).toBe(false);
  });

  test("show reconstructs workflow-like state from observations for legacy result refs", async () => {
    const c = await ctx();
    const run = await pamScratchpadFacadeService(c, { action: "run", source, input: { task: "x" } });
    const resultRef = (run.details as any).resultRef;
    await writeFile(resultRef, `${JSON.stringify({
      contractVersion: "pam.scratchpad.v1",
      status: "succeeded",
      sourceHash: (run.details as any).sourceHash,
      programRunId: (run.details as any).programRunId,
      output: (run.details as any).output
    }, null, 2)}\n`);

    const show = await pamScratchpadFacadeService(c, { action: "show", programRunId: (run.details as any).programRunId });
    expect((show.details as any).phases.map((phase: any) => phase.title)).toEqual(["go"]);
    expect((show.details as any).logs.map((log: any) => log.message)).toEqual(["after agent"]);
    expect((show.details as any).childInvocationRefs[0]).toMatchObject({ agentId: "scratch-agent", label: "worker", phase: "go" });
    expect(show.content[0].text).toContain("✓ go 1/1");
  });

  test("streams scratchpad run progress as partial facade updates", async () => {
    const c = await ctx();
    const preview = await pamScratchpadFacadeService(c, { action: "preview", source, policy: "read-only" });
    const partials: any[] = [];

    const run = await pamScratchpadFacadeService(c, { action: "run", source, input: { task: "x" }, previewHash: (preview.details as any).sourceHash }, { onUpdate: update => partials.push(update) });

    expect((run.details as any).status).toBe("succeeded");
    expect(partials.length).toBeGreaterThanOrEqual(3);
    expect(partials[0].details).toMatchObject({ action: "run", partial: true, status: "running", programRunId: (run.details as any).programRunId });
    expect(partials.some(update => String(update.content?.[0]?.text ?? "").includes("PAM scratchpad running"))).toBe(true);
    expect(partials.some(update => String(update.content?.[0]?.text ?? "").includes("▶ go"))).toBe(true);
    expect(partials.at(-1).details).toMatchObject({ final: true, status: "succeeded", programRunId: (run.details as any).programRunId });
  });

  test("registered pam_scratchpad tool forwards Pi onUpdate partials", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-scratchpad-tool-progress-"));
    const previousStoreDir = process.env.PAM_STORE_DIR;
    process.env.PAM_STORE_DIR = join(root, "store");
    try {
      await ensureTypedAgentFixture(getPamStore(), { agentId: "scratch-agent", role: "test", model: "anthropic/test" });
      const tools: Record<string, any> = {};
      registerFacadeTools({ registerTool(tool: any) { tools[tool.name] = tool; } } as any);
      const partials: any[] = [];

      const result = await tools.pam_scratchpad.execute("tool-call-1", { action: "run", source, input: { task: "x" } }, undefined, (update: any) => partials.push(update), {});

      expect(result.details.status).toBe("succeeded");
      expect(partials.length).toBeGreaterThanOrEqual(2);
      expect(partials[0].details.status).toBe("running");
      expect(partials.some(update => String(update.content?.[0]?.text ?? "").includes("PAM scratchpad running"))).toBe(true);
      expect(partials.at(-1).details).toMatchObject({ final: true, status: "succeeded", programRunId: result.details.programRunId });
    } finally {
      if (previousStoreDir === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previousStoreDir;
    }
  });
});
