import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DurableBudgetExceededError, DurableBudgetService, InMemoryPamExecutionLog, MeshStoreExecutionLog, budgetUsageDeltaFromUsage, buildDurableExecutionIndex, deriveBudgetAttentionCandidates } from "../src/kernel";
import { MeshStore } from "../src/store";
import { serviceContext } from "../src/services/context";
import { deriveAttentionItems } from "../src/services/projections";

describe("durable budget ledger", () => {
  test("allocates, consumes, projects thresholds, and blocks exhausted budgets", async () => {
    const log = new InMemoryPamExecutionLog();
    const budgets = new DurableBudgetService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-budget", programId: "demo" }, { eventId: "evt-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-budget" } });
    await budgets.allocate("pr-budget", { calls: 2, tokens: 100 }, { threshold: 0.75, timestamp: "2026-01-01T00:00:01.000Z" });
    await budgets.consume("pr-budget", { calls: 1, tokens: 80 }, { primitive: "call", nodeRunId: "node-1", timestamp: "2026-01-01T00:00:02.000Z" });

    const near = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })).budgetLedgersById.get("budget:pr-budget")!;
    expect(near.status).toBe("near_exhausted");
    expect(near.nearExhaustedKeys).toEqual(["tokens"]);
    expect(near.remaining).toEqual({ calls: 1, tokens: 20 });
    expect(deriveBudgetAttentionCandidates(buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })))[0]?.kind).toBe("budget-near-exhausted");

    await budgets.consume("pr-budget", { calls: 1 }, { primitive: "call", nodeRunId: "node-2", timestamp: "2026-01-01T00:00:03.000Z" });
    const exhausted = await budgets.readLedger("budget:pr-budget");
    expect(exhausted?.status).toBe("exhausted");
    expect(exhausted?.exhaustedKeys).toEqual(["calls"]);
    await expect(budgets.consume("pr-budget", { calls: 1 }, { primitive: "call", nodeRunId: "node-3" })).rejects.toBeInstanceOf(DurableBudgetExceededError);
  });

  test("projects budget-by-subtree across child ProgramRuns", async () => {
    const log = new InMemoryPamExecutionLog();
    const budgets = new DurableBudgetService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-parent", programId: "parent" }, { eventId: "evt-parent", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-parent" } });
    await log.append("pam.program_run.started", { programRunId: "pr-child", programId: "child", parentProgramRunId: "pr-parent" }, { eventId: "evt-child", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "pr-child", parentProgramRunId: "pr-parent" } });
    await budgets.allocate("pr-parent", { calls: 10 }, { ledgerId: "budget-parent", timestamp: "2026-01-01T00:00:02.000Z" });
    await budgets.consume("pr-parent", { calls: 2 }, { ledgerId: "budget-parent", timestamp: "2026-01-01T00:00:03.000Z" });
    await budgets.allocate("pr-child", { calls: 3 }, { ledgerId: "budget-child", parentLedgerId: "budget-parent", timestamp: "2026-01-01T00:00:04.000Z" });
    await budgets.consume("pr-child", { calls: 1 }, { ledgerId: "budget-child", timestamp: "2026-01-01T00:00:05.000Z" });

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    expect(index.budgetLedgersById.get("budget-child")?.parentLedgerId).toBe("budget-parent");
    expect(index.budgetBySubtree.get("programRun:pr-parent")?.used.calls).toBe(3);
    expect(index.budgetBySubtree.get("programRun:pr-child")?.used.calls).toBe(1);
  });

  test("durable budget exhaustion generates legacy attention projections", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-budget-attention-test-"));
    const store = new MeshStore(join(root, "store"), root);
    const budgets = new DurableBudgetService(new MeshStoreExecutionLog(store));
    await budgets.allocate("pr-attn", { calls: 1 }, { timestamp: "2026-01-01T00:00:00.000Z" });
    await budgets.consume("pr-attn", { calls: 1 }, { timestamp: "2026-01-01T00:00:01.000Z" });

    const items = await deriveAttentionItems(serviceContext(store), { now: "2026-01-01T00:00:02.000Z" });
    const budgetItem = items.find(item => item.kind === "budget-exhausted");
    expect(budgetItem?.objectRefs).toContainEqual({ type: "budgetLedger", id: "budget:pr-attn" });
    expect(budgetItem?.objectRefs).toContainEqual({ type: "programRun", id: "pr-attn" });
  });

  test("normalizes SDK usage into budget counters", () => {
    expect(budgetUsageDeltaFromUsage({ totalTokens: 42, inputTokens: 10, outputTokens: 32, cost: { total: 0.25 } })).toEqual({ tokens: 42, inputTokens: 10, outputTokens: 32, costUsd: 0.25 });
  });
});
