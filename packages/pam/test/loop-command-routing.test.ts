import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStoreExecutionLog } from "../src/kernel";
import { getPamStore } from "../src/registerSupport";
import { registerUi } from "../src/registerUi";

async function seedLoop(store: ReturnType<typeof getPamStore>) {
  await store.init();
  const log = new MeshStoreExecutionLog(store);
  await log.append("pam.program_run.started", { programRunId: "loop-command-run", programId: "std.loop" }, { eventId: "cmd-loop-program", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "loop-command-run" } });
  await log.append("pam.flow.node_started", { programRunId: "loop-command-run", nodeRunId: "loop-command-node", nodeId: "loop:0", nodeType: "loop.iteration" }, { eventId: "cmd-loop-node", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "loop-command-run", nodeRunId: "loop-command-node" } });
  await log.append("pam.loop.iteration_started", { programRunId: "loop-command-run", nodeRunId: "loop-command-node", nodeId: "loop:0", iteration: 0, maxIterations: 2 }, { eventId: "cmd-loop-start", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "loop-command-run", nodeRunId: "loop-command-node" } });
  await log.append("pam.loop.iteration_completed", { programRunId: "loop-command-run", nodeRunId: "loop-command-node", nodeId: "loop:0", iteration: 0, status: "succeeded", loopKind: "pamLoop", summary: "command route" }, { eventId: "cmd-loop-complete", timestamp: "2026-01-01T00:00:03.000Z", causality: { programRunId: "loop-command-run", nodeRunId: "loop-command-node" } });
}

describe("/pam loop command routing", () => {
  test("routes loop list and direct watcher through registered commands", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-loop-command-test-"));
    const previous = process.env.PAM_STORE_DIR;
    const previousBackend = process.env.PAM_STORE_BACKEND;
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_STORE_BACKEND = "json";
    try {
      const store = getPamStore(process.env.PAM_STORE_DIR, process.cwd());
      await seedLoop(store);
      const commands: Record<string, any> = {};
      registerUi({ registerCommand: (name: string, command: any) => { commands[name] = command; }, on() {}, sendMessage() {} } as any);
      const notices: Array<{ message: string; level: string }> = [];
      const ctx = { hasUI: true, ui: { notify: (message: string, level: string) => notices.push({ message, level }), setStatus() {} } };

      await commands.pam.handler("loop list", ctx);
      expect(notices.at(-1)?.message).toContain("programRun:loop-command-run");
      expect(notices.at(-1)?.message).toContain("command route");

      await commands.pam.handler("loop watch programRun:loop-command-run", ctx);
      expect(notices.at(-1)?.message).toContain("PAM Loop loop-command-run");
      expect(notices.at(-1)?.message).toContain("/pam loop watch programRun:loop-command-run");

      await commands["pam:loop"].handler("list", ctx);
      expect(notices.at(-1)?.message).toContain("programRun:loop-command-run");
    } finally {
      if (previous === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previous;
      if (previousBackend === undefined) delete process.env.PAM_STORE_BACKEND;
      else process.env.PAM_STORE_BACKEND = previousBackend;
    }
  });
});
