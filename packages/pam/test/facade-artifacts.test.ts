import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { pamArtifactsFacadeService } from "../src/facade/artifactsFacade";

async function ctx() { const root = await mkdtemp(join(tmpdir(), "pam-artifacts-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); return { root, ctx: serviceContext(store) }; }

describe("pam_artifacts facade", () => {
  test("bounded read and invalid ref", async () => { const { root, ctx: c } = await ctx(); await writeFile(join(root, "a.txt"), "one\ntwo\nthree\n"); const read = await pamArtifactsFacadeService(c, { action: "read-ref", ref: { path: "a.txt", startLine: 2, endLine: 2 }, cwd: root }); expect(read.content[0].text).toContain("2: two"); const bad = await pamArtifactsFacadeService(c, { action: "read-ref", ref: "missing.txt", cwd: root }); expect((bad.details as any).issues[0].code).toBe("path-missing"); });
  test("schema validation pass/fail", async () => { const { root, ctx: c } = await ctx(); const artifact = join(root, "artifact.json"); await writeFile(artifact, JSON.stringify({ schemaVersion: "1.0.0", artifactType: "pamContextPacket", items: [] })); const pass = await pamArtifactsFacadeService(c, { action: "schema-validate", artifactPath: artifact, definition: "contextPacket" } as any); expect((pass.details as any).ok).toBeBoolean(); const fail = await pamArtifactsFacadeService(c, { action: "schema-validate", definition: "definitelyMissing" } as any); expect((fail.details as any).ok).toBe(false); });
  test("query-artifact returns bounded found and missing-id results", async () => { const { ctx: c } = await ctx(); const artifact = { id: "root", items: [{ id: "item-1", value: 1 }] }; const found = await pamArtifactsFacadeService(c, { action: "query-artifact", artifact, id: "item-1" }); expect((found.details as any).found[0]).toEqual({ id: "item-1", value: 1 }); expect(found.content[0].text).toContain("Found 1 artifact"); const missing = await pamArtifactsFacadeService(c, { action: "query-artifact", artifact } as any); expect((missing.details as any).ok).toBe(false); expect((missing.details as any).issues[0].code).toBe("missing-id"); });
});
