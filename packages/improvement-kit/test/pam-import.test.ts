import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPamFeedback } from "@oneopane/shared/storage";
import { ImprovementKitStore } from "@oneopane/shared/storage";

describe("PAM legacy importer", () => {
  test("imports legacy JSONL logs and state idempotently", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-pam-import-test-"));
    const pamRoot = join(root, "pam");
    const logDir = join(pamRoot, "docs", "plans", "persistent-agent-mesh-audit-learning", "logs");
    await mkdir(logDir, { recursive: true });
    await writeFile(join(logDir, "self-improvement.jsonl"), `${JSON.stringify({ type: "note", id: "n1", createdAt: "2026-05-17T00:00:00.000Z", topic: "t", note: "remember" })}\n${JSON.stringify({ type: "decision", id: "d1", topic: "arch", decision: "choose", reason: "why" })}\n`);
    await writeFile(join(logDir, "protocol-design.jsonl"), `${JSON.stringify({ id: "p1", type: "iteration-control", reason: "pace", workerIterations: 1 })}\n`);
    await writeFile(join(logDir, "session-search.jsonl"), `${JSON.stringify({ id: "s1", createdAt: "2026-05-17T00:00:00.000Z", query: "alpha", results: [] })}\n`);
    const statePath = join(root, "pam-state.json");
    await writeFile(statePath, JSON.stringify({
      annotations: { a1: { annotationId: "a1", severity: "warn", note: "fix it", runId: "run-1", labels: ["x"], createdAt: "2026-05-17T00:00:00.000Z" } },
      learningCandidates: { c1: { candidateId: "c1", dedupeKey: "k", status: "queued", owner: "pam", priority: 10, frequency: 1, severity: "warn", createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z", evidence: ["file:a.ts"], proposal: { targetType: "runbook", summary: "do better", safeMode: "proposal-only", mutationAllowedBeforeApproval: false } } },
      learningProposals: { lp1: { artifactId: "lp1", proposalId: "lp1", candidateId: "c1", lifecycle: "proposed", reviewerGate: { required: true, status: "pending", evidence: [] }, proposedChange: { targetType: "runbook", summary: "do better", mutationPolicy: "no-mutation-before-approval" }, verification: { status: "pending", commands: [] }, rollback: { required: true, pointer: "git:x", status: "pending" }, supersedes: [], supersededBy: [] } }
    }));
    const storeDir = join(root, "kit-store");

    const first = await importPamFeedback({ pamRoot, storeDir, pamStorePath: statePath });
    const second = await importPamFeedback({ pamRoot, storeDir, pamStorePath: statePath });
    const store = new ImprovementKitStore(storeDir);
    const state = await store.load();
    const replayed = await store.replay();

    expect(first.feedback).toBe(4);
    expect(first.candidates).toBe(1);
    expect(first.proposals).toBe(1);
    expect(first.sessionSearches).toBe(1);
    expect(second.feedback).toBe(0);
    expect(Object.keys(state.feedbackRecords)).toHaveLength(4);
    expect(state.domains.pam?.displayName).toBe("Persistent Agent Mesh");
    expect(replayed.domains.pam?.displayName).toBe("Persistent Agent Mesh");
    expect(state.candidates.c1?.proposedChange.summary).toBe("do better");
    expect(state.proposals.lp1?.rollback.pointer).toBe("git:x");
  });
});
