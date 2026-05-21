import { describe, expect, test } from "bun:test";
import { pamToolResultRenderer } from "../src/ui/renderers";
import { pamToolProfile } from "../src/ui/pamToolBoxProfiles";

const theme = { fg: (_n: string, s: string) => s, bold: (s: string) => s } as any;

describe("compact facade renderers", () => {
  test("compact tools have sensible families and render dedicated summaries", () => {
    const samples: Array<[string, string, any, string[]]> = [
      ["pam_run", "agent", { status: "succeeded", target: "agent-a", runId: "run-1", invocationId: "inv-1" }, ["status=succeeded", "target=agent-a", "run=run-1"]],
      ["pam_flow", "agent", { status: "succeeded", sourceHash: "abcdef1234567890", agents: ["agent-a"], flowShape: ["call"] }, ["status=succeeded", "agents=agent-a", "source=abcdef123456"]],
      ["pam_jobs", "bg", { status: "running", id: "bg-1", jobs: [{ id: "bg-1" }] }, ["status=running", "id=bg-1", "jobs=1"]],
      ["pam_doctor", "status", { scope: "all", severity: "warning", counts: { ok: 1, info: 2, warning: 1, error: 0 } }, ["severity=warning", "warnings=1"]],
      ["pam_artifacts", "artifact", { ok: true, id: "item-1", found: [{ id: "item-1" }], issues: [] }, ["status=ok", "found=1", "id=item-1"]]
    ];
    for (const [name, family, details, expected] of samples) {
      expect(pamToolProfile({ name }).family).toBe(family as any);
      const collapsed = pamToolResultRenderer({ content: [{ type: "text", text: `${name} ok` }], details }, { profile: pamToolProfile({ name }) }, theme).render(200).join("\n");
      for (const text of expected) expect(collapsed).toContain(text);
      const expanded = pamToolResultRenderer({ content: [{ type: "text", text: `${name} ok` }], details }, { expanded: true, profile: pamToolProfile({ name }) }, theme).render(240).join("\n");
      expect(expanded).toContain("Summary:");
      expect(expanded).toContain("Output:");
    }
  });
});
