import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { pamRegistryFacadeService } from "../src/facade/registryFacade";
import { pamRunFacadeService } from "../src/facade/runFacade";
import { pamJobsFacadeService } from "../src/facade/jobsFacade";
import { pamFlowFacadeService } from "../src/facade/flowFacade";
import { pamArtifactsFacadeService } from "../src/facade/artifactsFacade";
import { pamDoctorFacadeService } from "../src/facade/doctorFacade";
import { pamCommandByName } from "../src/ui/commandMetadata";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const oldEnv: Record<string, string | undefined> = {};
for (const key of ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_DAEMON_DISABLED"] as const) oldEnv[key] = process.env[key];
beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); process.env.PAM_DAEMON_DISABLED = "1"; });
afterEach(() => { for (const [k, v] of Object.entries(oldEnv)) v === undefined ? delete process.env[k] : process.env[k] = v; });

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "pam-compact-e2e-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "compact-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "compact-agent", description: "Compact E2E", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  await writeFile(join(root, "evidence.txt"), "alpha\nbeta\ngamma\n");
  return { root, ctx: serviceContext(store) };
}

describe("compact PAM API e2e", () => {
  test("registry, run, jobs, flow, and doctor work together", async () => {
    const { root, ctx } = await setup();
    const route = await pamRegistryFacadeService(ctx, { action: "route" });
    expect(route.content[0].text).toContain("compact-agent");

    const run = await pamRunFacadeService(ctx, { target: "compact-agent", input: { task: "hello" }, inputMode: "json" });
    expect((run.details as any).contractVersion).toBe("pam.compact.v1");
    expect((run.details as any).status).toBe("succeeded");

    const bg = await pamRunFacadeService(ctx, { target: "compact-agent", input: "background", execution: "background" });
    expect((bg.details as any).backgroundId).toBeTruthy();
    expect((bg.details as any).processJobRef.kind).toBe("process-axi");
    expect((bg.details as any).logRefs.some((ref: any) => ref.kind === "processLog")).toBe(true);
    for (const action of ["show", "await", "logs", "cancel"]) expect((bg.details as any).next.map((step: any) => step.action)).toContain(action);
    const status = await pamJobsFacadeService(ctx, { action: "show", id: (bg.details as any).backgroundId, idKind: "backgroundId" });
    expect((status.details as any).contractVersion).toBe("pam.compact.v1");
    expect((status.details as any).processJobRef.id).toBe((bg.details as any).processJobRef.id);
    expect(status.content[0].text).toContain("status=");
    const logs = await pamJobsFacadeService(ctx, { action: "logs", id: (bg.details as any).backgroundId, idKind: "backgroundId" });
    expect((logs.details as any).status).toBe("ok");
    expect((logs.details as any).logRefs.some((ref: any) => ref.kind === "processLog")).toBe(true);

    const source = `export default async function run(ctx){ return await ctx.flow.call("compact-agent", { task: ctx.input.task }); }`;
    const preview = await pamFlowFacadeService(ctx, { mode: "typescript", action: "preview", spec: source });
    expect(preview.content[0].text).toContain("preview ok");
    const flowRun = await pamFlowFacadeService(ctx, { mode: "typescript", action: "run", spec: source, input: { task: "flow run" } });
    expect((flowRun.details as any).status).toBe("succeeded");
    const naturalPreview = await pamFlowFacadeService(ctx, { mode: "natural", action: "preview", spec: "run compact-agent", mockSource: source } as any);
    expect((naturalPreview.details as any).agents).toEqual(["compact-agent"]);

    for (const scope of ["all", "storage", "workflow"] as const) {
      const doctor = await pamDoctorFacadeService(ctx, { scope, format: "json" });
      expect((doctor.details as any).items.length).toBeGreaterThan(0);
      if (scope === "all") expect((doctor.details as any).checks.processAxi.status).toBe("ready");
      else expect((doctor.details as any).checks.processAxi.summary).toContain("not checked in this scope");
    }

    const read = await pamArtifactsFacadeService(ctx, { action: "read-ref", ref: { path: "evidence.txt", startLine: 2, endLine: 2 }, cwd: root });
    expect(read.content[0].text).toContain("2: beta");
    const valid = await pamArtifactsFacadeService(ctx, { action: "validate-ref", artifact: { id: "root", refs: [{ id: "line", path: "evidence.txt", startLine: 1, endLine: 1 }] }, cwd: root });
    expect((valid.details as any).payload.ok).toBe(true);
    const query = await pamArtifactsFacadeService(ctx, { action: "query-artifact", artifact: { id: "root", items: [{ id: "needle", value: 1 }] }, id: "needle" });
    expect((query.details as any).payload.found.length).toBe(1);

    expect(pamCommandByName("jobs")?.usage).toContain("show");
    expect(pamCommandByName("flow")?.usage).toContain("/pam flow");
  });
});
