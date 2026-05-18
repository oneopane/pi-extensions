import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import persistentAgentMesh from "../index";

describe("PAM resources_discover", () => {
  test("contributes orchestration skill and prompt templates", async () => {
    let handler: any;
    const pi: any = {
      on(event: string, fn: any) { if (event === "resources_discover") handler = fn; },
      registerTool() {},
      registerCommand() {},
      registerMessageRenderer() {}
    };

    persistentAgentMesh(pi);
    expect(handler).toBeFunction();
    const resources = await handler({ reason: "startup", cwd: process.cwd() }, {});
    expect(resources.skillPaths).toHaveLength(1);
    expect(resources.skillPaths[0]).toEndWith("resources/skills/pam-orchestration/SKILL.md");
    expect(resources.promptPaths.map((path: string) => path.split("/").pop()).sort()).toEqual(["pam-debug.md", "pam-design-agent.md", "pam-run.md"]);

    const skill = await readFile(resources.skillPaths[0], "utf8");
    expect(skill).toContain("name: pam-orchestration");
    expect(skill).toContain("pam_run_typed");
    for (const promptPath of resources.promptPaths) {
      const prompt = await readFile(promptPath, "utf8");
      expect(prompt).toContain("description:");
      expect(prompt).toContain("PAM");
    }
  });
});
