import { randomUUID } from "node:crypto";
import type { Json } from "../../types";
import type { PamExecutionLog } from "../execution-log";
import { DurableBudgetService, type BudgetCounters } from "./budget";
import { buildDurableExecutionIndex } from "./projectors";
import type { AgentSessionBindingProjection, ContextHandleProjection, DurableExecutionIndex } from "./types";

export type AgentSessionSelectionMode = "fresh" | "continue" | "fork" | "auto";
export type ContextHandleKind = "session" | "artifact" | "file" | "memory" | "run" | string;

export interface SelectAgentSessionOptions {
  bindingId?: string;
  nodeRunId?: string;
  agentId?: string;
  mode?: AgentSessionSelectionMode;
  sessionId?: string;
  sessionFile?: string;
  sessionPath?: string;
  forkedFromSessionId?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface CreateContextHandleOptions {
  handleId?: string;
  nodeRunId?: string;
  kind?: ContextHandleKind;
  sourceRef?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export function defaultRlmChildSessionSelection(agentId?: string): Pick<SelectAgentSessionOptions, "agentId" | "mode" | "metadata"> {
  return { agentId, mode: "fresh", metadata: { standardBehavior: "rlm", defaultChildContext: "fresh" } as Json };
}

export interface ContextOperationOptions {
  nodeRunId?: string;
  as?: string;
  query?: string;
  range?: Json;
  chunkId?: string;
  resultRef?: string;
  resultRefs?: string[];
  bytesRead?: number;
  metadata?: Json;
  budgetLedgerId?: string;
  budgetDelta?: BudgetCounters;
  eventId?: string;
  timestamp?: string;
}

function json(value: unknown): Json | undefined { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as Json; }

export class DurableSessionContextService {
  private readonly budgets: DurableBudgetService;
  constructor(private readonly log: PamExecutionLog, budgets?: DurableBudgetService) { this.budgets = budgets ?? new DurableBudgetService(log); }

  async selectAgentSession(programRunId: string, options: SelectAgentSessionOptions = {}): Promise<AgentSessionBindingProjection> {
    const bindingId = options.bindingId ?? `session-binding-${randomUUID()}`;
    const sessionFile = options.sessionFile ?? options.sessionPath;
    const payload = {
      programRunId,
      bindingId,
      agentId: options.agentId,
      mode: options.mode ?? "auto",
      sessionId: options.sessionId,
      sessionFile,
      sessionPath: options.sessionPath,
      forkedFromSessionId: options.forkedFromSessionId,
      metadata: options.metadata
    } as Json;
    const eventId = options.eventId ?? `${programRunId}:agent_session.selected:${bindingId}`;
    await this.log.append("pam.agent_session.selected", payload, {
      eventId,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId }
    });
    return { bindingId, programRunId, nodeRunId: options.nodeRunId, agentId: options.agentId, mode: options.mode ?? "auto", sessionId: options.sessionId, sessionFile, forkedFromSessionId: options.forkedFromSessionId, selectedAt: options.timestamp ?? new Date().toISOString(), eventId, metadata: options.metadata };
  }

  async createContextHandle(programRunId: string, options: CreateContextHandleOptions = {}): Promise<ContextHandleProjection> {
    const handleId = options.handleId ?? `context-${randomUUID()}`;
    const payload = { programRunId, handleId, kind: options.kind ?? "memory", sourceRef: options.sourceRef, metadata: options.metadata } as Json;
    const eventId = options.eventId ?? `${programRunId}:context_handle.created:${handleId}`;
    await this.log.append("pam.context_handle.created", payload, {
      eventId,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId }
    });
    return { handleId, programRunId, nodeRunId: options.nodeRunId, kind: options.kind ?? "memory", sourceRef: options.sourceRef, createdAt: options.timestamp ?? new Date().toISOString(), updatedAt: options.timestamp ?? new Date().toISOString(), operations: [], metadata: options.metadata };
  }

  async searchContext(programRunId: string, handleId: string, options: ContextOperationOptions & { query: string }): Promise<void> {
    await this.recordContextOperation("pam.context_handle.searched", programRunId, handleId, options);
  }

  async sliceContext(programRunId: string, handleId: string, options: ContextOperationOptions & { range: Json }): Promise<void> {
    await this.recordContextOperation("pam.context_handle.sliced", programRunId, handleId, options);
  }

  async chunkContext(programRunId: string, handleId: string, options: ContextOperationOptions = {}): Promise<void> {
    await this.recordContextOperation("pam.context_handle.chunked", programRunId, handleId, options);
  }

  async peekContext(programRunId: string, handleId: string, options: ContextOperationOptions = {}): Promise<void> {
    await this.recordContextOperation("pam.context_handle.peeked", programRunId, handleId, options);
  }

  async recordContextOperation(eventType: "pam.context_handle.searched" | "pam.context_handle.sliced" | "pam.context_handle.chunked" | "pam.context_handle.peeked", programRunId: string, handleId: string, options: ContextOperationOptions = {}): Promise<void> {
    const bytesRead = options.bytesRead ?? 0;
    const budgetDelta = options.budgetDelta ?? (bytesRead > 0 ? { contextReads: 1, contextBytes: bytesRead } : { contextReads: 1 });
    await this.budgets.consume(programRunId, budgetDelta, { ledgerId: options.budgetLedgerId, nodeRunId: options.nodeRunId, primitive: "context", metadata: { handleId, eventType } as Json });
    await this.log.append(eventType, { programRunId, handleId, as: options.as, query: options.query, range: json(options.range), chunkId: options.chunkId, resultRef: options.resultRef, resultRefs: options.resultRefs, bytesRead, metadata: options.metadata }, {
      eventId: options.eventId ?? `${programRunId}:${eventType}:${handleId}:${randomUUID()}`,
      timestamp: options.timestamp,
      causality: { programRunId, nodeRunId: options.nodeRunId }
    });
  }

  async rebuildIndex(): Promise<DurableExecutionIndex> {
    return buildDurableExecutionIndex(await this.log.read({ branch: "active", eventTypePrefix: "pam." }));
  }
}
