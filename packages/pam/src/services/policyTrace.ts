import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { InvocationManifest, MeshState, TypedPolicyRecord, WorkflowGateDecision } from "../types";
import type { PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "./context";
import { builtinPolicies } from "../sdk/policy";

export interface PolicyTraceProjection {
  target: PamObjectRef;
  title: string;
  policyId?: string;
  policyHash?: string;
  policyRecord?: TypedPolicyRecord;
  declaredPolicy: Record<string, unknown>;
  enforcedTools: {
    mode?: string;
    allowlist: string[];
    availableTools: string[];
    readOnly?: boolean;
  };
  runtimeGuards: Array<{ ruleId: string; severity?: string; reason?: string }>;
  matchedGateDecisions: WorkflowGateDecision[];
  manifestSnapshots: Array<{
    manifestId: string;
    invocationId: string;
    runId: string;
    taskId?: string;
    agentId: string;
    policyId: string;
    policyHash: string;
    availableTools: string[];
    enforcementSnapshot?: unknown;
  }>;
  notes: string[];
}

function object(value: unknown): Record<string, any> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}; }
function arrayOfStrings(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
function unique(values: Array<string | undefined>): string[] { return [...new Set(values.filter((value): value is string => Boolean(value)))]; }

async function loadManifest(ctx: ServiceContext, id: string): Promise<InvocationManifest | undefined> {
  const text = await readFile(join(ctx.store.invocationManifestsDir, `${id}.json`), "utf8").catch(() => undefined);
  return text ? JSON.parse(text) as InvocationManifest : undefined;
}

async function loadAllManifests(ctx: ServiceContext): Promise<InvocationManifest[]> {
  const entries = await readdir(ctx.store.invocationManifestsDir).catch(() => []);
  const manifests = await Promise.all(entries.filter(name => name.endsWith(".json")).map(name => readFile(join(ctx.store.invocationManifestsDir, name), "utf8").then(text => JSON.parse(text) as InvocationManifest).catch(() => undefined)));
  return manifests.filter((manifest): manifest is InvocationManifest => Boolean(manifest));
}

async function manifestsForRef(ctx: ServiceContext, state: MeshState, ref: PamObjectRef): Promise<InvocationManifest[]> {
  if (ref.type === "manifest") return (await loadManifest(ctx, ref.id)) ? [await loadManifest(ctx, ref.id) as InvocationManifest] : [];
  if (ref.type === "invocation") return (await loadManifest(ctx, ref.id)) ? [await loadManifest(ctx, ref.id) as InvocationManifest] : [];
  const all = await loadAllManifests(ctx);
  if (ref.type === "run") return all.filter(manifest => manifest.runId === ref.id);
  if (ref.type === "task") return all.filter(manifest => manifest.taskId === ref.id);
  if (ref.type === "agent") return all.filter(manifest => manifest.agentId === ref.id || manifest.requestedAgentId === ref.id);
  if (ref.type === "policy") return all.filter(manifest => manifest.policyId === ref.id);
  if (ref.type === "revision") return all.filter(manifest => manifest.revisionId === ref.id);
  const invocationIds = new Set(Object.values(state.invocations ?? {}).filter(inv => inv.runId === ref.id || inv.taskId === ref.id).map(inv => inv.invocationId));
  return all.filter(manifest => invocationIds.has(manifest.invocationId));
}

function policyIdsForRef(state: MeshState, ref: PamObjectRef, manifests: InvocationManifest[]): string[] {
  const ids = manifests.map(manifest => manifest.policyId);
  if (ref.type === "policy") ids.push(ref.id);
  if (ref.type === "agent") {
    ids.push(state.typedRegistry?.agents?.[ref.id]?.defaults?.policy);
    ids.push(state.agents[ref.id]?.executionPolicy?.policyId);
  }
  if (ref.type === "run") ids.push(state.runs[ref.id]?.executionPolicy?.policyId);
  if (ref.type === "task") ids.push(state.agents[state.tasks[ref.id]?.agentId ?? ""]?.executionPolicy?.policyId);
  return unique(ids);
}

function declaredFromManifest(manifest: InvocationManifest | undefined): Record<string, unknown> {
  const snapshot = object(manifest?.policyEnforcementSnapshot ?? manifest?.policyRenderedConfig);
  return object(snapshot.declared);
}

function enforcedToolsFromManifest(manifest: InvocationManifest | undefined): PolicyTraceProjection["enforcedTools"] {
  const snapshot = object(manifest?.policyEnforcementSnapshot ?? manifest?.policyRenderedConfig);
  const enforced = object(snapshot.enforcedTools);
  return {
    mode: typeof enforced.mode === "string" ? enforced.mode : typeof snapshot.tools === "string" ? snapshot.tools : undefined,
    allowlist: arrayOfStrings(enforced.allowlist ?? snapshot.toolAllowlist),
    availableTools: arrayOfStrings(enforced.availableTools).length ? arrayOfStrings(enforced.availableTools) : arrayOfStrings(snapshot.availableTools ?? manifest?.availableTools),
    readOnly: typeof enforced.readOnly === "boolean" ? enforced.readOnly : typeof snapshot.readOnly === "boolean" ? snapshot.readOnly : undefined
  };
}

function runtimeGuardsFromManifest(manifest: InvocationManifest | undefined): PolicyTraceProjection["runtimeGuards"] {
  const snapshot = object(manifest?.policyEnforcementSnapshot ?? manifest?.policyRenderedConfig);
  const guards = Array.isArray(snapshot.runtimeGuards) ? snapshot.runtimeGuards : [];
  return guards.map(guard => object(guard)).map(guard => ({ ruleId: String(guard.ruleId ?? "unknown"), severity: typeof guard.severity === "string" ? guard.severity : undefined, reason: typeof guard.reason === "string" ? guard.reason : undefined }));
}

function gateMatchesRef(ref: PamObjectRef, gate: WorkflowGateDecision, manifests: InvocationManifest[], policyIds: string[]): boolean {
  const metadata = object(gate.metadata);
  if (ref.type === "run") return gate.runId === ref.id;
  if (ref.type === "task") return gate.taskId === ref.id;
  if (ref.type === "invocation") return gate.invocationId === ref.id || metadata.invocationId === ref.id || manifests.some(manifest => manifest.invocationId === ref.id && gate.runId === manifest.runId && (!gate.taskId || gate.taskId === manifest.taskId));
  if (ref.type === "manifest") return manifests.some(manifest => gate.invocationId === manifest.invocationId || (gate.runId === manifest.runId && (!gate.taskId || gate.taskId === manifest.taskId)));
  if (ref.type === "agent") return gate.agentId === ref.id || manifests.some(manifest => manifest.agentId === ref.id && gate.runId === manifest.runId);
  if (ref.type === "policy") return metadata.policyId === ref.id || policyIds.includes(ref.id) && manifests.some(manifest => manifest.policyId === ref.id && gate.runId === manifest.runId);
  return false;
}

export async function policyTraceService(ctx: ServiceContext, ref: PamObjectRef): Promise<PolicyTraceProjection> {
  const state = await ctx.store.load();
  const manifests = await manifestsForRef(ctx, state, ref);
  const policyIds = policyIdsForRef(state, ref, manifests);
  const primaryManifest = manifests[0];
  const primaryPolicyId = ref.type === "policy" ? ref.id : policyIds[0] ?? primaryManifest?.policyId;
  const builtin = primaryPolicyId ? builtinPolicies[primaryPolicyId as keyof typeof builtinPolicies] : undefined;
  const policyRecord = primaryPolicyId ? state.typedRegistry?.policies?.[primaryPolicyId] ?? (builtin ? { id: primaryPolicyId, description: builtin.description, sourcePath: `builtin:${primaryPolicyId}`, sourceHash: "builtin", trustOrigin: "human-authored", policyHash: "builtin", updatedAt: new Date(0).toISOString(), definition: builtin } as TypedPolicyRecord : undefined) : undefined;
  const gateDecisions = Object.values(state.gateDecisions ?? {}).filter(gate => gateMatchesRef(ref, gate, manifests, policyIds));
  const declaredPolicy = {
    policyIds,
    authoredPolicyDefinition: policyRecord?.definition,
    registrySourcePath: policyRecord?.sourcePath,
    agentDefaultPolicy: ref.type === "agent" ? state.typedRegistry?.agents?.[ref.id]?.defaults?.policy : undefined,
    agentExecutionPolicy: ref.type === "agent" ? state.agents[ref.id]?.executionPolicy : undefined,
    runExecutionPolicy: ref.type === "run" ? state.runs[ref.id]?.executionPolicy : undefined,
    manifestDeclared: declaredFromManifest(primaryManifest)
  };
  return {
    target: ref,
    title: `PAM Policy Trace · ${formatPamObjectRef(ref)}`,
    policyId: primaryPolicyId,
    policyHash: primaryManifest?.policyHash ?? policyRecord?.policyHash,
    policyRecord,
    declaredPolicy,
    enforcedTools: enforcedToolsFromManifest(primaryManifest),
    runtimeGuards: runtimeGuardsFromManifest(primaryManifest),
    matchedGateDecisions: gateDecisions.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    manifestSnapshots: manifests.map(manifest => ({ manifestId: manifest.invocationId, invocationId: manifest.invocationId, runId: manifest.runId, taskId: manifest.taskId, agentId: manifest.agentId, policyId: manifest.policyId, policyHash: manifest.policyHash, availableTools: manifest.availableTools, enforcementSnapshot: manifest.policyEnforcementSnapshot ?? manifest.policyRenderedConfig })),
    notes: [
      manifests.length ? `${manifests.length} manifest policy snapshot(s) matched.` : "No invocation manifest policy snapshot matched this object.",
      policyRecord ? `Registry policy record found at ${policyRecord.sourcePath}.` : primaryPolicyId ? `No typed registry policy record found for ${primaryPolicyId}; using manifest/runtime evidence.` : "No policy id found for target."
    ]
  };
}
