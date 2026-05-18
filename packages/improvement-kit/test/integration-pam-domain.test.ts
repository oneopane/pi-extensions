import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerPamImprovementKitDomain } from "../../pam/src/integrations/improvementKit";

describe("PAM Improvement Kit domain adapter", () => {
  test("registers only the pam domain without generic kit surfaces", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-pam-domain-test-"));
    const oldStore = process.env.IMPROVEMENT_KIT_STORE_DIR;
    process.env.IMPROVEMENT_KIT_STORE_DIR = join(root, "store");
    try {
      const tools: Record<string, any> = {};
      const commands: Record<string, any> = {};
      const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool: (tool: any) => { tools[tool.name] = tool; }, registerCommand: (name: string, command: any) => { commands[name] = command; } };
      const kit = registerPamImprovementKitDomain(pi as any);
      const domain = kit.domains.get("pam");
      expect(domain?.displayName).toBe("Persistent Agent Mesh");
      expect(domain?.targetTypes.map(t => t.type)).toContain("run");
      expect(domain?.categories.map(c => c.id)).toContain("iteration-control");
      expect(tools.feedback_record).toBeUndefined();
      expect(commands.fb).toBeUndefined();
      expect(commands.form).toBeUndefined();
    } finally {
      if (oldStore === undefined) delete process.env.IMPROVEMENT_KIT_STORE_DIR;
      else process.env.IMPROVEMENT_KIT_STORE_DIR = oldStore;
    }
  });
});
