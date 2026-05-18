import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installImprovementKit } from "../src/sdk";

describe("feedback_record tool", () => {
  test("registers tool and records feedback", async () => {
    const tools: Record<string, any> = {};
    const commands: Record<string, any> = {};
    const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool: (tool: any) => { tools[tool.name] = tool; }, registerCommand: (name: string, command: any) => { commands[name] = command; } };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-tool-test-"));
    installImprovementKit(pi as any, { storeDir: join(root, "store") });
    expect(tools.feedback_record).toBeTruthy();
    expect(commands.fb).toBeTruthy();
    const result = await tools.feedback_record.execute("tc", { domain: "general", text: "remember this", reason: "useful", evidence: ["text:e"] });
    expect(result.details.feedbackId).toMatch(/^fb-/);
    expect(result.content[0].text).toContain("Recorded feedback");
  });
});
