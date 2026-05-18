import type { Json } from "../../types";

export type FlowNodeKind =
  | "call"
  | "spawn"
  | "await"
  | "send"
  | "sequence"
  | "parallel"
  | "map"
  | "reduce"
  | "branch"
  | "loop"
  | "guard"
  | "context"
  | "observe"
  | "checkpoint"
  | "final";

export interface FlowNodeBase {
  nodeId: string;
  kind: FlowNodeKind;
  label?: string;
  metadata?: Json;
}

export interface CallNode extends FlowNodeBase { kind: "call"; target: string; input?: Json; mode?: "fresh" | "continue" | "fork" | "auto"; wait?: true }
export interface SpawnNode extends FlowNodeBase { kind: "spawn"; target: string; input?: Json; mode?: "fresh" | "continue" | "fork" | "auto"; wait?: false; handleRef?: string }
export interface AwaitNode extends FlowNodeBase { kind: "await"; handleRef?: string; timeoutMs?: number }
export interface SendNode extends FlowNodeBase { kind: "send"; target: string; input?: Json; mode?: "fresh" | "continue" | "fork" | "auto" }
export interface SequenceNode extends FlowNodeBase { kind: "sequence"; steps: FlowNode[] }
export interface ParallelNode extends FlowNodeBase { kind: "parallel"; branches: FlowNode[]; mode?: "all" | "settled" | "race" | "quorum"; quorum?: number }
export interface MapNode extends FlowNodeBase { kind: "map"; itemsRef?: string; body: FlowNode }
export interface ReduceNode extends FlowNodeBase { kind: "reduce"; inputs?: string[]; reducer: FlowNode }
export interface BranchNode extends FlowNodeBase { kind: "branch"; conditionRef?: string; then: FlowNode; else?: FlowNode }
export interface LoopNode extends FlowNodeBase { kind: "loop"; body: FlowNode; maxIterations?: number; untilRef?: string }
export interface GuardNode extends FlowNodeBase { kind: "guard"; guardRef?: string; body: FlowNode }
export interface ContextNode extends FlowNodeBase { kind: "context"; op: "create" | "search" | "slice" | "chunk" | "peek"; handle?: string; args?: Json }
export interface ObserveNode extends FlowNodeBase { kind: "observe"; sourceRef?: string; summary?: string }
export interface CheckpointNode extends FlowNodeBase { kind: "checkpoint"; checkpointId?: string; stateRef?: string }
export interface FinalNode extends FlowNodeBase { kind: "final"; value?: Json }

export type FlowNode = CallNode | SpawnNode | AwaitNode | SendNode | SequenceNode | ParallelNode | MapNode | ReduceNode | BranchNode | LoopNode | GuardNode | ContextNode | ObserveNode | CheckpointNode | FinalNode;

export interface FlowProgramIR {
  programId: string;
  version: number;
  root: FlowNode;
  inputSchema?: Json;
  outputSchema?: Json;
  metadata?: Json;
}

export interface FlowIrPolicy {
  allowedNodeKinds?: FlowNodeKind[];
  deniedNodeKinds?: FlowNodeKind[];
  allowedTargets?: string[];
  deniedTargets?: string[];
  allowFreshSessions?: boolean;
  maxNodes?: number;
  maxLoopIterations?: number;
  maxParallelFanout?: number;
}

