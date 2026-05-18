import { readFileSync } from "node:fs";
import { DEFAULT_DOMAIN_ID } from "../constants";
import type { FeedbackCategory, FeedbackDomain, FeedbackDomainRegistration, FeedbackTargetType, StoreState } from "../types";
import { nowIso } from "../../storage/ids";
import type { ImprovementKitStore } from "../../storage/store";

export class DomainRegistry {
  private hooks = new Map<string, FeedbackDomainRegistration["hooks"]>();
  private cache = new Map<string, FeedbackDomain>();
  private hydratedSync = false;

  constructor(private store: ImprovementKitStore) {}

  async register(registration: FeedbackDomainRegistration): Promise<FeedbackDomain> {
    validateRegistration(registration);
    await this.store.init();
    const state = await this.store.load();
    const existing = state.domains[registration.id] ?? this.cache.get(registration.id);
    const now = nowIso();
    const domain = mergeDomain(existing, registration, now);
    this.cache.set(domain.id, domain);
    if (registration.hooks) this.hooks.set(domain.id, registration.hooks);
    await this.store.record("domain.registered", { domain });
    return domain;
  }

  registerSync(registration: FeedbackDomainRegistration): FeedbackDomain {
    validateRegistration(registration);
    this.hydrateSync();
    const existing = this.cache.get(registration.id);
    const now = nowIso();
    const domain = mergeDomain(existing, registration, now);
    this.cache.set(domain.id, domain);
    if (registration.hooks) this.hooks.set(domain.id, registration.hooks);
    void this.store.record("domain.registered", { domain });
    return domain;
  }

  list(): FeedbackDomain[] {
    this.hydrateSync();
    return [...this.cache.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  async listPersisted(): Promise<FeedbackDomain[]> {
    await this.hydrate();
    return this.list();
  }

  get(id: string): FeedbackDomain | undefined {
    this.hydrateSync();
    return this.cache.get(id);
  }

  getHooks(id: string): FeedbackDomainRegistration["hooks"] | undefined {
    return this.hooks.get(id);
  }

  async hydrate(): Promise<void> {
    await this.store.init();
    const state = await this.store.load();
    for (const domain of Object.values(state.domains)) this.cache.set(domain.id, domain);
    this.hydratedSync = true;
  }

  hydrateSync(): void {
    if (this.hydratedSync) return;
    this.hydratedSync = true;
    try {
      const text = readFileSync(this.store.statePath, "utf8");
      const state = JSON.parse(text) as Partial<StoreState>;
      for (const domain of Object.values(state.domains ?? {})) this.cache.set(domain.id, domain);
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
    }
  }

  ensureGeneralDomain(): FeedbackDomain {
    return this.get(DEFAULT_DOMAIN_ID) ?? this.registerSync({
      id: DEFAULT_DOMAIN_ID,
      displayName: "General",
      description: "Default improvement feedback domain.",
      defaultCategory: "note",
      defaultSeverity: "info",
      categories: [
        { id: "note", label: "Note", kind: "note" },
        { id: "decision", label: "Decision", kind: "decision" },
        { id: "issue", label: "Issue", kind: "issue" },
        { id: "annotation", label: "Annotation", kind: "annotation" },
        { id: "protocol", label: "Protocol/design feedback", kind: "protocol" },
        { id: "question", label: "Question", kind: "question" }
      ]
    });
  }
}

export function mergeDomain(existing: FeedbackDomain | undefined, registration: FeedbackDomainRegistration, now = nowIso()): FeedbackDomain {
  const categories = mergeById(existing?.categories ?? [], registration.categories ?? []);
  const targetTypes = mergeByType(existing?.targetTypes ?? [], registration.targetTypes ?? []);
  return {
    id: registration.id,
    displayName: registration.displayName ?? existing?.displayName ?? registration.id,
    description: registration.description ?? existing?.description,
    categories,
    targetTypes,
    defaultCategory: registration.defaultCategory ?? existing?.defaultCategory ?? categories[0]?.id ?? "note",
    defaultSeverity: registration.defaultSeverity ?? existing?.defaultSeverity ?? "info",
    reviewPolicy: { ...(existing?.reviewPolicy ?? {}), ...(registration.reviewPolicy ?? {}) },
    autoDiscovered: registration.autoDiscovered === true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
}

function mergeById(existing: FeedbackCategory[], incoming: FeedbackCategory[]): FeedbackCategory[] {
  const byId = new Map<string, FeedbackCategory>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, { ...(byId.get(item.id) ?? {}), ...item });
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function mergeByType(existing: FeedbackTargetType[], incoming: FeedbackTargetType[]): FeedbackTargetType[] {
  const byType = new Map<string, FeedbackTargetType>();
  for (const item of existing) byType.set(item.type, item);
  for (const item of incoming) byType.set(item.type, { ...(byType.get(item.type) ?? {}), ...item });
  return [...byType.values()].sort((a, b) => a.type.localeCompare(b.type));
}

function validateRegistration(registration: FeedbackDomainRegistration): void {
  if (!registration.id || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(registration.id)) throw new Error(`Invalid feedback domain id: ${registration.id}`);
  if (!registration.displayName?.trim()) throw new Error(`Feedback domain ${registration.id} requires displayName`);
  const categoryIds = new Set<string>();
  for (const category of registration.categories ?? []) {
    if (!category.id) throw new Error(`Feedback domain ${registration.id} has category without id`);
    if (categoryIds.has(category.id)) throw new Error(`Feedback domain ${registration.id} has duplicate category ${category.id}`);
    categoryIds.add(category.id);
  }
}
