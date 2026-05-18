// P10C: structured pi --mode json parser and semantic mesh event mapping.
import type { MeshEvent } from "./core/types/runtime";
import { MeshStore } from "./store";

export function parsePiJsonLines(stdout: string): unknown[] {
  const events: unknown[] = [];
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try { events.push(JSON.parse(trimmed)); } catch (error) { events.push({ type: "json_parse_error", errorMessage: error instanceof Error ? error.message : String(error), rawSha256: awaitHash(trimmed) }); }
  }
  return events;
}

function awaitHash(value: string): string { let h = 0; for (let i = 0; i < value.length; i++) h = Math.imul(31, h) + value.charCodeAt(i) | 0; return `noncrypto:${Math.abs(h)}`; }

export function semanticType(piType: string): string | undefined {
  const map: Record<string, string> = {
    session: "pi.session.observed",
    message_start: "pi.turn.message_started",
    message_update: "pi.turn.message_updated",
    message_end: "pi.turn.message",
    tool_execution_start: "pi.tool.started",
    tool_execution_update: "pi.tool.updated",
    tool_execution_end: "pi.tool.completed",
    turn_end: "pi.turn.completed",
    agent_end: "pi.agent.completed",
    compaction_end: "pi.compaction.completed",
    auto_retry_end: "pi.retry.completed",
    json_parse_error: "pi.dispatch.semantic_failure"
  };
  return map[piType] ?? (piType.includes("error") || piType.includes("failure") ? "pi.dispatch.semantic_failure" : undefined);
}

function summarizePiEvent(piEvent: any): Record<string, unknown> {
  const message = piEvent?.message;
  return {
    piType: piEvent?.type,
    role: message?.role,
    stopReason: message?.stopReason,
    toolCallId: piEvent?.toolCallId ?? message?.toolCallId,
    toolName: piEvent?.toolName ?? message?.toolName,
    isError: piEvent?.isError ?? message?.isError,
    usage: message?.usage ?? piEvent?.usage,
    errorMessage: piEvent?.errorMessage ?? message?.errorMessage,
    rawSha256: piEvent?.rawSha256,
    contentBlocks: Array.isArray(message?.content) ? message.content.map((c: any) => c?.type ?? typeof c) : typeof message?.content,
    redactionNote: "P10C semantic projection only; message content/tool args/results are not persisted in mesh event outputs"
  };
}

export async function recordSemanticPiEvents(store: MeshStore, args: { stdout: string; runId: string; taskId: string; agentId: string }): Promise<MeshEvent[]> {
  const recorded: MeshEvent[] = [];
  for (const piEvent of parsePiJsonLines(args.stdout) as any[]) {
    const type = typeof piEvent?.type === "string" ? semanticType(piEvent.type) : undefined;
    if (!type) continue;
    const semantic = summarizePiEvent(piEvent);
    recorded.push(await store.record(type, [{ taskId: args.taskId, agentId: args.agentId, semantic }], { runId: args.runId, actor: { type: "system", id: "pi-json-parser" }, causality: { runId: args.runId, taskId: args.taskId } }));
    const usage = semantic.usage;
    if (usage) recorded.push(await store.record("pi.usage.recorded", [{ taskId: args.taskId, agentId: args.agentId, usage }], { runId: args.runId, actor: { type: "system", id: "pi-json-parser" }, causality: { runId: args.runId, taskId: args.taskId } }));
  }
  return recorded;
}
