import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImprovementsService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

describe("action runner registry", () => {
  test("onProposalApproved callbacks fire without executing action runners", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-approval-hook-test-"));
    const improvements = new ImprovementsService(new ImprovementKitStore(join(root, "store")));
    let callbacks = 0;
    let runnerExecutions = 0;
    improvements.onProposalApproved(() => { callbacks += 1; });
    improvements.registerActionRunner({
      id: "runner",
      label: "Runner",
      canRun: () => true,
      run: async () => { runnerExecutions += 1; return { ok: true, summary: "ran" }; }
    });
    const candidate = await improvements.upsertCandidate({ dedupeKey: "approval", proposedChange: { targetType: "doc", summary: "Doc" } });
    const proposal = await improvements.createProposal(candidate.id);

    await improvements.transitionProposal(proposal.id, "approve", { reviewer: "me", note: "ok", evidence: ["text:review"] });

    expect(callbacks).toBe(1);
    expect(runnerExecutions).toBe(0);
  });

  test("registers and filters runners without executing them", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-runners-test-"));
    const improvements = new ImprovementsService(new ImprovementKitStore(join(root, "store")));
    let runs = 0;
    improvements.registerActionRunner({
      id: "pam-runner",
      domain: "pam",
      label: "PAM Runner",
      canRun: () => true,
      run: async () => { runs += 1; return { ok: true, summary: "ran" }; }
    });
    improvements.registerActionRunner({
      id: "generic-runner",
      label: "Generic Runner",
      canRun: () => true,
      run: async () => { runs += 1; return { ok: true, summary: "ran" }; }
    });

    expect(improvements.listActionRunners({ domain: "pam" }).map(r => r.id)).toEqual(["generic-runner", "pam-runner"]);
    expect(runs).toBe(0);
  });
});
