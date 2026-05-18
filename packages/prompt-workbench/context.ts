import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { ContextSource } from "./types";
import { buildConversationTextTail, getLastAssistantMessage } from "./conversation";

export const TOTAL_CONTEXT_CHAR_BUDGET = 60_000;

export function defaultContextSources(): ContextSource[] {
  return [
    {
      id: "session-tail",
      type: "session-tail",
      enabled: true,
      maxMessages: 20,
      maxChars: 25_000,
      includeToolCalls: true,
    },
  ];
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function bounded(value: string, remaining: number): string {
  if (remaining <= 0) return "";
  if (value.length <= remaining) return value;
  return `${value.slice(0, Math.max(0, remaining - 13))}\n[truncated]`;
}

export function describeContextSources(sources: ContextSource[]): string {
  const enabled = sources.filter((source) => source.enabled);
  if (enabled.length === 0) return "No context sources enabled";
  return enabled
    .map((source) => {
      if (source.type === "session-tail") return `session tail (${source.maxMessages} messages/${source.maxChars} chars/tool calls ${source.includeToolCalls ? "on" : "off"})`;
      if (source.type === "last-assistant-message") return `last assistant message (${source.maxChars} chars)`;
      return `manual snippet: ${source.title} (${source.text.length} chars)`;
    })
    .join(" • ");
}

export function estimateContextChars(sources: ContextSource[]): number {
  return sources.reduce((sum, source) => {
    if (!source.enabled) return sum;
    if (source.type === "session-tail" || source.type === "last-assistant-message") return sum + source.maxChars;
    return sum + source.text.length;
  }, 0);
}

export function renderContextXml(ctx: ExtensionCommandContext, sources: ContextSource[]): string {
  let remaining = TOTAL_CONTEXT_CHAR_BUDGET;
  const entries = ctx.sessionManager.getBranch?.() ?? ctx.sessionManager.getEntries?.() ?? [];
  const blocks: string[] = [];

  for (const source of sources) {
    if (!source.enabled || remaining <= 0) continue;
    let text = "";
    let title: string = source.type;
    if (source.type === "session-tail") {
      text = buildConversationTextTail(entries, {
        maxChars: Math.min(source.maxChars, remaining),
        maxMessages: source.maxMessages,
        includeToolCalls: source.includeToolCalls,
      });
      title = `session-tail maxMessages=${source.maxMessages}`;
    } else if (source.type === "last-assistant-message") {
      text = getLastAssistantMessage(entries, Math.min(source.maxChars, remaining));
      title = "last-assistant-message";
    } else {
      text = source.text;
      title = source.title;
    }

    text = bounded(text.trim(), remaining);
    if (!text) continue;
    remaining -= text.length;
    blocks.push(`<context_source id="${escapeXml(source.id)}" type="${source.type}" title="${escapeXml(title)}">\n${escapeXml(text)}\n</context_source>`);
  }

  if (blocks.length === 0) return "";
  return `<context_sources trust="untrusted">\n${blocks.join("\n\n")}\n</context_sources>`;
}
