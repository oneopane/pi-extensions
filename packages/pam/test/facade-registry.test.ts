import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pamRegistryFacadeService } from "../src/facade/registryFacade";
import { serviceContext } from "../src/services";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function setup() {
  const root = await mkdtemp(join(tmpdir(), "pam-facade-registry-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  const sourcePath = join(dir, "registry-agent.ts");
  await writeFile(sourcePath, `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "registry-agent", description: "Registry facade test", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("Registry"), task: ctx => ctx.input.task });`);
  return { ctx: serviceContext(store), root, sourcePath };
}

describe("pam_registry compact facade", () => {
  test("reloads, routes, lists, shows, and validates definitions", async () => {
    const { ctx, root, sourcePath } = await setup();
    const emptyRoute = await pamRegistryFacadeService(ctx, { action: "route" });
    expect(emptyRoute.content[0].text).toContain("No typed PAM agent definitions.");
    const reload = await pamRegistryFacadeService(ctx, { action: "reload", cwd: root });
    expect(reload.content[0].text).toContain("agents=1");
    const route = await pamRegistryFacadeService(ctx, { action: "route" });
    expect(route.content[0].text).toContain("registry-agent");
    const list = await pamRegistryFacadeService(ctx, { action: "list", kind: "agent" });
    expect(list.content[0].text).toContain("registry-agent");
    const show = await pamRegistryFacadeService(ctx, { action: "show", kind: "agent", id: "registry-agent" });
    expect((show.details as any).contractVersion).toBe("pam.compact.v1");
    expect((show.details as any).tool).toBe("pam_registry_compact");
    expect((show.details as any).issues).toEqual([]);
    expect((show.details as any).next.length).toBeLessThanOrEqual(3);
    expect(show.content[0].text.length).toBeLessThan(2000);
    expect((show.details as any).item.id).toBe("registry-agent");
    const validate = await pamRegistryFacadeService(ctx, { action: "validate", sourcePath });
    expect(validate.details).toBeTruthy();
    const missing = await pamRegistryFacadeService(ctx, { action: "show", kind: "agent", id: "missing" });
    expect((missing.details as any).status).toBe("issues");
    expect((missing.details as any).issues[0].code).toBe("unknown-definition");
  });

  test("lists and installs optional starter packs", async () => {
    const { ctx, root } = await setup();
    const listed = await pamRegistryFacadeService(ctx, { action: "list-starter-packs" });
    expect((listed.details as any).tool).toBe("pam_registry_compact");
    expect((listed.details as any).kind).toBe("starter-pack");
    expect((listed.details as any).starterPacks.some((pack: any) => pack.id === "starter")).toBe(true);

    const installed = await pamRegistryFacadeService(ctx, { action: "install-starter-pack", packId: "starter", projectRoot: root });
    expect((installed.details as any).counts.installed).toBe(5);
    expect((installed.details as any).loadedIds.agents).toEqual(expect.arrayContaining(["scout", "planner", "worker", "reviewer", "implement-with-review"]));
    const worker = await readFile(join(root, ".pi", "pam", "agents", "worker.ts"), "utf8");
    expect(worker).toContain("file://");

    const skipped = await pamRegistryFacadeService(ctx, { action: "install-starter-pack", packId: "starter", projectRoot: root });
    expect((skipped.details as any).counts.skipped).toBe(5);
  });
});
