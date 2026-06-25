import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDoctorChecks } from "../src/doctor/readiness";
import { daemonDoctor, runtimeDoctor } from "../src/doctor";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";

describe("doctor readiness", () => {
  test("unchecked slots say not checked in this scope", () => {
    const checks = buildDoctorChecks([{ id: "runtime.snapshot", severity: "ok", title: "Runtime", detail: "ok" }]);
    expect(checks.registry.status).toBe("unknown");
    expect(checks.registry.summary).toContain("not checked in this scope");
    expect(checks.processAxi.summary).toContain("not checked in this scope");
    expect(checks.dummySmoke.summary).toContain("not checked in this scope");
    expect(checks.jjEvidence.status).toBe("deferred");
  });

  test("runtime and daemon doctors provide evidence-backed readiness items", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-doctor-readiness-test-"));
    const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await store.init();
    const ctx = serviceContext(store);

    const runtimeItems = await runtimeDoctor(ctx);
    const runtimeChecks = buildDoctorChecks(runtimeItems);
    expect(runtimeChecks.dummySmoke.status).toBe("deferred");
    expect(runtimeChecks.processAxi.summary).toContain("not checked in this scope");

    const repo = new RuntimeRepo(store);
    await repo.createBackgroundInvocation({
      backgroundId: "background-readiness",
      invocationId: "invocation-readiness",
      runId: "run-readiness",
      taskId: "task-readiness",
      agentId: "agent-readiness",
      status: "running",
      session: { sessionId: "session-readiness", bindingStatus: "sdk-created", interactable: true },
      processJobRef: { kind: "process-axi", jobId: "job-readiness", stateDir: join(root, "state"), logPath: join(root, "state", "job.log"), state: "running" },
    });
    const daemonItems = await daemonDoctor(ctx);
    const daemonChecks = buildDoctorChecks(daemonItems);
    expect(daemonChecks.processAxi.status).toBe("ready");
    expect(daemonChecks.processAxi.summary).toContain("process-axi refs");
  });
});
