import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { agentDoctor, registryDoctor } from "../src/doctor";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function setup() { const root = await mkdtemp(join(tmpdir(), "pam-doctor-registry-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); const dir = join(root, ".pi", "pam", "agents"); await mkdir(dir, { recursive: true }); const sourcePath = join(dir, "doctor-agent.ts"); await writeFile(sourcePath, `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "doctor-agent", description: "Doctor", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("x"), task: ctx => ctx.input.task });`); await reloadRegistry(store, { cwd: root }); return { ctx: serviceContext(store), store, sourcePath }; }

describe("registry and agent doctor", () => {
  test("healthy fixture reports registry and agent ok items", async () => { const { ctx } = await setup(); expect((await registryDoctor(ctx)).some(i => i.id === "registry.reload" && i.severity === "ok")).toBe(true); expect((await agentDoctor(ctx)).some(i => i.id === "agent.doctor-agent.schema" && i.severity === "ok")).toBe(true); });
  test("missing/bad source path is reported", async () => { const { ctx, store } = await setup(); await store.update("break-source", s => { s.typedRegistry.agents["doctor-agent"]!.sourcePath = "/definitely/missing.ts"; }); const items = await agentDoctor(ctx); expect(items.some(i => i.id === "agent.doctor-agent.source" && i.severity === "error")).toBe(true); });
});
