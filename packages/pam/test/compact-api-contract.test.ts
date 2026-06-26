import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { registerFacadeTools } from "../src/facade/registerFacadeTools";
import { PAM_COMPACT_CONTRACT_VERSION } from "../src/facade/contracts";
import { PamArtifactsParams, PamDoctorParams, PamJobsParams, PamRegistryParams, PamScratchpadParams } from "../src/facade/schemas";

function constValues(schema: any): string[] {
  const variants = schema?.anyOf ?? schema?.oneOf ?? [];
  return variants.map((item: any) => item.const).filter((value: unknown): value is string => typeof value === "string").sort();
}

describe("compact API contract", () => {
  test("registers the planned compact facade tool names", () => {
    const tools: string[] = [];
    registerFacadeTools({ registerTool(tool: any) { tools.push(tool.name); } } as any);
    for (const name of ["pam_run", "pam_jobs", "pam_scratchpad", "pam_flow", "pam_registry_compact", "pam_doctor", "pam_artifacts"]) {
      expect(tools).toContain(name);
    }
  });

  test("pam_doctor schema exposes the planned public contract", () => {
    expect(constValues((PamDoctorParams as any).properties.scope)).toEqual([
      "agent", "all", "artifacts", "audit", "daemon", "policy", "registry", "runtime", "sessions", "storage", "ui", "workflow"
    ].sort());
    expect(Object.keys((PamDoctorParams as any).properties).sort()).toEqual(["fix", "format", "id", "scope"].sort());
    expect(constValues((PamDoctorParams as any).properties.fix)).toEqual(["none", "safe"]);
    expect(constValues((PamDoctorParams as any).properties.format)).toEqual(["detailed", "json", "summary"]);
  });

  test("compact v1 constants and action schemas are frozen", () => {
    expect(PAM_COMPACT_CONTRACT_VERSION).toBe("pam.compact.v1");
    expect(constValues((PamScratchpadParams as any).properties.action)).toEqual(["preview", "run"]);
    expect(constValues((PamJobsParams as any).properties.action)).toEqual([
      "await", "cancel", "list", "logs", "reconcile", "show"
    ].sort());
    expect(constValues((PamArtifactsParams as any).properties.action)).toEqual([
      "audit", "query-artifact", "read-ref", "run-evidence", "schema-validate", "session-excerpt", "session-search", "validate-ref"
    ].sort());
    expect(constValues((PamRegistryParams as any).properties.action)).toEqual([
      "install-starter-pack", "list", "list-starter-packs", "reload", "route", "show", "validate"
    ].sort());
  });

  test("granular tool guidance points to compact replacements", async () => {
    const core = await readFile(join(import.meta.dir, "..", "src", "registerCoreTools.ts"), "utf8");
    const ops = await readFile(join(import.meta.dir, "..", "src", "registerOpsTools.ts"), "utf8");
    const skill = await readFile(join(import.meta.dir, "..", "resources", "skills", "pam-orchestration", "SKILL.md"), "utf8");
    expect(core).toContain("prefer compact pam_flow");
    expect(core).toContain("prefer compact pam_jobs");
    expect(core).toContain("Advanced queue-control tool");
    expect(ops).toContain("prefer compact pam_artifacts action=query-artifact");
    expect(ops).toContain("prefer compact pam_artifacts action=session-search");
    expect(skill).toContain("Prefer the compact PAM tools for normal work");
  });
});
