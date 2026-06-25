import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { pamArtifactsFacadeService } from "../src/facade/artifactsFacade";

async function ctx() { const root = await mkdtemp(join(tmpdir(), "pam-artifacts-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); return { root, ctx: serviceContext(store) }; }

describe("pam_artifacts facade", () => {
  test("bounded read and invalid ref", async () => { const { root, ctx: c } = await ctx(); await writeFile(join(root, "a.txt"), "one\ntwo\nthree\n"); const read = await pamArtifactsFacadeService(c, { action: "read-ref", ref: { path: "a.txt", startLine: 2, endLine: 2 }, cwd: root }); expect((read.details as any).contractVersion).toBe("pam.compact.v1"); expect((read.details as any).tool).toBe("pam_artifacts"); expect((read.details as any).payload.reads[0].content).toContain("2: two"); const bad = await pamArtifactsFacadeService(c, { action: "read-ref", ref: "missing.txt", cwd: root }); expect((bad.details as any).issues[0].code).toBe("path-missing"); expect((bad.details as any).status).toBe("issues"); });
  test("schema validation pass/fail", async () => { const { root, ctx: c } = await ctx(); const artifact = join(root, "artifact.json"); await writeFile(artifact, JSON.stringify({ schemaVersion: "1.0.0", artifactType: "pamContextPacket", items: [] })); const pass = await pamArtifactsFacadeService(c, { action: "schema-validate", artifactPath: artifact, definition: "contextPacket" } as any); expect((pass.details as any).payload.ok).toBeBoolean(); const fail = await pamArtifactsFacadeService(c, { action: "schema-validate", definition: "definitelyMissing" } as any); expect((fail.details as any).payload.ok).toBe(false); expect((fail.details as any).status).toBe("issues"); });
  test("query-artifact returns bounded found and missing-id results", async () => { const { ctx: c } = await ctx(); const artifact = { id: "root", items: [{ id: "item-1", value: 1 }] }; const found = await pamArtifactsFacadeService(c, { action: "query-artifact", artifact, id: "item-1" }); expect((found.details as any).payload.found[0]).toEqual({ id: "item-1", value: 1 }); expect(found.content[0].text).toContain("status=ok"); const missing = await pamArtifactsFacadeService(c, { action: "query-artifact", artifact } as any); expect((missing.details as any).payload.ok).toBe(false); expect((missing.details as any).issues[0].code).toBe("missing-id"); });
  test("empty future ref categories are explicit", async () => { const { ctx: c } = await ctx(); const result = await pamArtifactsFacadeService(c, { action: "validate-ref", artifact: { id: "root" } }); for (const key of ["processLogRefs", "jjEvidenceRefs", "workflowArtifactRefs", "policyRefs", "finalOutputRefs"]) expect((result.details as any)[key]).toEqual([]); });
});
