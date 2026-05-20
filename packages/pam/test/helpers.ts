import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePi, withEnv } from "../../../test/helpers";
import { JsonMeshStoreBackend, MeshStore, now, sha256Text } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import type { AgentDefaults, JsonSchema } from "../src/sdk";
import type { AgentRecord, ExecutionPolicy, TypedAgentRevisionRecord, TypedDefinitionSummary } from "../src/types";

export { fakePi, withEnv };

export async function tempStore(prefix = "pam-test-") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}

export async function tempDurableStore(prefix = "pam-durable-test-") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const storeRoot = join(root, "store");
  const store = new MeshStore(storeRoot, root, new JsonMeshStoreBackend(storeRoot, root));
  await store.init();
  return { root, store };
}

export interface TypedAgentFixtureOptions {
  agentId: string;
  role?: string;
  description?: string;
  systemPrompt?: string;
  model?: string;
  executionPolicy?: ExecutionPolicy;
  defaults?: AgentDefaults;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
  revisionId?: string;
  sourceHash?: string;
  sourcePath?: string;
  sessionId?: string;
  sessionPath?: string;
  sessionRoot?: string;
  maxDepth?: number;
}

const defaultInputSchema: JsonSchema = { type: "object", properties: { task: { type: "string" } }, required: ["task"], additionalProperties: false };
const defaultOutputSchema: JsonSchema = { type: "object", properties: { summary: { type: "string" } }, additionalProperties: true };

export async function ensureTypedAgentFixture(store: MeshStore, options: TypedAgentFixtureOptions): Promise<{ agent: AgentRecord; summary: TypedDefinitionSummary; revision: TypedAgentRevisionRecord }> {
  const agent = await new RuntimeRepo(store).ensureAgentRecord({
    agentId: options.agentId,
    role: options.role ?? "test",
    systemPrompt: options.systemPrompt,
    model: options.model,
    executionPolicy: options.executionPolicy,
    sessionId: options.sessionId,
    sessionPath: options.sessionPath,
    sessionRoot: options.sessionRoot,
    maxDepth: options.maxDepth
  });
  const at = now();
  const revisionId = options.revisionId ?? `rev-${options.agentId}`;
  const sourceHash = options.sourceHash ?? sha256Text(`${options.agentId}:${revisionId}`);
  const defaults = options.defaults ?? (options.model ? { model: options.model } : undefined);
  const summary: TypedDefinitionSummary = {
    id: options.agentId,
    kind: "agent",
    description: options.description ?? `${options.agentId} test agent`,
    currentRevisionId: revisionId,
    status: "active",
    trustOrigin: "human-authored",
    sourcePath: options.sourcePath,
    sourceHash,
    inputSchema: options.inputSchema ?? defaultInputSchema,
    outputSchema: options.outputSchema ?? defaultOutputSchema,
    defaults
  };
  const revision: TypedAgentRevisionRecord = {
    agentId: options.agentId,
    revisionId,
    status: "active",
    persistence: "saved",
    trustOrigin: "human-authored",
    sourcePath: options.sourcePath,
    sourceHash,
    labels: [],
    createdAt: at,
    definitionKind: "agent",
    description: summary.description,
    inputSchema: summary.inputSchema,
    outputSchema: summary.outputSchema,
    defaults
  };
  await store.update("test.ensureTypedAgentFixture", state => {
    state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} };
    state.typedRegistry.agents[options.agentId] = summary;
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions[revisionId] = revision;
  });
  return { agent, summary, revision };
}
