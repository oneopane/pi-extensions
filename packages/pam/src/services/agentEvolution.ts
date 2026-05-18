import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { approveAgentRevision, loadRegistryModule } from "../registry";
import { now, sha256Text } from "../store";
import { RegistryRepo } from "../core/storage/registryRepo";
import { revisionRecordPath, revisionSourcePath, safeName } from "../core/registry/revisions";
import { toJsonSchema } from "../sdk/schema";
import type { AgentDefinition, AgentPersistence, AgentRevisionMode, TrustOrigin } from "../sdk/types";
import type { TypedAgentRevisionRecord } from "../types";
import type { ServiceContext } from "./context";

export interface CreateAgentRevisionRequest {
  source: string;
  agentId?: string;
  persistence?: AgentPersistence;
  trustOrigin?: TrustOrigin;
  rationale?: string;
  labels?: string[];
  createdByInvocationId?: string;
  createdByAgentId?: string;
  saveToRegistry?: boolean;
}
export interface EditAgentRevisionRequest extends CreateAgentRevisionRequest {
  agentId: string;
  previousRevisionId?: string;
  mode?: AgentRevisionMode;
  supersedes?: string[];
  splitFrom?: string;
}

function inferSourceAgentId(source: string, fallback: string): string { return source.match(/\bid\s*:\s*["']([^"']+)["']/)?.[1] ?? fallback; }
async function writeSource(path: string, source: string): Promise<void> { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source, { mode: 0o600 }); }
async function loadAgentDefinition(ctx: ServiceContext, sourcePath: string): Promise<{ definition: AgentDefinition; sourceHash: string }> {
  const sourceHash = sha256Text(await readFile(sourcePath, "utf8"));
  const loaded = await loadRegistryModule({ path: sourcePath, scope: "global", kind: "agent" }, ctx.store);
  if (loaded.definition.__pamDefinition !== "agent" && loaded.definition.__pamDefinition !== "compositeAgent") throw new Error(`Expected agent definition, got ${loaded.definition.__pamDefinition}`);
  return { definition: loaded.definition as AgentDefinition, sourceHash };
}
async function persistRevision(ctx: ServiceContext, revision: TypedAgentRevisionRecord): Promise<TypedAgentRevisionRecord> {
  await new RegistryRepo(ctx.store).saveRevision(revision);
  await mkdir(ctx.store.agentRevisionsDir, { recursive: true });
  await writeFile(revisionRecordPath(ctx.store, revision.revisionId), `${JSON.stringify(revision, null, 2)}\n`);
  await ctx.store.record("pam.agent_revision.draft_created", [{ revisionId: revision.revisionId, agentId: revision.agentId, status: revision.status, persistence: revision.persistence, trustOrigin: revision.trustOrigin, mode: revision.mode, sourcePath: revision.sourcePath, sourceHash: revision.sourceHash }], { inputs: [{ agentId: revision.agentId, persistence: revision.persistence, trustOrigin: revision.trustOrigin, mode: revision.mode }] });
  return revision;
}

export async function createAgentRevisionService(ctx: ServiceContext, request: CreateAgentRevisionRequest): Promise<TypedAgentRevisionRecord> {
  const sourceHash = sha256Text(request.source);
  const preliminaryAgentId = request.agentId ?? inferSourceAgentId(request.source, `agent-created-${sourceHash.slice(0, 12)}`);
  const persistence = request.persistence ?? (request.saveToRegistry ? "saved" : "ephemeral");
  const preliminaryRevisionId = `agent-rev-${safeName(preliminaryAgentId)}-${sourceHash.slice(0, 16)}`;
  const sourcePath = revisionSourcePath(ctx.store, preliminaryRevisionId);
  await writeSource(sourcePath, request.source);
  const loaded = await loadAgentDefinition(ctx, sourcePath);
  if (request.agentId && loaded.definition.id !== request.agentId) throw new Error(`agentId mismatch: request ${request.agentId} but source exports ${loaded.definition.id}`);
  const previousRevisionId = (await new RegistryRepo(ctx.store).getActiveTypedAgent(loaded.definition.id))?.summary.currentRevisionId;
  const revision: TypedAgentRevisionRecord = {
    agentId: loaded.definition.id,
    revisionId: preliminaryRevisionId,
    previousRevisionId,
    status: "draft",
    persistence,
    trustOrigin: request.trustOrigin ?? "agent-created",
    mode: "create",
    createdByInvocationId: request.createdByInvocationId,
    createdByAgentId: request.createdByAgentId,
    sourcePath,
    sourceHash: loaded.sourceHash,
    rationale: request.rationale,
    labels: request.labels ?? [],
    createdAt: now(),
    definitionKind: loaded.definition.__pamDefinition,
    description: loaded.definition.description,
    inputSchema: toJsonSchema(loaded.definition.input),
    outputSchema: toJsonSchema(loaded.definition.output),
    defaults: loaded.definition.defaults
  };
  return persistRevision(ctx, revision);
}

export async function editAgentRevisionService(ctx: ServiceContext, request: EditAgentRevisionRequest): Promise<TypedAgentRevisionRecord> {
  const repo = new RegistryRepo(ctx.store);
  const previousRevisionId = request.previousRevisionId ?? (await repo.getActiveTypedAgent(request.agentId))?.summary.currentRevisionId;
  const previous = previousRevisionId ? await repo.getRevision(previousRevisionId) : undefined;
  const revision = await createAgentRevisionService(ctx, { ...request, agentId: request.agentId, persistence: request.persistence ?? previous?.persistence ?? "ephemeral", trustOrigin: request.trustOrigin ?? "agent-created" });
  revision.previousRevisionId = previousRevisionId;
  revision.mode = request.mode ?? "revise";
  revision.supersedes = request.supersedes;
  revision.splitFrom = request.splitFrom;
  revision.rationale = request.rationale;
  await persistRevision(ctx, revision);
  return revision;
}

export async function approveAgentRevisionService(ctx: ServiceContext, revisionId: string): Promise<TypedAgentRevisionRecord> {
  const revision = await approveAgentRevision(ctx.store, revisionId);
  if (revision.sourcePath) await import(pathToFileURL(revision.sourcePath).href).catch(() => undefined);
  return revision;
}
