import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentMessage, Id } from "../types";
import { id, now } from "../store";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { ServiceContext } from "./context";

export interface SendMessageRequest { fromAgentId?: Id; toAgentId: Id; subject?: string; body: string; runId?: Id; invocationId?: Id; metadata?: any }

export async function sendMessageService(ctx: ServiceContext, request: SendMessageRequest): Promise<AgentMessage> {
  const repo = new RuntimeRepo(ctx.store);
  const target = await repo.findAgent(request.toAgentId);
  if (!target) throw new Error(`Unknown target agent: ${request.toAgentId}`);
  const at = now();
  const messageId = id("agent-message");
  const bodyPath = join(ctx.store.messagesDir, `${messageId}.txt`);
  await mkdir(ctx.store.messagesDir, { recursive: true });
  await writeFile(bodyPath, request.body, { mode: 0o600 });
  const message: AgentMessage = { messageId, runId: request.runId, invocationId: request.invocationId, fromAgentId: request.fromAgentId, toAgentId: target.agentId, direction: "inbox", status: "sent", subject: request.subject, bodyRef: bodyPath, createdAt: at, updatedAt: at, metadata: request.metadata };
  await repo.createAgentMessage(message);
  await writeFile(join(ctx.store.messagesDir, `${messageId}.json`), `${JSON.stringify(message, null, 2)}\n`);
  await appendFile(join(ctx.store.agentDir(target.agentId), "inbox.jsonl"), `${JSON.stringify(message)}\n`);
  if (request.fromAgentId) await appendFile(join(ctx.store.agentDir(request.fromAgentId), "outbox.jsonl"), `${JSON.stringify(message)}\n`).catch(() => undefined);
  await ctx.store.record("pam.message.sent", [{ messageId, fromAgentId: request.fromAgentId, toAgentId: target.agentId, subject: request.subject, bodyRef: bodyPath }], { runId: request.runId ?? "messages", inputs: [{ fromAgentId: request.fromAgentId, toAgentId: request.toAgentId, subject: request.subject }], causality: { runId: request.runId } });
  return message;
}

export async function readMessageService(ctx: ServiceContext, messageId: Id): Promise<AgentMessage & { body?: string }> {
  const msg = await new RuntimeRepo(ctx.store).markAgentMessage(messageId, "read");
  const body = msg.bodyRef ? await readFile(msg.bodyRef, "utf8").catch(() => undefined) : undefined;
  await ctx.store.record("pam.message.read", [{ messageId }], { runId: msg.runId ?? "messages", inputs: [{ messageId }] });
  return { ...msg, body };
}

export async function ackMessageService(ctx: ServiceContext, messageId: Id): Promise<AgentMessage> {
  const msg = await new RuntimeRepo(ctx.store).markAgentMessage(messageId, "acked");
  await ctx.store.record("pam.message.acked", [{ messageId }], { runId: msg.runId ?? "messages", inputs: [{ messageId }] });
  return msg;
}
