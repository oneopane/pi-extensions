import type { MeshStore } from "../../store";
import type { PolicyDefinition } from "../../sdk";
import type { TypedAgentRevisionRecord, TypedDefinitionSummary, TypedPolicyRecord, TypedPromptRecord } from "../../types";
import { now } from "./storeCore";

export class RegistryRepo {
  constructor(private readonly store: MeshStore) {}

  async saveRevision(revision: TypedAgentRevisionRecord): Promise<TypedAgentRevisionRecord> {
    return this.store.update("registry.saveRevision", state => { state.typedAgentRevisions ??= {}; state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} }; state.typedAgentRevisions[revision.revisionId] = revision; if (revision.status !== "draft") { const existing = state.typedRegistry.agents[revision.agentId]; const summary: TypedDefinitionSummary = { id: revision.agentId, kind: revision.definitionKind, description: revision.description, currentRevisionId: existing?.currentRevisionId ?? revision.revisionId, status: revision.status, trustOrigin: revision.trustOrigin, sourcePath: revision.sourcePath, sourceHash: revision.sourceHash, inputSchema: revision.inputSchema, outputSchema: revision.outputSchema, defaults: revision.defaults, metadata: revision.metadata }; state.typedRegistry.agents[revision.agentId] = { ...existing, ...summary }; } return revision; });
  }

  async listRevisions(agentId?: string): Promise<TypedAgentRevisionRecord[]> {
    const state = await this.store.load();
    return Object.values(state.typedAgentRevisions ?? {}).filter(revision => !agentId || revision.agentId === agentId);
  }

  async approveRevision(revisionId: string): Promise<TypedAgentRevisionRecord> {
    return this.store.update("registry.approveRevision", state => { const revision = state.typedAgentRevisions?.[revisionId]; if (!revision) throw new Error(`Unknown revision: ${revisionId}`); revision.status = "approved"; state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} }; const current = state.typedRegistry.agents[revision.agentId]; if (current) current.status = revision.status; return revision; });
  }

  async setActiveAgentRevision(agentId: string, revisionId: string): Promise<TypedDefinitionSummary> {
    return this.store.update("registry.setActiveAgentRevision", state => { const revision = state.typedAgentRevisions?.[revisionId]; if (!revision) throw new Error(`Unknown revision: ${revisionId}`); if (revision.agentId !== agentId) throw new Error(`Revision ${revisionId} does not belong to agent ${agentId}`); state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} }; for (const item of Object.values(state.typedAgentRevisions ?? {})) if (item.agentId === agentId && item.status === "active") item.status = "approved"; revision.status = "active"; const summary: TypedDefinitionSummary = { id: agentId, kind: revision.definitionKind, description: revision.description, currentRevisionId: revision.revisionId, status: revision.status, trustOrigin: revision.trustOrigin, sourcePath: revision.sourcePath, sourceHash: revision.sourceHash, inputSchema: revision.inputSchema, outputSchema: revision.outputSchema, defaults: revision.defaults, metadata: revision.metadata }; state.typedRegistry.agents[agentId] = summary; return summary; });
  }

  async savePromptRecord(record: TypedPromptRecord): Promise<TypedPromptRecord> {
    return this.store.update("registry.savePromptRecord", state => { state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} }; state.typedRegistry.prompts[record.id] = { ...record, updatedAt: record.updatedAt || now() }; return state.typedRegistry.prompts[record.id]; });
  }

  async savePolicyRecord(record: TypedPolicyRecord): Promise<TypedPolicyRecord> {
    return this.store.update("registry.savePolicyRecord", state => { state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} }; state.typedRegistry.policies[record.id] = { ...record, updatedAt: record.updatedAt || now() }; return state.typedRegistry.policies[record.id]; });
  }

  async getActiveTypedAgent(agentId: string): Promise<{ summary: TypedDefinitionSummary; revision?: TypedAgentRevisionRecord } | undefined> {
    const state = await this.store.load();
    const summary = state.typedRegistry?.agents[agentId];
    if (!summary) return undefined;
    return { summary, revision: state.typedAgentRevisions?.[summary.currentRevisionId] };
  }

  async listAgents(): Promise<TypedDefinitionSummary[]> { const state = await this.store.load(); return Object.values(state.typedRegistry?.agents ?? {}); }
  async listPrompts(): Promise<TypedPromptRecord[]> { const state = await this.store.load(); return Object.values(state.typedRegistry?.prompts ?? {}); }
  async getPrompt(promptId: string): Promise<TypedPromptRecord | undefined> { const state = await this.store.load(); return state.typedRegistry?.prompts[promptId]; }
  async listPolicies(): Promise<TypedPolicyRecord[]> { const state = await this.store.load(); return Object.values(state.typedRegistry?.policies ?? {}); }
  async getPolicyRecord(policyId: string): Promise<TypedPolicyRecord | undefined> { const state = await this.store.load(); return state.typedRegistry?.policies[policyId]; }
  async getRevision(revisionId: string): Promise<TypedAgentRevisionRecord | undefined> { const state = await this.store.load(); return state.typedAgentRevisions?.[revisionId]; }

  async getPolicy(policyId: string): Promise<PolicyDefinition | undefined> {
    return (await this.getPolicyRecord(policyId))?.definition;
  }
}

export function registryRepo(store: MeshStore): RegistryRepo { return new RegistryRepo(store); }
