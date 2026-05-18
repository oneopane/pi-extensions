import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImprovementsService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function seeded() {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-proposals-test-"));
  const store = new ImprovementKitStore(join(root, "store"));
  const improvements = new ImprovementsService(store);
  const candidate = await improvements.upsertCandidate({ domain: "pam", dedupeKey: "cand", proposedChange: { targetType: "policy", summary: "Change policy" } });
  return { store, improvements, candidate };
}

describe("proposal lifecycle", () => {
  test("creates proposal and enforces approval requirements", async () => {
    const { improvements, candidate } = await seeded();
    const proposal = await improvements.createProposal(candidate.id);
    expect(proposal.lifecycle).toBe("proposed");
    await expect(improvements.transitionProposal(proposal.id, "approve", { note: "ok", evidence: ["text:e"] })).rejects.toThrow(/reviewer/);
    await expect(improvements.transitionProposal(proposal.id, "approve", { reviewer: "me", note: "ok" })).rejects.toThrow(/evidence/);
  });

  test("full approve action verify lifecycle succeeds without target mutation", async () => {
    const { store, improvements, candidate } = await seeded();
    const proposal = await improvements.createProposal(candidate.id, { rollbackPointer: "git:abc" });
    const approved = await improvements.transitionProposal(proposal.id, "approve", { reviewer: "me", note: "safe", evidence: ["text:reviewed"] });
    expect(approved.lifecycle).toBe("approved");
    const action = await improvements.transitionProposal(proposal.id, "record-action", { actionType: "manual", summary: "Edited docs", targetPaths: ["README.md"], evidence: ["file:README.md:1"] });
    expect(action.acceptedAction?.targetPaths).toEqual(["README.md"]);
    const verified = await improvements.transitionProposal(proposal.id, "verify", { commands: ["bun test"], evidence: ["text:pass"] });
    expect(verified.lifecycle).toBe("verified");
    expect(verified.verification.status).toBe("passed");
    expect((await store.replay()).candidates[candidate.id].status).toBe("verified");
  });

  test("verify before recorded action fails and rollback is recorded", async () => {
    const { improvements, candidate } = await seeded();
    const proposal = await improvements.createProposal(candidate.id);
    await improvements.transitionProposal(proposal.id, "approve", { reviewer: "me", note: "safe", evidence: ["text:reviewed"] });
    await expect(improvements.transitionProposal(proposal.id, "verify", { commands: ["bun test"] })).rejects.toThrow(/recorded accepted action/);
    await improvements.transitionProposal(proposal.id, "record-action", { actionType: "manual", summary: "Changed", evidence: ["text:done"] });
    const rolledBack = await improvements.transitionProposal(proposal.id, "rollback", { evidence: ["text:rollback"] });
    expect(rolledBack.lifecycle).toBe("rolledBack");
    expect(rolledBack.rollback.status).toBe("completed");
  });

  test("supersedes proposals", async () => {
    const { improvements, candidate } = await seeded();
    const oldProposal = await improvements.createProposal(candidate.id);
    const newCandidate = await improvements.upsertCandidate({ domain: "pam", dedupeKey: "cand2", proposedChange: { targetType: "policy", summary: "Better policy" } });
    const newProposal = await improvements.createProposal(newCandidate.id);
    await improvements.supersedeProposal(oldProposal.id, newProposal.id, "newer design");
    const proposals = (await (improvements as any).store.load()).proposals;
    expect(proposals[oldProposal.id].supersededBy).toBe(newProposal.id);
    expect(proposals[newProposal.id].supersedes).toContain(oldProposal.id);
  });

  test("lists proposals through public service API", async () => {
    const { improvements, candidate } = await seeded();
    const second = await improvements.upsertCandidate({ domain: "docs", dedupeKey: "cand3", proposedChange: { targetType: "doc", summary: "Docs" } });
    const firstProposal = await improvements.createProposal(candidate.id);
    await improvements.createProposal(second.id);
    await improvements.transitionProposal(firstProposal.id, "approve", { reviewer: "me", note: "safe", evidence: ["text:reviewed"] });
    expect(await improvements.listProposals({ domain: "pam", lifecycle: "approved" })).toHaveLength(1);
    expect(await improvements.listProposals({ domain: "docs" })).toHaveLength(1);
  });
});
