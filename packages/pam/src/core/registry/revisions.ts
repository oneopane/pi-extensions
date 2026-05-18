import { join } from "node:path";
import type { MeshStore } from "../../store";
import { now, sha256Text } from "../storage/storeCore";
import { toJsonSchema } from "../../sdk/schema";
import type { AgentDefinition } from "../../sdk/types";
import type { TypedAgentRevisionRecord, TypedDefinitionSummary } from "../../types";
import type { LoadedRegistryDefinition } from "./loader";

export function stableStringify(value: unknown): string {
  if (typeof value === "function") return `[function:${value.name || "anonymous"}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`).join(",")}}`;
}
export function stableHash(value: unknown): string { return sha256Text(stableStringify(value)); }
export function safeName(value: string): string { return value.replace(/[^a-zA-Z0-9._-]+/g, "-"); }
export function revisionSourcePath(store: MeshStore, revisionId: string): string { return join(store.agentRevisionsDir, "sources", `${safeName(revisionId)}.ts`); }
export function revisionRecordPath(store: MeshStore, revisionId: string): string { return join(store.agentRevisionsDir, `${safeName(revisionId)}.json`); }
export function asDefinitionSummary(revision: TypedAgentRevisionRecord): TypedDefinitionSummary { return { id: revision.agentId, kind: revision.definitionKind, description: revision.description, currentRevisionId: revision.revisionId, status: revision.status, trustOrigin: revision.trustOrigin, sourcePath: revision.sourcePath, sourceHash: revision.sourceHash, inputSchema: revision.inputSchema, outputSchema: revision.outputSchema, defaults: revision.defaults, metadata: revision.metadata }; }

export function loadedDefinitionToRevision(loaded: LoadedRegistryDefinition<AgentDefinition>, previous?: TypedAgentRevisionRecord, immutableSourcePath?: string): TypedAgentRevisionRecord {
  const definition = loaded.definition;
  const revisionId = previous?.sourceHash === loaded.sourceHash ? previous.revisionId : `agent-rev-${safeName(definition.id)}-${loaded.sourceHash.slice(0, 16)}`;
  return {
    agentId: definition.id,
    revisionId,
    previousRevisionId: previous && previous.revisionId !== revisionId ? previous.revisionId : previous?.previousRevisionId,
    status: previous?.revisionId === revisionId ? previous.status : "active",
    persistence: "saved",
    trustOrigin: loaded.trustOrigin,
    mode: previous && previous.sourceHash !== loaded.sourceHash ? "revise" : "create",
    sourcePath: immutableSourcePath ?? loaded.sourcePath,
    sourceHash: loaded.sourceHash,
    labels: [],
    createdAt: previous?.revisionId === revisionId ? previous.createdAt : now(),
    definitionKind: definition.__pamDefinition,
    description: definition.description,
    inputSchema: toJsonSchema(definition.input),
    outputSchema: toJsonSchema(definition.output),
    defaults: definition.defaults,
    metadata: definition.metadata
  };
}
