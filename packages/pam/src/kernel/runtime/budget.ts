import { randomUUID } from "node:crypto";
import type { Json, PamObjectRef } from "../../types";
import type { PamExecutionLog } from "../execution-log";
import { buildDurableExecutionIndex } from "./projectors";
import type { BudgetLedgerProjection, DurableExecutionIndex } from "./types";

export type BudgetCounters = Record<string, number>;
export type BudgetLimits = Record<string, number>;

export interface BudgetConsumeOptions {
  ledgerId?: string;
  nodeRunId?: string;
  parentLedgerId?: string;
  scopeRef?: string;
  primitive?: string;
  enforce?: boolean;
  threshold?: number;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface BudgetAllocationOptions extends Omit<BudgetConsumeOptions, "primitive" | "enforce"> {}

export interface BudgetAttentionCandidate {
  itemId: string;
  severity: "warn" | "error";
  kind: "budget-near-exhausted" | "budget-exhausted";
  title: string;
  summary: string;
  objectRefs: PamObjectRef[];
  dedupeKey: string;
  ledgerId: string;
  keys: string[];
}

export class DurableBudgetExceededError extends Error {
  constructor(readonly ledgerId: string, readonly exhaustedKeys: string[], readonly used: BudgetCounters, readonly max: BudgetLimits) {
    super(`Budget ${ledgerId} exhausted for ${exhaustedKeys.join(", ")}`);
    this.name = "DurableBudgetExceededError";
  }
}

function cleanCounters(input: unknown): BudgetCounters {
  const out: BudgetCounters = {};
  const source = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  for (const [key, value] of Object.entries(source)) if (typeof value === "number" && Number.isFinite(value) && value !== 0) out[key] = value;
  return out;
}

function addCounters(a: BudgetCounters, b: BudgetCounters): BudgetCounters {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) out[key] = (out[key] ?? 0) + value;
  return out;
}

