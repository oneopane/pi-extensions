import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { MeshStore } from "./store";
import { id, now } from "./store";
import { builtinPolicies } from "./sdk/policy";
import type { AgentDefinition, PolicyDefinition, PromptDefinition } from "./sdk/types";
import type { TypedAgentRevisionRecord, TypedDefinitionSummary, TypedPromptRecord, TypedPolicyRecord } from "./types";
import { RegistryRepo } from "./core/storage/registryRepo";
import { discoverRegistryFiles, isProjectRegistryPath, loadRegistryModule, type LoadedRegistryDefinition, type RegistryDefinitionKind, type RegistryDiscoveryOptions, type RegistryScope } from "./core/registry/loader";
import { asDefinitionSummary, loadedDefinitionToRevision, revisionRecordPath, revisionSourcePath, safeName, stableHash } from "./core/registry/revisions";

export type { LoadedRegistryDefinition, RegistryDefinitionKind, RegistryDiscoveryOptions, RegistryScope } from "./core/registry/loader";
export interface TypedRegistrySnapshot { agents: TypedDefinitionSummary[]; prompts: TypedPromptRecord[]; policies: TypedPolicyRecord[]; errors: Array<{ path: string; error: string }> }

async function persistRevisionFiles(store: MeshStore, revision: TypedAgentRevisionRecord): Promise<void> {
  await mkdir(store.agentRevisionsDir, { recursive: true });
  await writeFile(revisionRecordPath(store, revision.revisionId), `${JSON.stringify(revision, null, 2)}\n`);
}

function rewriteRelativeImportsForImmutableSource(source: string, sourcePath: string): string {
  const base = dirname(sourcePath);
  const absoluteSpecifier = (specifier: string) => specifier.startsWith("./") || specifier.startsWith("../") ? resolve(base, specifier) : specifier;
  return source
    .replace(/(\bfrom\s*["'])(\.{1,2}\/[^["']*)(["'])/g, (_match, prefix: string, specifier: string, suffix: string) => `${prefix}${absoluteSpecifier(specifier)}${suffix}`)
    .replace(/(\bimport\s*\(\s*["'])(\.{1,2}\/[^["']*)(["']\s*\))/g, (_match, prefix: string, specifier: string, suffix: string) => `${prefix}${absoluteSpecifier(specifier)}${suffix}`);
}

export { discoverRegistryFiles, loadRegistryModule, loadedDefinitionToRevision };

