import { describe, expect, test } from "bun:test";
import { pamToolResultRenderer } from "../src/ui/renderers";
import { pamToolProfile } from "../src/ui/pamToolBoxProfiles";

const theme = { fg: (_n: string, s: string) => s, bold: (s: string) => s } as any;

describe("compact facade renderers", () => {
  test("compact tools have sensible families and render dedicated summaries", () => {
    const samples: Array<[string, string, any, string[]]> = [
      ["pam_run", "agent", { status: "succeeded", target: "agent-a", runId: "run-1", invocationId: "inv-1" }, ["status=succeeded", "target=agent-a", "run=run-1"]],
      ["pam_flow", "agent", { status: "succeeded", sourceHash: "abcdef1234567890", agents: ["agent-a"], flowShape: ["call"] }, ["status=succeeded", "agents=agent-a", "source=abcdef123456"]],
      ["pam_scratchpad", "agent", { action: "run", status: "succeeded", sourceHash: "abcdef1234567890", programRunId: "flow-1", phases: [{ title: "Research" }], childInvocationRefs: [{ agentId: "scout", status: "succeeded", runId: "run-1" }], inlineAgentRefs: [{ localId: "scout", agentId: "pam-scratchpad-inline-abc-scout", policy: "read-only" }], finalOutputPreview: "{ ok: true }" }, ["status=succeeded", "action=run", "programRun=flow-1", "children=1", "source=abcdef123456"]],
      ["pam_jobs", "bg", { status: "ok", action: "show", lifecycleStatus: "running", backgroundId: "bg-1", jobs: [{ id: "bg-1" }] }, ["status=ok", "action=show", "id=bg-1", "jobs=1"]],
      ["pam_doctor", "status", { scope: "all", severity: "warning", counts: { ok: 1, info: 2, warning: 1, error: 0 } }, ["severity=warning", "warnings=1"]],
      ["pam_artifacts", "artifact", { status: "ok", action: "query-artifact", payload: { id: "item-1", found: [{ id: "item-1" }] }, issues: [], artifactRefs: [] }, ["status=ok", "found=1", "id=item-1"]],
      ["pam_registry_compact", "registry", { status: "ok", action: "list", kind: "agent", agents: [{ id: "agent-a" }], counts: { agents: 1 } }, ["status=ok", "action=list", "kind=agent", "items=1"]]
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
