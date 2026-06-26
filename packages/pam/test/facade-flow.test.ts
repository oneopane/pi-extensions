import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { pamFlowFacadeService } from "../src/facade/flowFacade";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); });
afterEach(() => { delete process.env.PAM_FAKE_SDK_DISPATCH; delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; });
async function ctx() {
  const root = await mkdtemp(join(tmpdir(), "pam-flow-facade-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "flow-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "flow-agent", description: "Flow", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}
const source = `export default async function run(ctx){ return await ctx.flow.call("flow-agent", { task: ctx.input.task }); }`;

describe("pam_flow facade", () => {
  test("previews and runs TypeScript workflows", async () => {
    const c = await ctx();
    const preview = await pamFlowFacadeService(c, { mode: "typescript", action: "preview", spec: source });
    expect(preview.content[0].text).toContain("preview ok");
    expect((preview.details as any).issues).toEqual([]);
    expect((preview.details as any).next.length).toBeLessThanOrEqual(3);
    const run = await pamFlowFacadeService(c, { mode: "typescript", action: "run", spec: source, input: { task: "x" } });
    expect((run.details as any).status).toBe("succeeded");
    expect((run.details as any).issues).toEqual([]);
  });
  test("previews natural workflows and requires preview or explicit approval before run", async () => {
    const c = await ctx();
    const preview = await pamFlowFacadeService(c, { mode: "natural", action: "preview", spec: "run flow-agent", mockSource: source } as any);
    expect((preview.details as any).agents).toEqual(["flow-agent"]);
    const blocked = await pamFlowFacadeService(c, { mode: "natural", action: "run", spec: "run flow-agent", mockSource: source } as any);
    expect((blocked.details as any).status).toBe("blocked");
    expect((blocked.details as any).issues[0].code).toBe("workflow-error");
    expect((blocked.details as any).next.map((step: any) => step.action)).toContain("preview");
    const approved = await pamFlowFacadeService(c, { mode: "natural", action: "run", spec: "run flow-agent", mockSource: source, approval: "allow-ephemeral", input: { task: "x" } } as any);
    expect((approved.details as any).status).toBe("succeeded");
    const invalid = await pamFlowFacadeService(c, { mode: "natural", action: "run", spec: "bad", mockSource: `import fs from "fs"; export default async function run(ctx){}`, approval: "allow-ephemeral" } as any);
    expect((invalid.details as any).status).toBe("failed");
  });
});
