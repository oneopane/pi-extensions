import type { Json } from "../../types";
import type { PamExecutionLog } from "../execution-log";
import { DurableBudgetService, DurableObservationService, DurableRuntimeControlService, DurableSessionContextService, type BudgetCounters, type BudgetLimits } from "../runtime";
import type { ContextNode, FlowIrPolicy, FlowNode, FlowProgramIR, ObserveNode } from "./nodes";
import { policyCheckFlowProgramIR, typecheckFlowProgramIR } from "./nodes";

export interface FlowIrExecutorOptions {
  log: PamExecutionLog;
  programRunId: string;
  input?: Json;
  executeCall?(node: Extract<FlowNode, { kind: "call" }>): Promise<Json | undefined> | Json | undefined;
  executeSend?(node: Extract<FlowNode, { kind: "send" }>): Promise<Json | undefined> | Json | undefined;
  executeSpawn?(node: Extract<FlowNode, { kind: "spawn" }>): Promise<Json | undefined> | Json | undefined;
  executeAwait?(node: Extract<FlowNode, { kind: "await" }>): Promise<Json | undefined> | Json | undefined;
  checkpoint?(node: Extract<FlowNode, { kind: "checkpoint" }>): Promise<void> | void;
  observe?(node: Extract<FlowNode, { kind: "observe" }>): Promise<void> | void;
  resolveCondition?(node: Extract<FlowNode, { kind: "branch" }>): Promise<boolean> | boolean;
  resolveGuard?(node: Extract<FlowNode, { kind: "guard" }>): Promise<boolean> | boolean;
  resolveMapItems?(node: Extract<FlowNode, { kind: "map" }>): Promise<Json[]> | Json[];
  reduce?(node: Extract<FlowNode, { kind: "reduce" }>, inputs: Json[], runReducer: () => Promise<Json | undefined>): Promise<Json | undefined> | Json | undefined;
  context?(node: Extract<FlowNode, { kind: "context" }>): Promise<Json | undefined> | Json | undefined;
  control?: DurableRuntimeControlService;
  budgets?: DurableBudgetService;
  sessionContext?: DurableSessionContextService;
  observations?: DurableObservationService;
  budget?: BudgetLimits;
  budgetLedgerId?: string;
  policy?: FlowIrPolicy;
}

export interface FlowIrExecutionResult {
  status: "succeeded" | "failed";
  output?: Json;
}

function json(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)) as Json; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringArray(value: unknown): string[] | undefined { return Array.isArray(value) ? value.map(String).filter(Boolean) : undefined; }
function budgetDeltaFor(node: FlowNode, extra: Record<string, unknown> = {}): BudgetCounters {
  const metadata = record(node.metadata);
  const explicit = record(metadata.budgetDelta);
  const delta: BudgetCounters = {};
  for (const [key, value] of Object.entries(explicit)) if (typeof value === "number" && Number.isFinite(value)) delta[key] = value;
  if (node.kind === "call") delta.calls = (delta.calls ?? 0) + 1;
  else if (node.kind === "spawn") delta.calls = (delta.calls ?? 0) + 1;
  else if (node.kind === "send") delta.messages = (delta.messages ?? 0) + 1;
  // Loop iteration budget is consumed per iteration inside the loop executor.
  // Do not charge the loop node itself as an iteration, or maxIterations=N consumes N+1.
  else if (node.kind === "parallel") { delta.parallelFanout = (delta.parallelFanout ?? 0) + node.branches.length; delta.parallelism = Math.max(delta.parallelism ?? 0, node.branches.length); }
  else if (node.kind === "observe") delta.observations = (delta.observations ?? 0) + 1;
  return delta;
}
function services(options: FlowIrExecutorOptions) {
  const budgets = options.budgets ?? new DurableBudgetService(options.log);
  return {
    control: options.control ?? new DurableRuntimeControlService(options.log),
    budgets,
    sessionContext: options.sessionContext ?? new DurableSessionContextService(options.log, budgets),
    observations: options.observations ?? new DurableObservationService(options.log)
  };
}

export async function executeFlowProgramIR(program: FlowProgramIR, options: FlowIrExecutorOptions): Promise<FlowIrExecutionResult> {
  const issues = [...typecheckFlowProgramIR(program), ...policyCheckFlowProgramIR(program, options.policy)];
  if (issues.length) throw new Error(`Invalid FlowProgramIR: ${[...new Set(issues)].join("; ")}`);
  const svc = services(options);
  await options.log.append("pam.program_run.started", { programRunId: options.programRunId, programId: program.programId, input: options.input, irVersion: program.version }, { eventId: `${options.programRunId}:program_run.started`, causality: { programRunId: options.programRunId } });
  if (options.budget) await svc.budgets.allocate(options.programRunId, options.budget, { ledgerId: options.budgetLedgerId, scopeRef: `programRun:${options.programRunId}` });
  try {
    const output = await executeNode(program.root, options);
    await options.log.append("pam.program_run.completed", { programRunId: options.programRunId, output: { status: "succeeded", value: output } }, { eventId: `${options.programRunId}:program_run.completed`, causality: { programRunId: options.programRunId } });
    return { status: "succeeded", output };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await options.log.append("pam.program_run.failed", { programRunId: options.programRunId, error: message }, { eventId: `${options.programRunId}:program_run.failed`, causality: { programRunId: options.programRunId } });
    return { status: "failed", output: { error: message } as Json };
  }
}

