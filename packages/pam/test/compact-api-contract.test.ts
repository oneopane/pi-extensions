import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { registerFacadeTools } from "../src/facade/registerFacadeTools";
import { PAM_COMPACT_CONTRACT_VERSION } from "../src/facade/contracts";
import { PamArtifactsParams, PamDoctorParams, PamFlowParams, PamJobsParams, PamRegistryParams, PamScratchpadParams } from "../src/facade/schemas";

function constValues(schema: any): string[] {
  const variants = schema?.anyOf ?? schema?.oneOf ?? [];
  return variants.map((item: any) => item.const).filter((value: unknown): value is string => typeof value === "string").sort();
}

function actionValues(schema: any): string[] {
  const variants = schema?.anyOf ?? schema?.oneOf ?? [];
  return variants.map((item: any) => item.properties?.action?.const).filter((value: unknown): value is string => typeof value === "string").sort();
}

function variantForAction(schema: any, action: string): any {
  const variants = schema?.anyOf ?? schema?.oneOf ?? [];
  return variants.find((item: any) => item.properties?.action?.const === action);
}

function requiredForAction(schema: any, action: string): string[] {
  return variantForAction(schema, action)?.required ?? [];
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
    expect(actionValues(PamScratchpadParams)).toEqual(["preview", "run", "show"]);
    expect(variantForAction(PamScratchpadParams, "preview")?.properties.sourcePath).toBeTruthy();
    expect(variantForAction(PamScratchpadParams, "run")?.properties.sourcePath).toBeTruthy();
    expect(actionValues(PamFlowParams)).toEqual(["draft", "preview", "run"]);
    expect(actionValues(PamJobsParams)).toEqual([
      "await", "cancel", "list", "logs", "reconcile", "show"
    ].sort());
    expect(actionValues(PamArtifactsParams)).toEqual([
      "audit", "query-artifact", "read-ref", "read-ref", "run-evidence", "run-evidence", "run-evidence", "run-evidence", "run-evidence", "schema-validate", "session-excerpt", "session-search", "validate-ref", "validate-ref", "validate-ref"
    ].sort());
    expect(actionValues(PamRegistryParams)).toEqual([
      "install-starter-pack", "list", "list-starter-packs", "reload", "route", "show", "validate"
    ].sort());
  });

  test("action-specific compact schemas require fields for side-effecting or target-specific actions", () => {
    expect(requiredForAction(PamScratchpadParams, "show")).toEqual(expect.arrayContaining(["action", "programRunId"]));
    expect(requiredForAction(PamJobsParams, "list")).toEqual(["action"]);
    expect(requiredForAction(PamJobsParams, "show")).toContain("id");
    expect(requiredForAction(PamJobsParams, "await")).toContain("id");
    expect(requiredForAction(PamRegistryParams, "show")).toContain("id");
    expect(requiredForAction(PamRegistryParams, "validate")).toContain("sourcePath");
    expect(requiredForAction(PamArtifactsParams, "query-artifact")).toEqual(expect.arrayContaining(["action", "artifact", "id"]));
    expect(requiredForAction(PamArtifactsParams, "session-excerpt")).toEqual(expect.arrayContaining(["action", "path", "aroundLine"]));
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
