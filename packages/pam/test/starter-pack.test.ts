import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import persistentAgentMesh from "../index";
import { installStarterPackFiles, listStarterPacks, PACKAGED_SDK_IMPORT_URL } from "../src/core/registry/starterPacks";

describe("PAM starter packs", () => {
  test("lists packaged starter pack manifests", async () => {
    const result = await listStarterPacks();
    const starter = result.packs.find(pack => pack.id === "starter");
    expect(starter).toBeTruthy();
    expect(starter?.files.map(file => file.target).sort()).toEqual([
      "agents/implement-with-review.ts",
      "agents/planner.ts",
      "agents/reviewer.ts",
      "agents/scout.ts",
      "agents/worker.ts",
    ].sort());
  });

  test("lists packaged scratchpad template pack", async () => {
    const result = await listStarterPacks();
    const scratchpads = result.packs.find(pack => pack.id === "scratchpads");
    expect(scratchpads).toBeTruthy();
    expect(scratchpads?.files.map(file => file.target).sort()).toEqual([
      "scratchpads/research-implement-validate.ts",
      "scratchpads/scout-synthesize.ts",
      "scratchpads/session-history-analyst.ts",
    ].sort());
    expect(scratchpads?.files.every(file => file.kind === "scratchpad")).toBe(true);
  });

  test("installs templates with absolute SDK imports and skips collisions by default", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-starter-pack-test-"));
    const first = await installStarterPackFiles({ packId: "starter", projectRoot: root });
    expect(first.installed).toHaveLength(5);
    expect(first.skipped).toHaveLength(0);
    const scout = await readFile(join(root, ".pi", "pam", "agents", "scout.ts"), "utf8");
    expect(scout).toContain(PACKAGED_SDK_IMPORT_URL);
    expect(scout).not.toContain("__PAM_SDK_IMPORT__");

    const second = await installStarterPackFiles({ packId: "starter", projectRoot: root });
    expect(second.installed).toHaveLength(0);
    expect(second.skipped).toHaveLength(5);
    expect(second.skipped.every(file => file.reason === "target-exists")).toBe(true);

    await writeFile(join(root, ".pi", "pam", "agents", "scout.ts"), "custom scout");
    const overwrite = await installStarterPackFiles({ packId: "starter", projectRoot: root, overwrite: true });
    expect(overwrite.overwritten).toHaveLength(5);
    expect(await readFile(join(root, ".pi", "pam", "agents", "scout.ts"), "utf8")).toContain("defineAgent");
  });

  test("installs scratchpad templates under .pi/pam/scratchpads", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-scratchpad-pack-test-"));
    const first = await installStarterPackFiles({ packId: "scratchpads", projectRoot: root });
    expect(first.installed).toHaveLength(3);
    expect(first.skipped).toHaveLength(0);
    expect(first.installed.every(file => file.kind === "scratchpad")).toBe(true);
    const scout = await readFile(join(root, ".pi", "pam", "scratchpads", "scout-synthesize.ts"), "utf8");
    expect(scout).toContain("export default async function run(ctx)");
    expect(scout).toContain("ctx.defineAgent");
    expect(scout).toContain('mode: "read"');
    expect(scout).not.toContain('policy: "read-only"');
    const riv = await readFile(join(root, ".pi", "pam", "scratchpads", "research-implement-validate.ts"), "utf8");
    expect(riv).toContain('mode: "write"');
    expect(riv).toContain('mode: "verify"');

    const second = await installStarterPackFiles({ packId: "scratchpads", projectRoot: root });
    expect(second.installed).toHaveLength(0);
    expect(second.skipped).toHaveLength(3);
  });

  test("does not expose starter roles through resources_discover", async () => {
    let handler: any;
    persistentAgentMesh({
      on(event: string, fn: any) { if (event === "resources_discover") handler = fn; },
      registerTool() {},
      registerCommand() {},
      registerMessageRenderer() {},
    } as any);
    const resources = await handler({ reason: "test" }, {});
    expect(JSON.stringify(resources)).not.toContain("starter-packs");
    expect(JSON.stringify(resources)).not.toContain("implement-with-review.ts");
  });

  test("rejects unsafe manifest targets", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-starter-pack-unsafe-test-"));
    const resourcesRoot = join(root, "resources");
    const packRoot = join(resourcesRoot, "bad");
    await mkdir(packRoot, { recursive: true });
    await writeFile(join(packRoot, "manifest.json"), JSON.stringify({ id: "bad", name: "Bad", files: [{ source: "bad.ts.template", target: "../bad.ts" }] }));
    await writeFile(join(packRoot, "bad.ts.template"), "export default {};\n");
    await expect(installStarterPackFiles({ packId: "bad", projectRoot: root, resourcesRoot })).rejects.toThrow("Unsafe starter-pack target path");
  });
});
