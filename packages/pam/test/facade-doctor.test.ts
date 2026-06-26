import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pamDoctorFacadeService } from "../src/facade/doctorFacade";
import { serviceContext } from "../src/services";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";

async function tempContext() {
  const root = await mkdtemp(join(tmpdir(), "pam-facade-doctor-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  return serviceContext(store);
}

describe("pam_doctor facade", () => {
  test("returns compact v1 readiness envelope with explicit slots", async () => {
    const ctx = await tempContext();
    const result = await pamDoctorFacadeService(ctx, { scope: "runtime", format: "json" });
    const details = result.details as any;
    expect(details.contractVersion).toBe("pam.compact.v1");
    expect(details.tool).toBe("pam_doctor");
    expect(details.action).toBe("diagnose");
    expect(details.scope).toBe("runtime");
    expect(details.counts).toHaveProperty("ok");
    expect(details.issues).toBeArray();
    expect(details.next.length).toBeLessThanOrEqual(3);
    for (const key of ["registry", "approvedAgents", "sdkDispatch", "dummySmoke", "executorMode", "policyEnforcement", "childTools", "processAxi", "sessionIndexing", "jjEvidence", "lastOrchestrationFailure"]) {
      expect(details.checks).toHaveProperty(key);
      expect(details.checks[key].status).toBeTruthy();
    }
    expect(details.checks.processAxi.status).toBe("unknown");
    expect(details.checks.processAxi.summary).toContain("not checked in this scope");
    expect(details.checks.dummySmoke.status).toBe("deferred");
    expect(result.content[0].text).toContain('"contractVersion": "pam.compact.v1"');
  });
});
