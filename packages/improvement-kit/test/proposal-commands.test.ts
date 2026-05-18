import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installImprovementKit } from "../src/sdk";

describe("/fb proposal commands", () => {
  test("creates proposals from feedback records", async () => {
    const notifications: string[] = [];
    const commands: Record<string, any> = {};
    const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool() {}, registerCommand: (name: string, command: any) => { commands[name] = command; } };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-propose-from-feedback-test-"));
    const kit = installImprovementKit(pi as any, { storeDir: join(root, "store") });
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message) } };
    const record = await kit.feedback.record({ domain: "pam", category: "note", body: "turn this into a proposal", severity: "warn" });

    await commands.fb.handler(`propose --from feedback:${record.id} --evidence text:review`, ctx);

    const candidates = await kit.improvements.listCandidates({ domain: "pam" });
    const proposals = await kit.improvements.listProposals({ domain: "pam" });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].dedupeKey).toBe(`feedback:${record.id}`);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].candidateId).toBe(candidates[0].id);
    expect(notifications.some(m => m.includes("Created proposal"))).toBe(true);
  });

  test("operates candidate and proposal lifecycle from command", async () => {
    const notifications: string[] = [];
    const commands: Record<string, any> = {};
    const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool() {}, registerCommand: (name: string, command: any) => { commands[name] = command; } };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-proposal-command-test-"));
    const kit = installImprovementKit(pi as any, { storeDir: join(root, "store") });
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message) } };
    const candidate = await kit.improvements.upsertCandidate({ domain: "pam", dedupeKey: "d", proposedChange: { targetType: "doc", summary: "Document it" } });

    await commands.fb.handler("candidates list --domain pam", ctx);
    await commands.fb.handler(`propose ${candidate.id} --evidence text:source --rollback git:abc`, ctx);
    const proposalId = (await kit.improvements.listProposals({ domain: "pam" }))[0].id;
    await commands.fb.handler(`proposals approve ${proposalId} --reviewer me --note ok --evidence text:review`, ctx);
    await commands.fb.handler(`proposals action ${proposalId} --action-type manual --summary "updated docs" --paths README.md --evidence text:done`, ctx);
    await commands.fb.handler(`proposals verify ${proposalId} --commands "bun test" --evidence text:pass`, ctx);
    await commands.fb.handler("proposals list --domain pam", ctx);

    expect(notifications.some(m => m.includes(candidate.id))).toBe(true);
    expect(notifications.some(m => m.includes("Created proposal"))).toBe(true);
    expect(notifications.some(m => m.includes("Approved proposal"))).toBe(true);
    expect(notifications.some(m => m.includes("Verified proposal"))).toBe(true);
    expect((await kit.improvements.listProposals({ domain: "pam", lifecycle: "verified" }))[0].id).toBe(proposalId);
  });
});
