import { DEFAULT_DOMAIN_ID } from "../constants";
import type { FeedbackFilter, FeedbackRecord, ImprovementCandidateInput, RecordFeedbackInput, StoreState } from "../types";
import type { DomainRegistry } from "../domains/registry";
import type { ImprovementKitStore } from "../../storage/store";
import { nowIso } from "../../storage/ids";
import { buildFeedbackRecord } from "./records";

export interface FeedbackServiceOptions {
  upsertCandidate?(input: ImprovementCandidateInput): Promise<unknown> | unknown;
}

export class FeedbackService {
  constructor(private store: ImprovementKitStore, private domains: DomainRegistry, private options: FeedbackServiceOptions = {}) {}

  async record(input: RecordFeedbackInput): Promise<FeedbackRecord> {
    if (!input.body?.trim()) throw new Error("Feedback body is required");
    await this.domains.hydrate();
    const domain = await this.resolveDomain(input.domain);
    this.validateCategory(domain.id, input.category);
    const record = buildFeedbackRecord(input, domain);
    await this.store.record("feedback.record.created", { record });
    const hooks = this.domains.getHooks(domain.id);
    await hooks?.onFeedbackRecorded?.(record);
    const candidates = await hooks?.deriveCandidates?.(record);
    if (candidates?.length) {
      if (this.options.upsertCandidate) {
        for (const candidate of candidates) {
          await this.options.upsertCandidate({
            ...candidate,
            domain: candidate.domain ?? record.domain,
            evidence: [{ kind: "ref", ref: `feedback:${record.id}` }, ...record.evidence, ...(candidate.evidence ?? [])]
          });
        }
      } else {
        await this.store.record("feedback.candidates.derived", { feedbackId: record.id, candidates });
      }
    }
    return record;
  }

  async list(filter: FeedbackFilter = {}): Promise<FeedbackRecord[]> {
    const state = await this.store.load();
    let records = Object.values(state.feedbackRecords);
    if (filter.domain) records = records.filter(record => record.domain === filter.domain);
    if (filter.category) records = records.filter(record => record.category === filter.category);
    if (filter.kind) records = records.filter(record => record.kind === filter.kind);
    if (filter.status) records = records.filter(record => record.status === filter.status);
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return records.slice(0, filter.limit ?? records.length);
  }

  async get(id: string): Promise<FeedbackRecord | undefined> {
    return (await this.store.load()).feedbackRecords[id];
  }

  async update(id: string, patch: Partial<FeedbackRecord>): Promise<FeedbackRecord> {
    let next: FeedbackRecord | undefined;
    await this.store.update("feedback.update", (state: StoreState) => {
      const current = state.feedbackRecords[id];
      if (!current) throw new Error(`Unknown feedback record: ${id}`);
      next = { ...current, ...patch, id: current.id, createdAt: current.createdAt, updatedAt: nowIso() };
      state.feedbackRecords[id] = next;
    });
    await this.store.record("feedback.record.updated", { record: next });
    return next!;
  }

  async resolve(id: string, options: { note?: string } = {}): Promise<FeedbackRecord> {
    const current = await this.get(id);
    if (!current) throw new Error(`Unknown feedback record: ${id}`);
    const labels = options.note ? [...new Set([...(current.labels ?? []), `resolved:${options.note}`])] : current.labels;
    const record = await this.update(id, { status: "resolved", labels });
    await this.store.record("feedback.record.resolved", { record, note: options.note });
    return record;
  }

  private async resolveDomain(domainId = DEFAULT_DOMAIN_ID) {
    let domain = this.domains.get(domainId);
    if (!domain && domainId !== DEFAULT_DOMAIN_ID) {
      domain = this.domains.registerSync({
        id: domainId,
        displayName: domainId,
        description: "Auto-created feedback domain.",
        autoDiscovered: true,
        categories: [{ id: "note", label: "Note", kind: "note" }],
        defaultCategory: "note",
        defaultSeverity: "info"
      });
    }
    return domain ?? this.domains.ensureGeneralDomain();
  }

  private validateCategory(domainId: string, category?: string): void {
    if (!category) return;
    const domain = this.domains.get(domainId);
    if (!domain || domain.autoDiscovered) return;
    if (domain.categories.length && !domain.categories.some(item => item.id === category)) throw new Error(`Unknown feedback category for ${domainId}: ${category}`);
  }
}