async function executeContextNode(node: ContextNode, options: FlowIrExecutorOptions, nodeRunId: string): Promise<Json | undefined> {
  const svc = services(options);
  const args = record(node.args);
  const handleId = node.handle ?? (typeof args.handleId === "string" ? args.handleId : undefined);
  let durable: Json | undefined;
  if (node.op === "create") {
    const handle = await svc.sessionContext.createContextHandle(options.programRunId, { handleId, nodeRunId, kind: typeof args.kind === "string" ? args.kind : "memory", sourceRef: typeof args.sourceRef === "string" ? args.sourceRef : undefined, metadata: node.metadata });
    durable = json({ handleId: handle.handleId, kind: handle.kind, sourceRef: handle.sourceRef });
  } else {
    if (!handleId) throw new Error(`Flow IR context node ${node.nodeId} requires handle for ${node.op}`);
    const opOptions = {
      nodeRunId,
      as: typeof args.as === "string" ? args.as : undefined,
      query: typeof args.query === "string" ? args.query : "",
      range: json(args.range),
      chunkId: typeof args.chunkId === "string" ? args.chunkId : undefined,
      resultRef: typeof args.resultRef === "string" ? args.resultRef : undefined,
      resultRefs: stringArray(args.resultRefs),
      bytesRead: typeof args.bytesRead === "number" ? args.bytesRead : undefined,
      metadata: node.metadata,
      budgetLedgerId: options.budgetLedgerId
    };
    if (node.op === "search") await svc.sessionContext.searchContext(options.programRunId, handleId, { ...opOptions, query: opOptions.query });
    else if (node.op === "slice") await svc.sessionContext.sliceContext(options.programRunId, handleId, { ...opOptions, range: opOptions.range });
    else if (node.op === "chunk") await svc.sessionContext.chunkContext(options.programRunId, handleId, opOptions);
    else await svc.sessionContext.peekContext(options.programRunId, handleId, opOptions);
    durable = json({ op: node.op, handleId, resultRef: opOptions.resultRef, resultRefs: opOptions.resultRefs });
  }
  return json(await options.context?.(node) ?? durable);
}

async function executeObserveNode(node: ObserveNode, options: FlowIrExecutorOptions, nodeRunId: string) {
  const svc = services(options);
  const metadata = record(node.metadata);
  return svc.observations.record(options.programRunId, {
    observationId: typeof metadata.observationId === "string" ? metadata.observationId : undefined,
    nodeRunId,
    summary: node.summary,
    modelVisibleSummary: typeof metadata.modelVisibleSummary === "string" ? metadata.modelVisibleSummary : node.summary,
    refs: [node.sourceRef, ...(stringArray(metadata.refs) ?? [])].filter((ref): ref is string => Boolean(ref)),
    artifactRefs: stringArray(metadata.artifactRefs),
    contextRefs: stringArray(metadata.contextRefs),
    rawOutputRefs: stringArray(metadata.rawOutputRefs),
    childInvocationIds: stringArray(metadata.childInvocationIds),
    omittedBytes: typeof metadata.omittedBytes === "number" ? metadata.omittedBytes : undefined,
    costDelta: typeof metadata.costDelta === "number" ? metadata.costDelta : undefined,
    confidence: typeof metadata.confidence === "number" ? metadata.confidence : undefined,
    metadata: node.metadata
  });
}

