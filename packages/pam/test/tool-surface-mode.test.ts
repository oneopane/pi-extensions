import { describe, expect, test } from "bun:test";
import persistentAgentMesh from "../index";

function registered(surface?: string) { const old = process.env.PAM_TOOL_SURFACE; surface === undefined ? delete process.env.PAM_TOOL_SURFACE : process.env.PAM_TOOL_SURFACE = surface; const tools: string[] = []; persistentAgentMesh({ on() {}, registerTool(t: any) { tools.push(t.name); }, registerCommand() {}, registerMessageRenderer() {} } as any); old === undefined ? delete process.env.PAM_TOOL_SURFACE : process.env.PAM_TOOL_SURFACE = old; return tools; }

describe("PAM tool surface mode", () => {
  test("default registers compact facade only", () => { const tools = registered(); expect(tools).toContain("pam_run"); expect(tools).toContain("pam_artifacts"); expect(tools).not.toContain("pam_run_typed"); });
  test("compact registers facade only", () => { const tools = registered("compact"); expect(tools).toContain("pam_run"); expect(tools).toContain("pam_artifacts"); expect(tools).not.toContain("pam_run_typed"); });
  test("full registers old tools", () => { const tools = registered("full"); expect(tools).toContain("pam_run_typed"); expect(tools).not.toContain("pam_run"); });
  test("both registers both", () => { const tools = registered("both"); expect(tools).toContain("pam_run_typed"); expect(tools).toContain("pam_run"); });
});
