import type { AgentDefaults, AgentMetadata, AgentRevisionRecord, JsonSchema, PolicyDefinition, TrustOrigin } from "../../sdk";
import type { Id } from "./runtime";

export interface AgentImportMetadata { sourcePath: string; checksum: string; importedAt: string; syncPolicy: "snapshot"; frontmatter?: Record<string, unknown>; sourceScope?: "global" | "project"; systemInstructionSnapshot?: { path: string; sha256: string } }
export interface TypedDefinitionSummary { id: Id; kind: "agent" | "compositeAgent"; description: string; currentRevisionId: Id; status: AgentRevisionRecord["status"]; trustOrigin: TrustOrigin; sourcePath?: string; sourceHash: string; inputSchema: JsonSchema; outputSchema: JsonSchema; defaults?: AgentDefaults; metadata?: AgentMetadata }
export interface TypedAgentRevisionRecord extends AgentRevisionRecord { definitionKind: "agent" | "compositeAgent"; description: string; inputSchema: JsonSchema; outputSchema: JsonSchema; defaults?: AgentDefaults; metadata?: AgentMetadata }
export interface TypedPromptRecord { id: Id; description?: string; tags: string[]; sourcePath: string; sourceHash: string; trustOrigin: TrustOrigin; contentHash: string; updatedAt: string }
export interface TypedPolicyRecord { id: Id; description?: string; sourcePath: string; sourceHash: string; trustOrigin: TrustOrigin; policyHash: string; updatedAt: string; definition: PolicyDefinition }
export interface TypedRegistryState { agents: Record<Id, TypedDefinitionSummary>; prompts: Record<Id, TypedPromptRecord>; policies: Record<Id, TypedPolicyRecord> }
