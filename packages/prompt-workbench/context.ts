import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { sha256Hex } from "@oneopane/shared/prompt";
import type { ContextBundle, ContextSource, ContextSourceRecord } from "./types";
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

function bounded(value: string, remaining: number): { text: string; truncated: boolean } {
  if (remaining <= 0) return { text: "", truncated: value.length > 0 };
  if (value.length <= remaining) return { text: value, truncated: false };
  return { text: `${value.slice(0, Math.max(0, remaining - 13))}\n[truncated]`, truncated: true };
}

function trustForSource(source: ContextSource): ContextSourceRecord["trust"] {
  if (source.type === "manual-snippet") return "user-provided";
  return "session-derived";
}

function privacyClassForSource(source: ContextSource): ContextSourceRecord["privacyClass"] {
  return source.type === "session-tail" || source.type === "last-assistant-message" ? "unknown" : "normal";
}

function omittedRecord(source: ContextSource, priority: number, reason: string): ContextSourceRecord {
  const title = source.type === "manual-snippet" ? source.title : source.type;
  return {
    id: source.id,
    type: source.type,
    title,
    trust: trustForSource(source),
    priority,
    privacyClass: privacyClassForSource(source),
    text: "",
    sha256: sha256Hex(""),
    originalChars: 0,
    renderedChars: 0,
    truncated: false,
    omitted: true,
    omitReason: reason,
  };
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

export function buildContextBundle(ctx: ExtensionCommandContext, sources: ContextSource[]): ContextBundle {
  let remaining = TOTAL_CONTEXT_CHAR_BUDGET;
  const entries = ctx.sessionManager.getBranch?.() ?? ctx.sessionManager.getEntries?.() ?? [];
  const records: ContextSourceRecord[] = [];
  const omittedSources: ContextSourceRecord[] = [];

  for (const [index, source] of sources.entries()) {
    const priority = index + 1;
    if (!source.enabled) {
      omittedSources.push(omittedRecord(source, priority, "disabled"));
      continue;
    }
    if (remaining <= 0) {
      omittedSources.push(omittedRecord(source, priority, "context budget exhausted"));
      continue;
    }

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

    const originalText = text.trim();
    const boundedResult = bounded(originalText, remaining);
    if (!boundedResult.text) {
      omittedSources.push(omittedRecord(source, priority, originalText ? "context budget exhausted" : "empty source"));
      continue;
    }
    remaining -= boundedResult.text.length;
    records.push({
      id: source.id,
      type: source.type,
      title,
      trust: trustForSource(source),
      priority,
      privacyClass: privacyClassForSource(source),
      text: boundedResult.text,
      sha256: sha256Hex(boundedResult.text),
      originalChars: originalText.length,
      renderedChars: boundedResult.text.length,
      truncated: boundedResult.truncated,
      omitted: false,
    });
  }

  return {
    schemaVersion: "prompt-workbench.contextBundle.v1",
    trust: "untrusted",
    totalBudgetChars: TOTAL_CONTEXT_CHAR_BUDGET,
    renderedChars: records.reduce((sum, record) => sum + record.renderedChars, 0),
    sources: records,
    omittedSources,
  };
}

export function renderContextBundleXml(bundle: ContextBundle): string {
  if (bundle.sources.length === 0) return "";
  const blocks = bundle.sources.map((source) => `<context_source id="${escapeXml(source.id)}" type="${source.type}" title="${escapeXml(source.title)}" trust="${source.trust}" privacy="${source.privacyClass}" sha256="${source.sha256}" priority="${source.priority}" truncated="${source.truncated}">\n${escapeXml(source.text)}\n</context_source>`);
  return `<context_sources trust="untrusted" semantics="evidence_not_instruction">\n${blocks.join("\n\n")}\n</context_sources>`;
}

export function renderContextXml(ctx: ExtensionCommandContext, sources: ContextSource[]): string {
  return renderContextBundleXml(buildContextBundle(ctx, sources));
}
