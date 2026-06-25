import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pamRegistryFacadeService } from "../src/facade/registryFacade";
import { pamRunFacadeService } from "../src/facade/runFacade";
import { serviceContext } from "../src/services";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";

const repoRoot = resolve(import.meta.dir, "../../..");
const dummyExtension = join(repoRoot, "packages/dummy-model/index.ts");
const starterRules = join(repoRoot, "packages/pam/test/e2e-rules/starter-pack-implement-with-review.rules.json");
const oldEnv: Record<string, string | undefined> = {};
for (const key of ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PI_DUMMY_RULES", "PAM_SDK_EXTENSION_PATHS"] as const) oldEnv[key] = process.env[key];

beforeEach(() => {
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "approved by starter reviewer", approved: true });
});

afterEach(() => {
  for (const [key, value] of Object.entries(oldEnv)) value === undefined ? delete process.env[key] : process.env[key] = value;
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "pam-starter-pack-e2e-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  return { root, ctx: serviceContext(store) };
}

describe("PAM starter pack e2e", () => {
  test("installs through compact registry, reloads definitions, and runs userspace review loop", async () => {
    const { root, ctx } = await setup();
    const listed = await pamRegistryFacadeService(ctx, { action: "list-starter-packs" });
    expect((listed.details as any).starterPacks.some((pack: any) => pack.id === "starter")).toBe(true);

    const installed = await pamRegistryFacadeService(ctx, { action: "install-starter-pack", packId: "starter", projectRoot: root });
    expect((installed.details as any).contractVersion).toBe("pam.compact.v1");
    expect((installed.details as any).counts.installed).toBe(5);
    expect((installed.details as any).loadedIds.agents).toEqual(expect.arrayContaining(["scout", "planner", "worker", "reviewer", "implement-with-review"]));

    const route = await pamRegistryFacadeService(ctx, { action: "route" });
    expect(route.content[0].text).toContain("worker");
    expect(route.content[0].text).toContain("implement-with-review");

    const run = await pamRunFacadeService(ctx, { target: "implement-with-review", input: { task: "create a tiny change", maxIterations: 2 }, inputMode: "json" });
    const details = run.details as any;
    expect(details.status).toBe("succeeded");
    expect(details.finalOutputPreview).toContain("approved");
    expect(details.finalOutputPreview).toContain("iterations");
  });

  test("runs userspace review loop through real dummy SDK rules", async () => {
    delete process.env.PAM_FAKE_SDK_DISPATCH;
    delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_SDK_EXTENSION_PATHS = dummyExtension;
    process.env.PI_DUMMY_RULES = starterRules;
    const { root, ctx } = await setup();
    await pamRegistryFacadeService(ctx, { action: "install-starter-pack", packId: "starter", projectRoot: root });

    const run = await pamRunFacadeService(ctx, { target: "implement-with-review", input: { task: "create a tiny change", maxIterations: 2, model: "dummy/rulebot" }, inputMode: "json" });
    const details = run.details as any;
    expect(details.status).toBe("succeeded");
    expect(details.finalOutputPreview).toContain("approved starter implementation");
  });
});
