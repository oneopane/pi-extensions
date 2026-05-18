import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, now } from "../src/store";
import { serviceContext } from "../src/services/context";
import { resolveResumableSessionForRef } from "../src/services/resume";
import { MeshStoreExecutionLog, DurableSessionContextService } from "../src/kernel";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-resume-ref-test-")); const store = new MeshStore(join(root, "store"), root); await store.init(); return store; }

describe("resume ref resolution", () => {
  test("resolves terminal invocation sessions and refuses active invocation steering", async () => {
    const store = await tempStore();
    const at = now();
    await store.update("seed.resume.invocation", state => { state.invocations ??= {}; state.invocations["inv-done"] = { invocationId: "inv-done", runId: "run-resume", targetAgentId: "agent-resume", status: "succeeded", createdAt: at, updatedAt: at, completedAt: at, session: { sessionId: "s", sessionPath: "/tmp/session.jsonl", bindingStatus: "sdk-bound", interactable: true } }; state.invocations!["inv-active"] = { ...state.invocations!["inv-done"], invocationId: "inv-active", status: "running", completedAt: undefined }; });
    const ctx = serviceContext(store);
    expect((await resolveResumableSessionForRef(ctx, { type: "invocation", id: "inv-done" })).sessionPath).toBe("/tmp/session.jsonl");
    expect((await resolveResumableSessionForRef(ctx, { type: "invocation", id: "inv-active" })).reason).toContain("active steering");
  });

  test("resolves terminal ProgramRun child session binding", async () => {
    const store = await tempStore();
    const log = new MeshStoreExecutionLog(store);
    await log.append("pam.program_run.started", { programRunId: "pr-resume", programId: "std.test" }, { eventId: "pr-start", causality: { programRunId: "pr-resume" } });
    await new DurableSessionContextService(log).selectAgentSession("pr-resume", { bindingId: "binding-resume", agentId: "agent-resume", mode: "fresh", sessionId: "sess", sessionPath: "/tmp/pr-session.jsonl" });
    await log.append("pam.program_run.completed", { programRunId: "pr-resume", output: { status: "succeeded" } }, { eventId: "pr-complete", causality: { programRunId: "pr-resume" } });
    const resolution = await resolveResumableSessionForRef(serviceContext(store), { type: "programRun", id: "pr-resume" });
    expect(resolution.binding?.bindingId).toBe("binding-resume");
    expect(resolution.sessionPath).toBe("/tmp/pr-session.jsonl");
  });
});
