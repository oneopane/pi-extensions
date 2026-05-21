import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { formatPamDoctorReport, runPamDoctor } from "../src/doctor";
import { pamDoctorFacadeService } from "../src/facade/doctorFacade";

async function ctx() { const root = await mkdtemp(join(tmpdir(), "pam-doctor-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); return serviceContext(store); }

describe("doctor framework", () => {
  test("rejects unknown scope", async () => {
    await expect(runPamDoctor(await ctx(), "nope" as any)).rejects.toThrow("Unknown PAM doctor scope");
  });
  test("all scope aggregates and formats severity", async () => {
    const report = await runPamDoctor(await ctx(), "all");
    expect(report.items.length).toBeGreaterThan(1);
    expect(["ok", "info", "warning", "error"]).toContain(report.severity);
    expect(formatPamDoctorReport(report)).toContain("PAM doctor all:");
  });
  test("storage scope is ok for initialized store", async () => {
    const report = await runPamDoctor(await ctx(), "storage");
    expect(report.severity).toBe("ok");
  });
  test("all planned scopes return concrete non-placeholder items", async () => {
    const c = await ctx();
    for (const scope of ["registry", "agent", "workflow", "policy", "storage", "runtime", "daemon", "sessions", "artifacts", "audit", "ui"] as const) {
      const report = await runPamDoctor(c, scope);
      expect(report.items.length).toBeGreaterThan(0);
      expect(report.items.every(item => item.id && item.title && item.detail)).toBe(true);
      expect(report.items.some(item => item.detail.includes("will be added in later doctor steps"))).toBe(false);
    }
  });
  test("facade honors planned scopes and output formats", async () => {
    const c = await ctx();
    const agent = await pamDoctorFacadeService(c, { scope: "agent", format: "summary" });
    expect(agent.content[0].text).toContain("PAM doctor agent:");
    const workflow = await pamDoctorFacadeService(c, { scope: "workflow", format: "json", fix: "safe" });
    expect(workflow.content[0].text.trim().startsWith("{")).toBe(true);
    expect((workflow.details as any).scope).toBe("workflow");
    expect((workflow.details as any).fix).toBe("safe");
    await expect(pamDoctorFacadeService(c, { scope: "unknown" as any })).rejects.toThrow("Unknown PAM doctor scope");
  });
});
