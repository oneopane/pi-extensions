import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPiSessionIndexStore } from "@oneopane/shared/pi/session-index";
import { dispatchTaskWithSdk } from "../src/sdkDispatch";
import type { AgentRecord, MeshTask } from "../src/types";

const oldEnv: Record<string, string | undefined> = {};
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PI_SESSION_INDEX_DIR"] as const;

beforeEach(() => {
  for (const key of envKeys) oldEnv[key] = process.env[key];
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
});

afterEach(() => {
  for (const key of envKeys) {
    if (oldEnv[key] === undefined) delete process.env[key];
    else process.env[key] = oldEnv[key];
  }
});

async function writePiSession(file: string, cwd: string): Promise<void> {
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, `${JSON.stringify({ type: "session", version: 3, id: "sess-pam-index", timestamp: "2026-01-01T00:00:00.000Z", cwd })}\n`);
}

describe("PAM Pi session index integration", () => {
  test("SDK dispatch registers an opened session and surfaces index metadata", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pam-pi-session-index-test-"));
    try {
      const indexDir = join(dir, "index");
      process.env.PI_SESSION_INDEX_DIR = indexDir;
      const sessionPath = join(dir, "sessions", "opened.jsonl");
      await writePiSession(sessionPath, dir);

      const task: MeshTask = { taskId: "task-index", runId: "run-index", agentId: "agent-index", prompt: "index me", status: "queued", depth: 0, remainingDepth: 1, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
      const agent: AgentRecord = { agentId: "agent-index", role: "worker", status: "enabled", session: { sessionId: "sess-pam-index", sessionPath, sessionRoot: join(dir, "sessions"), bindingStatus: "sdk-bound", interactable: true }, cwd: dir, maxDepth: 1, remainingDepth: 1, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

      const result = await dispatchTaskWithSdk({ task, agent, prompt: task.prompt, invocationId: "invocation-index", attempt: 1 });

      expect(result.sessionIndex).toMatchObject({ sessionId: "sess-pam-index", namespace: "pam", ownerId: "agent-index", labels: { runId: "run-index", taskId: "task-index", agentId: "agent-index", invocationId: "invocation-index" } });
      expect(result.activities?.some((activity: any) => activity?.type === "pam.pi_session_index.registered")).toBe(true);

      const indexed = await createPiSessionIndexStore({ indexDir }).resolve("sess-pam-index");
      expect(indexed).toMatchObject({ namespace: "pam", ownerKind: "agent", ownerId: "agent-index", purpose: "worker" });
      expect(indexed?.links?.some(link => link.target === "pam:invocation:invocation-index")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
