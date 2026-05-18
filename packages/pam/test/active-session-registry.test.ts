import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { ActiveSessionRegistry, readActiveSessionRegistry } from "../src/core/executor/activeSessionRegistry";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-active-session-registry-test-")); return new MeshStore(join(root, "store"), root); }

describe("PAM active session registry", () => {
  test("claims and releases active background and session writer", async () => {
    const store = await tempStore();
    const registry = new ActiveSessionRegistry(store);

    await registry.claim({ workerId: "worker-a", backgroundId: "bg-1", invocationId: "inv-1", sessionPath: "/tmp/session.jsonl" });
    let state = await readActiveSessionRegistry(store);
    expect(state.byBackgroundId["bg-1"]?.workerId).toBe("worker-a");
    expect(state.bySessionPath["/tmp/session.jsonl"]?.backgroundId).toBe("bg-1");

    await registry.release({ workerId: "worker-a", backgroundId: "bg-1" });
    state = await readActiveSessionRegistry(store);
    expect(state.byBackgroundId["bg-1"]).toBeUndefined();
    expect(state.bySessionPath["/tmp/session.jsonl"]).toBeUndefined();
  });

  test("enforces one live writer for a session path", async () => {
    const store = await tempStore();
    const registry = new ActiveSessionRegistry(store);
    await registry.claim({ workerId: "worker-a", backgroundId: "bg-1", invocationId: "inv-1", sessionPath: "/tmp/session.jsonl" });

    await expect(registry.claim({ workerId: "worker-b", backgroundId: "bg-2", invocationId: "inv-2", sessionPath: "/tmp/session.jsonl" })).rejects.toThrow("already has live writer");
  });
});