export async function reloadRegistry(store: MeshStore, options: RegistryDiscoveryOptions = {}): Promise<TypedRegistrySnapshot> {
  await store.init();
  const repo = new RegistryRepo(store);
  const revisions = await repo.listRevisions();
  const errors: Array<{ path: string; error: string }> = [];
  for (const file of await discoverRegistryFiles(store, options)) {
    try {
      const loaded = await loadRegistryModule(file, store);
      if (loaded.definition.__pamDefinition === "agent" || loaded.definition.__pamDefinition === "compositeAgent") {
        const existing = revisions.filter(r => r.agentId === loaded.definition.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        const provisional = loadedDefinitionToRevision(loaded as LoadedRegistryDefinition<AgentDefinition>, existing);
        const immutablePath = revisionSourcePath(store, provisional.revisionId);
        await mkdir(join(store.agentRevisionsDir, "sources"), { recursive: true });
        await writeFile(immutablePath, rewriteRelativeImportsForImmutableSource(await readFile(loaded.sourcePath, "utf8"), loaded.sourcePath), { mode: 0o600 });
        const revision = { ...provisional, sourcePath: immutablePath };
        await repo.saveRevision(revision);
        await repo.setActiveAgentRevision(revision.agentId, revision.revisionId);
        await persistRevisionFiles(store, revision);
        revisions.push(revision);
      } else if (loaded.definition.__pamDefinition === "prompt") {
        const definition = loaded.definition as PromptDefinition;
        await repo.savePromptRecord({ id: definition.id, description: definition.description, tags: definition.tags ?? [], sourcePath: loaded.sourcePath, sourceHash: loaded.sourceHash, trustOrigin: loaded.trustOrigin, contentHash: stableHash(definition.content), updatedAt: now() });
      } else if (loaded.definition.__pamDefinition === "policy") {
        const definition = loaded.definition as PolicyDefinition;
        await repo.savePolicyRecord({ id: definition.id, description: definition.description, sourcePath: loaded.sourcePath, sourceHash: loaded.sourceHash, trustOrigin: loaded.trustOrigin, policyHash: stableHash({ tools: definition.tools, filesystem: definition.filesystem, limits: definition.limits }), updatedAt: now(), definition });
      }
    } catch (error) { errors.push({ path: file.path, error: error instanceof Error ? error.message : String(error) }); }
  }
  for (const policy of Object.values(builtinPolicies)) await repo.savePolicyRecord({ id: policy.id, description: policy.description, sourcePath: `builtin:${policy.id}`, sourceHash: stableHash(policy), trustOrigin: "human-authored", policyHash: stableHash(policy), updatedAt: now(), definition: policy });
  await store.record("pam.registry.reloaded", [{ errors }], { inputs: [{ cwd: options.cwd ?? store.cwd, globalRoot: options.globalRoot ?? store.dir }] });
  return { agents: await listRegistryAgents(store), prompts: await listRegistryPrompts(store), policies: await listRegistryPolicies(store), errors };
}

export async function listRegistryAgents(store: MeshStore): Promise<TypedDefinitionSummary[]> { return (await new RegistryRepo(store).listAgents()).sort((a, b) => a.id.localeCompare(b.id)); }
export async function showRegistryAgent(store: MeshStore, agentId: string): Promise<TypedDefinitionSummary | undefined> { return (await new RegistryRepo(store).getActiveTypedAgent(agentId))?.summary; }
export async function listRegistryPrompts(store: MeshStore): Promise<TypedPromptRecord[]> { return (await new RegistryRepo(store).listPrompts()).sort((a, b) => a.id.localeCompare(b.id)); }
export async function showRegistryPrompt(store: MeshStore, promptId: string): Promise<TypedPromptRecord | undefined> { return new RegistryRepo(store).getPrompt(promptId); }
export async function listRegistryPolicies(store: MeshStore): Promise<TypedPolicyRecord[]> { return (await new RegistryRepo(store).listPolicies()).sort((a, b) => a.id.localeCompare(b.id)); }
export async function showRegistryPolicy(store: MeshStore, policyId: string): Promise<TypedPolicyRecord | undefined> { return new RegistryRepo(store).getPolicyRecord(policyId); }

export async function validateRegistryDefinition(store: MeshStore, sourcePath: string, kind?: RegistryDefinitionKind): Promise<{ ok: boolean; definitionKind?: string; id?: string; sourceHash?: string; errors: string[] }> {
  try {
    const inferredKind = kind ?? (sourcePath.includes("/prompts/") ? "prompt" : sourcePath.includes("/policies/") ? "policy" : "agent");
    const loaded = await loadRegistryModule({ path: sourcePath, scope: isProjectRegistryPath(sourcePath, store) ? "project" : "global", kind: inferredKind }, store);
    return { ok: true, definitionKind: loaded.definition.__pamDefinition, id: (loaded.definition as any).id, sourceHash: loaded.sourceHash, errors: [] };
  } catch (error) { return { ok: false, errors: [error instanceof Error ? error.message : String(error)] }; }
}

export async function approveAgentRevision(store: MeshStore, revisionId: string): Promise<TypedAgentRevisionRecord> {
  const repo = new RegistryRepo(store);
  const current = await repo.getRevision(revisionId);
  if (!current) throw new Error(`Unknown agent revision: ${revisionId}`);
  const summary = await repo.setActiveAgentRevision(current.agentId, revisionId);
  const revision = await repo.getRevision(summary.currentRevisionId);
  if (!revision) throw new Error(`Unknown agent revision: ${revisionId}`);
  await persistRevisionFiles(store, revision);
  await store.record("pam.agent_revision.approved", [{ revisionId, agentId: revision.agentId, status: revision.status }], { inputs: [{ revisionId }] });
  return revision;
}

export function createDraftAgentRevision(args: Omit<TypedAgentRevisionRecord, "revisionId" | "status" | "createdAt"> & { revisionId?: string; createdAt?: string }): TypedAgentRevisionRecord {
  return { ...args, revisionId: args.revisionId ?? id("agent-rev"), status: "draft", createdAt: args.createdAt ?? now() };
}

export { asDefinitionSummary, revisionSourcePath, safeName };