function readNumber(source: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function nestedRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function budgetUsageDeltaFromUsage(usage: unknown): BudgetCounters {
  const source = nestedRecord(usage);
  if (!source) return {};
  const nested = nestedRecord(source.usage) ?? source;
  const delta: BudgetCounters = {};
  const totalTokens = readNumber(nested, ["totalTokens", "total_tokens", "tokens", "tokenCount"]);
  const inputTokens = readNumber(nested, ["inputTokens", "input_tokens", "promptTokens", "prompt_tokens"]);
  const outputTokens = readNumber(nested, ["outputTokens", "output_tokens", "completionTokens", "completion_tokens"]);
  const costContainer = nestedRecord(nested.cost);
  const costUsd = readNumber(nested, ["costUsd", "costUSD", "usd", "totalCost"]) ?? (costContainer ? readNumber(costContainer, ["total", "usd", "costUsd", "costUSD"]) : undefined);
  if (totalTokens !== undefined) delta.tokens = totalTokens;
  if (inputTokens !== undefined) delta.inputTokens = inputTokens;
  if (outputTokens !== undefined) delta.outputTokens = outputTokens;
  if (costUsd !== undefined) delta.costUsd = costUsd;
  return delta;
}

function exceededKeys(used: BudgetCounters, max: BudgetLimits): string[] {
  return Object.entries(max).filter(([key, limit]) => Number.isFinite(limit) && limit >= 0 && (used[key] ?? 0) > limit).map(([key]) => key).sort();
}

function attentionRefs(ledger: BudgetLedgerProjection): PamObjectRef[] {
  const refs: PamObjectRef[] = [{ type: "budgetLedger", id: ledger.ledgerId }];
  if (ledger.programRunId) refs.push({ type: "programRun", id: ledger.programRunId } as PamObjectRef);
  if (ledger.nodeRunId) refs.push({ type: "nodeRun", id: ledger.nodeRunId } as PamObjectRef);
  return refs;
}

export function deriveBudgetAttentionCandidates(index: DurableExecutionIndex): BudgetAttentionCandidate[] {
  const candidates: BudgetAttentionCandidate[] = [];
  for (const ledger of index.budgetLedgersById.values()) {
    const exhausted = ledger.exhaustedKeys ?? [];
    const near = (ledger.nearExhaustedKeys ?? []).filter(key => !exhausted.includes(key));
    if (exhausted.length) candidates.push({
      itemId: `attn-budget-exhausted:${ledger.ledgerId}`,
      severity: "error",
      kind: "budget-exhausted",
      title: `Budget ${ledger.ledgerId} exhausted`,
      summary: `Budget ledger ${ledger.ledgerId} exceeded ${exhausted.join(", ")}.`,
      objectRefs: attentionRefs(ledger),
      dedupeKey: `budget-exhausted:${ledger.ledgerId}:${exhausted.join(",")}`,
      ledgerId: ledger.ledgerId,
      keys: exhausted
    });
    else if (near.length) candidates.push({
      itemId: `attn-budget-near-exhausted:${ledger.ledgerId}`,
      severity: "warn",
      kind: "budget-near-exhausted",
      title: `Budget ${ledger.ledgerId} nearly exhausted`,
      summary: `Budget ledger ${ledger.ledgerId} is near its limit for ${near.join(", ")}.`,
      objectRefs: attentionRefs(ledger),
      dedupeKey: `budget-near-exhausted:${ledger.ledgerId}:${near.join(",")}`,
      ledgerId: ledger.ledgerId,
      keys: near
    });
  }
  return candidates;
}

export class DurableBudgetService {
  constructor(private readonly log: PamExecutionLog) {}

  async allocate(programRunId: string, max: BudgetLimits, options: BudgetAllocationOptions = {}): Promise<string> {
    const ledgerId = options.ledgerId ?? `budget:${programRunId}`;
    await this.log.append("pam.budget.consumed", { programRunId, ledgerId, max: cleanCounters(max), delta: {}, parentLedgerId: options.parentLedgerId, scopeRef: options.scopeRef, threshold: options.threshold, metadata: options.metadata }, {
      eventId: options.eventId ?? `${programRunId}:budget.allocate:${ledgerId}`,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId }
    });
    return ledgerId;
  }

  async consume(programRunId: string, delta: BudgetCounters, options: BudgetConsumeOptions = {}): Promise<void> {
    const cleanDelta = cleanCounters(delta);
    if (!Object.keys(cleanDelta).length && !options.metadata) return;
    const ledgerId = options.ledgerId ?? `budget:${programRunId}`;
    if (options.enforce !== false) {
      const index = await this.rebuildIndex();
      const ledger = index.budgetLedgersById.get(ledgerId);
      const max = ledger?.max ?? {};
      const used = addCounters(ledger?.used ?? {}, cleanDelta);
      const exhausted = exceededKeys(used, max);
      if (exhausted.length) {
        await this.log.append("pam.budget.consumed", { programRunId, ledgerId, delta: {}, nodeRunId: options.nodeRunId, parentLedgerId: options.parentLedgerId, scopeRef: options.scopeRef, primitive: options.primitive, threshold: options.threshold, metadata: { blocked: true, attemptedDelta: cleanDelta, exhaustedKeys: exhausted, ...(options.metadata && typeof options.metadata === "object" && !Array.isArray(options.metadata) ? options.metadata : {}) } as Json }, {
          eventId: options.eventId ?? `${programRunId}:budget.exhausted:${ledgerId}:${randomUUID()}`,
          timestamp: options.timestamp,
          causality: { programRunId, nodeRunId: options.nodeRunId }
        });
        throw new DurableBudgetExceededError(ledgerId, exhausted, used, max);
      }
    }
    await this.log.append("pam.budget.consumed", { programRunId, ledgerId, delta: cleanDelta, nodeRunId: options.nodeRunId, parentLedgerId: options.parentLedgerId, scopeRef: options.scopeRef, primitive: options.primitive, threshold: options.threshold, metadata: options.metadata }, {
      eventId: options.eventId ?? `${programRunId}:budget.consume:${ledgerId}:${randomUUID()}`,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId }
    });
  }

  async assertCanConsume(programRunId: string, delta: BudgetCounters, options: Pick<BudgetConsumeOptions, "ledgerId"> = {}): Promise<void> {
    const ledgerId = options.ledgerId ?? `budget:${programRunId}`;
    const index = await this.rebuildIndex();
    const ledger = index.budgetLedgersById.get(ledgerId);
    const max = ledger?.max ?? {};
    const used = addCounters(ledger?.used ?? {}, cleanCounters(delta));
    const exhausted = exceededKeys(used, max);
    if (exhausted.length) throw new DurableBudgetExceededError(ledgerId, exhausted, used, max);
  }

  async readLedger(ledgerId: string): Promise<BudgetLedgerProjection | undefined> {
    return (await this.rebuildIndex()).budgetLedgersById.get(ledgerId);
  }

  async attentionCandidates(): Promise<BudgetAttentionCandidate[]> {
    return deriveBudgetAttentionCandidates(await this.rebuildIndex());
  }

  async rebuildIndex(): Promise<DurableExecutionIndex> {
    return buildDurableExecutionIndex(await this.log.read({ branch: "active", eventTypePrefix: "pam." }));
  }
}
