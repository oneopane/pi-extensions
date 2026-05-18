import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installImprovementKit } from "../src/sdk";

describe("/fb commands", () => {
  test("records notes, lists records, and queues think prompts", async () => {
    const notifications: string[] = [];
    const sent: any[] = [];
    const commands: Record<string, any> = {};
    const pi = {
      on() {}, getCommands: () => [], getAllTools: () => [], registerTool() {},
      registerCommand: (name: string, command: any) => { commands[name] = command; },
      sendUserMessage: (...args: any[]) => sent.push(args)
    };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-command-test-"));
    installImprovementKit(pi as any, { storeDir: join(root, "store") });
    const ctx = { hasUI: true, isIdle: () => true, ui: { notify: (message: string) => notifications.push(message) } };

    await commands.fb.handler('note "hello world" --domain general --evidence text:e', ctx);
    await commands.fb.handler('list --domain general --n 5', ctx);
    commands.fb.handler('think --domain general improve capture UX', ctx);

    expect(notifications.some(m => m.includes("Recorded feedback"))).toBe(true);
    expect(notifications.some(m => m.includes("hello world"))).toBe(true);
    expect(sent[0][0]).toContain("improve capture UX");
  });

  test("records decisions and annotations", async () => {
    const commands: Record<string, any> = {};
    const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool() {}, registerCommand: (name: string, command: any) => { commands[name] = command; } };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-command-test-"));
    const kit = installImprovementKit(pi as any, { storeDir: join(root, "store") });
    const ctx = { hasUI: false };
    await commands.fb.handler('decision --topic t --decision "do it" --reason "because"', ctx);
    await commands.fb.handler('annotate --target run:abc --note "look here" --severity warn', ctx);
    const records = await kit.feedback.list({ limit: 10 });
    expect(records.map(r => r.kind).sort()).toEqual(["annotation", "decision"]);
    expect(records.find(r => r.kind === "annotation")?.target).toEqual({ type: "run", id: "abc" });
  });
});
