import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pamRunFacadeService } from "../src/facade/runFacade";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON"] as const;
const oldEnv: Record<string, string | undefined> = {};
beforeEach(() => { for (const key of envKeys) oldEnv[key] = process.env[key]; process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); });
afterEach(() => { for (const key of envKeys) oldEnv[key] === undefined ? delete process.env[key] : process.env[key] = oldEnv[key]; });

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "pam-facade-run-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "facade-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "facade-agent", description: "Facade test", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only", thinkingLevel: "off" }, system: prompt.text("Facade"), task: ctx => ctx.input.task });`);
  await writeFile(join(dir, "facade-composite.ts"), `import { defineCompositeAgent, z } from ${JSON.stringify(sdkUrl)};\nexport default defineCompositeAgent({ id: "facade-composite", description: "Facade composite", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), async run(ctx) { return { summary: ctx.input.task }; } });`);
  const snapshot = await reloadRegistry(store, { cwd: root });
  expect(snapshot.errors).toEqual([]);
  return serviceContext(store);
}

describe("pam_run facade", () => {
  test("runs typed target with JSON input", async () => {
    const ctx = await setup();
    const result = await pamRunFacadeService(ctx, { target: "facade-agent", input: { task: "typed" }, inputMode: "json" });
    expect(result.content[0].text).toContain("status=succeeded");
    expect((result.details as any).contractVersion).toBe("pam.compact.v1");
    expect((result.details as any).tool).toBe("pam_run");
    expect((result.details as any).action).toBe("run");
    expect((result.details as any).status).toBe("succeeded");
    expect((result.details as any).issues).toEqual([]);
    expect((result.details as any).next.length).toBeLessThanOrEqual(3);
    expect((result.details as any).finalOutputPreview).toContain('"summary": "ok"');
    expect((result.details as any).policyRef.id).toBe("read-only");
  });

  test("routes freeform text input through durable call", async () => {
    const ctx = await setup();
    const result = await pamRunFacadeService(ctx, { target: "facade-agent", input: "freeform", inputMode: "text" });
    expect(result.content[0].text).toContain("status=");
    expect((result.details as any).invocationId).toBeTruthy();
    expect((result.details as any).sessionRef.kind).toBe("session");
  });

  test("runs composite targets and background execution", async () => {
    const ctx = await setup();
    const composite = await pamRunFacadeService(ctx, { target: "facade-composite", input: { task: "composite" } });
    expect((composite.details as any).finalOutputPreview).toContain("composite");
    const bg = await pamRunFacadeService(ctx, { target: "facade-agent", input: "background", execution: "background" });
    expect((bg.details as any).backgroundId).toBeTruthy();
    expect((bg.details as any).mode).toBe("background");
    expect((bg.details as any).processJobRef.kind).toBe("process-axi");
    expect((bg.details as any).logRefs.some((ref: any) => ref.kind === "processLog")).toBe(true);
    expect((bg.details as any).next.map((step: any) => step.action)).toContain("logs");
    expect((bg.details as any).next).toHaveLength(3);
  });

  test("unknown target returns compact issue envelope", async () => {
    const ctx = await setup();
    const result = await pamRunFacadeService(ctx, { target: "missing", input: "x" });
    expect((result.details as any).status).toBe("issues");
    expect((result.details as any).issues[0].code).toBe("unknown-target");
    expect((result.details as any).next.map((step: any) => step.tool)).toEqual(["pam_registry_compact", "pam_registry_compact"]);
  });
});
