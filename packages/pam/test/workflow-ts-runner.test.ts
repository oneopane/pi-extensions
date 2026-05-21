import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { runPamWorkflowTypeScript } from "../src/workflows/tsRunner";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const old = process.env.PAM_FAKE_SDK_DISPATCH;
beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); });
afterEach(() => { old === undefined ? delete process.env.PAM_FAKE_SDK_DISPATCH : process.env.PAM_FAKE_SDK_DISPATCH = old; delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; });

async function ctx() {
  const root = await mkdtemp(join(tmpdir(), "pam-workflow-runner-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  for (const id of ["agent-a", "agent-b"]) await writeFile(join(dir, `${id}.ts`), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: ${JSON.stringify(id)}, description: "Runner", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

describe("ephemeral workflow runner", () => {
  test("runs simple and parallel calls", async () => {
    const c = await ctx();
    const simple = await runPamWorkflowTypeScript(c, `export default async function run(ctx){ return await ctx.flow.call("agent-a", { task: ctx.input.task }); }`, { input: { task: "x" } });
    expect(simple.status).toBe("succeeded");
    const parallel = await runPamWorkflowTypeScript(c, `export default async function run(ctx){ return await ctx.flow.parallel({ a: ctx.flow.call("agent-a", { task: "a" }), b: ctx.flow.call("agent-b", { task: "b" }) }); }`);
    expect(parallel.status).toBe("succeeded");
  });
  test("validation failures and timeouts prevent success", async () => {
    const c = await ctx();
    const invalid = await runPamWorkflowTypeScript(c, `import fs from "fs"; export default async function run(ctx){ return 1; }`);
    expect(invalid.status).toBe("failed");
    const timeout = await runPamWorkflowTypeScript(c, `export default async function run(ctx){ return await ctx.flow.call("agent-a", { task: "slow" }, { timeoutMs: 1 }); }`);
    expect(timeout.status).toBe("timeout");
  });
  test("escape attempts fail before execution", async () => {
    const c = await ctx();
    const result = await runPamWorkflowTypeScript(c, `export default async function run(ctx){ return globalThis["process"].env; }`);
    expect(result.status).toBe("failed");
    expect(result.preview.validation.diagnostics.some(d => d.code === "computed_access_disallowed" || d.code === "identifier_disallowed")).toBe(true);
  });
});