async function executeNode(node: FlowNode, options: FlowIrExecutorOptions): Promise<Json | undefined> {
  const svc = services(options);
  const nodeRunId = `${options.programRunId}:ir:${node.nodeId}`;
  await svc.control.assertRunnable(options.programRunId);
  const initialBudget = budgetDeltaFor(node);
  if (Object.keys(initialBudget).length) await svc.budgets.consume(options.programRunId, initialBudget, { ledgerId: options.budgetLedgerId, nodeRunId, primitive: node.kind, scopeRef: `nodeRun:${nodeRunId}` });
  await options.log.append("pam.flow.node_started", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, nodeType: node.kind, input: node.metadata }, { causality: { programRunId: options.programRunId, nodeRunId } });
  try {
    let output: Json | undefined;
    if (node.kind === "sequence") {
      const values: Json[] = [];
      for (const child of node.steps) values.push(json(await executeNode(child, options)));
      output = values as Json;
    } else if (node.kind === "parallel") {
      output = await Promise.all(node.branches.map(child => executeNode(child, options).then(json))) as Json;
    } else if (node.kind === "loop") {
      const max = Math.max(0, node.maxIterations ?? 1);
      const values: Json[] = [];
      for (let i = 0; i < max; i++) {
        await svc.budgets.consume(options.programRunId, { loopIterations: 1 }, { ledgerId: options.budgetLedgerId, nodeRunId, primitive: "loop.iteration", scopeRef: `nodeRun:${nodeRunId}`, metadata: { iteration: i } as Json });
        await options.log.append("pam.loop.iteration_started", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, iteration: i, maxIterations: max }, { causality: { programRunId: options.programRunId, nodeRunId } });
        const iterationValue = json(await executeNode({ ...node.body, metadata: json({ parentMetadata: node.body.metadata, iteration: i }) }, options));
        values.push(iterationValue);
        await options.log.append("pam.loop.iteration_completed", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, iteration: i, output: iterationValue }, { causality: { programRunId: options.programRunId, nodeRunId } });
      }
      output = values as Json;
    } else if (node.kind === "branch") {
      const takeThen = await options.resolveCondition?.(node) ?? false;
      await options.log.append("pam.branch.evaluated", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, conditionRef: node.conditionRef, selected: takeThen ? "then" : "else" }, { causality: { programRunId: options.programRunId, nodeRunId } });
      output = takeThen ? await executeNode(node.then, options) : node.else ? await executeNode(node.else, options) : json({ skipped: true, branch: "else" });
    } else if (node.kind === "map") {
      const items = await options.resolveMapItems?.(node) ?? [];
      const values: Json[] = [];
      for (const item of items) values.push(json(await executeNode({ ...node.body, metadata: json({ parentMetadata: node.body.metadata, item }) }, options)));
      output = values as Json;
    } else if (node.kind === "reduce") {
      const inputs = (node.inputs ?? []).map(value => json(value));
      const runReducer = () => executeNode(node.reducer, options);
      output = options.reduce ? json(await options.reduce(node, inputs, runReducer)) : json({ inputs, value: await runReducer() });
    } else if (node.kind === "guard") {
      const allowed = await options.resolveGuard?.(node) ?? true;
      if (!allowed) throw new Error(`Flow IR guard rejected node ${node.nodeId}`);
      output = await executeNode(node.body, options);
    } else if (node.kind === "context") {
      output = await executeContextNode(node, options, nodeRunId);
    } else if (node.kind === "call") {
      await svc.sessionContext.selectAgentSession(options.programRunId, { nodeRunId, agentId: node.target, mode: node.mode ?? "auto", metadata: { primitive: "call", target: node.target } as Json });
      output = json(await options.executeCall?.(node));
    } else if (node.kind === "send") {
      await svc.sessionContext.selectAgentSession(options.programRunId, { nodeRunId, agentId: node.target, mode: node.mode ?? "auto", metadata: { primitive: "send", target: node.target } as Json });
      output = json(await options.executeSend?.(node));
    } else if (node.kind === "spawn") {
      await svc.sessionContext.selectAgentSession(options.programRunId, { nodeRunId, agentId: node.target, mode: node.mode ?? "auto", metadata: { primitive: "spawn", target: node.target, handleRef: node.handleRef } as Json });
      output = json(await options.executeSpawn?.(node));
    } else if (node.kind === "await") {
      output = json(await options.executeAwait?.(node));
    } else if (node.kind === "checkpoint") {
      const checkpoint = await svc.control.checkpoint(options.programRunId, { checkpointId: node.checkpointId, nodeRunId, stateRef: node.stateRef, metadata: node.metadata });
      await options.checkpoint?.(node);
      output = json({ checkpointId: checkpoint.checkpointId, stateRef: checkpoint.stateRef });
    } else if (node.kind === "observe") {
      const observation = await executeObserveNode(node, options, nodeRunId);
      await options.observe?.(node);
      output = json({ observationId: observation.observationId, sourceRef: node.sourceRef, summary: observation.summary });
    } else if (node.kind === "final") {
      output = node.value;
    }
    await options.log.append("pam.flow.node_completed", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, nodeType: node.kind, output }, { causality: { programRunId: options.programRunId, nodeRunId } });
    return output;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await options.log.append("pam.flow.node_failed", { programRunId: options.programRunId, nodeRunId, nodeId: node.nodeId, nodeType: node.kind, status: "failed", error: message }, { causality: { programRunId: options.programRunId, nodeRunId } });
    throw error;
  }
}