const FLOW_NODE_KINDS: ReadonlySet<string> = new Set<FlowNodeKind>([
  "call",
  "spawn",
  "await",
  "send",
  "sequence",
  "parallel",
  "map",
  "reduce",
  "branch",
  "loop",
  "guard",
  "context",
  "observe",
  "checkpoint",
  "final"
]);
const CONTEXT_OPS = new Set(["create", "search", "slice", "chunk", "peek"]);
const PARALLEL_MODES = new Set(["all", "settled", "race", "quorum"]);
const SESSION_MODES = new Set(["fresh", "continue", "fork", "auto"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFlowNodeArray(value: unknown): value is FlowNode[] {
  return Array.isArray(value) && value.every(isRecord);
}

function visitFlowNodes(rawNode: unknown, visit: (node: FlowNode, path: string) => void, path = "root"): void {
  if (!isRecord(rawNode)) return;
  const node = rawNode as unknown as FlowNode;
  if (typeof node.kind !== "string" || !FLOW_NODE_KINDS.has(node.kind)) return;
  visit(node, path);
  if (node.kind === "sequence") node.steps?.forEach((child, index) => visitFlowNodes(child, visit, `${path}.steps[${index}]`));
  else if (node.kind === "parallel") node.branches?.forEach((child, index) => visitFlowNodes(child, visit, `${path}.branches[${index}]`));
  else if (node.kind === "map") visitFlowNodes(node.body, visit, `${path}.body`);
  else if (node.kind === "reduce") visitFlowNodes(node.reducer, visit, `${path}.reducer`);
  else if (node.kind === "branch") { visitFlowNodes(node.then, visit, `${path}.then`); if (node.else) visitFlowNodes(node.else, visit, `${path}.else`); }
  else if (node.kind === "loop" || node.kind === "guard") visitFlowNodes(node.body, visit, `${path}.body`);
}

function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function matchesJsonSchema(value: unknown, schema: Json | undefined): boolean {
  if (!isRecord(schema)) return true;
  const type = schema.type;
  const types = Array.isArray(type) ? type.map(String) : typeof type === "string" ? [type] : [];
  if (types.length && !types.includes(jsonType(value))) return false;
  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) return false;
  if (Array.isArray(schema.enum) && !schema.enum.some(item => JSON.stringify(item) === JSON.stringify(value))) return false;
  if (schema.type === "object" && isRecord(value) && isRecord(schema.properties)) {
    const required = Array.isArray(schema.required) ? schema.required.map(String) : [];
    if (required.some(key => !(key in value))) return false;
    for (const [key, childSchema] of Object.entries(schema.properties)) if (key in value && !matchesJsonSchema(value[key], childSchema as Json)) return false;
  }
  if (schema.type === "array" && Array.isArray(value) && schema.items) return value.every(item => matchesJsonSchema(item, schema.items as Json));
  return true;
}

function finalValues(node: FlowNode): Json[] {
  const values: Json[] = [];
  visitFlowNodes(node, candidate => { if (candidate.kind === "final") values.push(candidate.value ?? null); });
  return values;
}

export function validateFlowProgramIR(program: FlowProgramIR): string[] {
  const issues: string[] = [];
  const seenNodeIds = new Set<string>();
  const visit = (rawNode: unknown, path: string) => {
    if (!isRecord(rawNode)) { issues.push(`${path}: node must be an object`); return; }
    const node = rawNode as unknown as FlowNode;
    if (typeof node.nodeId !== "string" || !node.nodeId.trim()) issues.push(`${path}: missing nodeId`);
    else if (seenNodeIds.has(node.nodeId)) issues.push(`${path}: duplicate nodeId ${node.nodeId}`);
    else seenNodeIds.add(node.nodeId);
    if (typeof node.kind !== "string" || !node.kind.trim()) { issues.push(`${path}: missing kind`); return; }
    if (!FLOW_NODE_KINDS.has(node.kind)) { issues.push(`${path}: unknown kind ${node.kind}`); return; }

    if ((node.kind === "call" || node.kind === "send" || node.kind === "spawn")) {
      if (typeof node.target !== "string" || !node.target.trim()) issues.push(`${path}: missing target`);
      if (node.mode !== undefined && !SESSION_MODES.has(node.mode)) issues.push(`${path}: invalid mode ${node.mode}`);
      return;
    }
    if (node.kind === "await") {
      if ((node as AwaitNode).timeoutMs !== undefined && (!Number.isFinite((node as AwaitNode).timeoutMs) || ((node as AwaitNode).timeoutMs ?? 0) < 0)) issues.push(`${path}: timeoutMs must be a non-negative number`);
      return;
    }
    if (node.kind === "sequence") {
      if (!isFlowNodeArray((node as SequenceNode).steps)) { issues.push(`${path}.steps: must be an array of nodes`); return; }
      (node as SequenceNode).steps.forEach((child, index) => visit(child, `${path}.steps[${index}]`));
      return;
    }
    if (node.kind === "parallel") {
      if (!isFlowNodeArray((node as ParallelNode).branches)) { issues.push(`${path}.branches: must be an array of nodes`); return; }
      if (node.mode !== undefined && !PARALLEL_MODES.has(node.mode)) issues.push(`${path}: invalid parallel mode ${node.mode}`);
      if (node.quorum !== undefined && (!Number.isInteger(node.quorum) || node.quorum < 1)) issues.push(`${path}: quorum must be a positive integer`);
      (node as ParallelNode).branches.forEach((child, index) => visit(child, `${path}.branches[${index}]`));
      return;
    }
    if (node.kind === "map") {
      if (!isRecord((node as MapNode).body)) issues.push(`${path}.body: must be a node`);
      else visit((node as MapNode).body, `${path}.body`);
      return;
    }
    if (node.kind === "reduce") {
      if ((node as ReduceNode).inputs !== undefined && !Array.isArray((node as ReduceNode).inputs)) issues.push(`${path}.inputs: must be an array when present`);
      if (!isRecord((node as ReduceNode).reducer)) issues.push(`${path}.reducer: must be a node`);
      else visit((node as ReduceNode).reducer, `${path}.reducer`);
      return;
    }
    if (node.kind === "branch") {
      if (!isRecord((node as BranchNode).then)) issues.push(`${path}.then: must be a node`);
      else visit((node as BranchNode).then, `${path}.then`);
      if ((node as BranchNode).else !== undefined) {
        if (!isRecord((node as BranchNode).else)) issues.push(`${path}.else: must be a node`);
        else visit((node as BranchNode).else, `${path}.else`);
      }
      return;
    }
    if (node.kind === "loop" || node.kind === "guard") {
      if (!isRecord((node as LoopNode | GuardNode).body)) issues.push(`${path}.body: must be a node`);
      else visit((node as LoopNode | GuardNode).body, `${path}.body`);
      if (node.kind === "loop" && (node as LoopNode).maxIterations !== undefined && (!Number.isInteger((node as LoopNode).maxIterations) || ((node as LoopNode).maxIterations ?? 0) < 0)) issues.push(`${path}: maxIterations must be a non-negative integer`);
      return;
    }
    if (node.kind === "context") {
      if (!CONTEXT_OPS.has((node as ContextNode).op)) issues.push(`${path}: invalid context op ${(node as ContextNode).op}`);
      return;
    }
  };
  if (!isRecord(program)) return ["program must be an object"];
  if (typeof program.programId !== "string" || !program.programId.trim()) issues.push("programId is required");
  if (!Number.isInteger(program.version) || program.version < 1) issues.push("version must be a positive integer");
  visit(program.root, "root");
  return issues;
}

export function typecheckFlowProgramIR(program: FlowProgramIR): string[] {
  const issues = validateFlowProgramIR(program);
  if (issues.length) return issues;
  if (program.outputSchema !== undefined) {
    const finals = finalValues(program.root);
    for (const [index, value] of finals.entries()) if (!matchesJsonSchema(value, program.outputSchema)) issues.push(`root.final[${index}]: value does not match outputSchema`);
  }
  return issues;
}

export function policyCheckFlowProgramIR(program: FlowProgramIR, policy: FlowIrPolicy = {}): string[] {
  const issues = validateFlowProgramIR(program);
  if (issues.length) return issues;
  const allowedKinds = policy.allowedNodeKinds ? new Set(policy.allowedNodeKinds) : undefined;
  const deniedKinds = new Set(policy.deniedNodeKinds ?? []);
  const allowedTargets = policy.allowedTargets ? new Set(policy.allowedTargets) : undefined;
  const deniedTargets = new Set(policy.deniedTargets ?? []);
  let count = 0;
  visitFlowNodes(program.root, (node, path) => {
    count += 1;
    if (allowedKinds && !allowedKinds.has(node.kind)) issues.push(`${path}: node kind ${node.kind} is not allowed by policy`);
    if (deniedKinds.has(node.kind)) issues.push(`${path}: node kind ${node.kind} is denied by policy`);
    if ((node.kind === "call" || node.kind === "send" || node.kind === "spawn")) {
      if (allowedTargets && !allowedTargets.has(node.target)) issues.push(`${path}: target ${node.target} is not allowed by policy`);
      if (deniedTargets.has(node.target)) issues.push(`${path}: target ${node.target} is denied by policy`);
      if (policy.allowFreshSessions === false && node.mode === "fresh") issues.push(`${path}: fresh session mode is denied by policy`);
    }
    if (node.kind === "loop" && policy.maxLoopIterations !== undefined && (node.maxIterations ?? 1) > policy.maxLoopIterations) issues.push(`${path}: maxIterations ${(node.maxIterations ?? 1)} exceeds policy maxLoopIterations ${policy.maxLoopIterations}`);
    if (node.kind === "parallel" && policy.maxParallelFanout !== undefined && node.branches.length > policy.maxParallelFanout) issues.push(`${path}: fanout ${node.branches.length} exceeds policy maxParallelFanout ${policy.maxParallelFanout}`);
  });
  if (policy.maxNodes !== undefined && count > policy.maxNodes) issues.push(`program: node count ${count} exceeds policy maxNodes ${policy.maxNodes}`);
  return issues;
}
