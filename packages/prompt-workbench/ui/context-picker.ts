import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { ContextSource } from "../types";
import { describeContextSources, estimateContextChars } from "../context";

function cloneSources(sources: ContextSource[]): ContextSource[] {
  return sources.map((source) => ({ ...source } as ContextSource));
}

export async function editContextPicker(ctx: ExtensionCommandContext, sources: ContextSource[]): Promise<ContextSource[]> {
  if (!ctx.hasUI) return sources;
  const next = cloneSources(sources);
  while (true) {
    const sessionTail = next.find((source) => source.type === "session-tail") as Extract<ContextSource, { type: "session-tail" }> | undefined;
    let lastAssistant = next.find((source) => source.type === "last-assistant-message") as Extract<ContextSource, { type: "last-assistant-message" }> | undefined;
    const choice = await ctx.ui.select("Context sources", [
      `${sessionTail?.enabled ? "✓" : "☐"} Session tail`,
      "Set session max messages",
      "Set session max chars",
      `${sessionTail?.includeToolCalls ? "✓" : "☐"} Include tool-call summaries`,
      `${lastAssistant?.enabled ? "✓" : "☐"} Last assistant message`,
      "Set last assistant max chars",
      "Add manual snippet",
      "Toggle manual snippet",
      "Done",
    ]);
    if (!choice || choice === "Done") return next;

    if (choice.includes("Session tail") && sessionTail) sessionTail.enabled = !sessionTail.enabled;
    else if (choice.startsWith("Set session max messages") && sessionTail) {
      const value = await ctx.ui.input("Max session messages", String(sessionTail.maxMessages));
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) sessionTail.maxMessages = Math.floor(parsed);
    } else if (choice.startsWith("Set session max chars") && sessionTail) {
      const value = await ctx.ui.input("Max session chars", String(sessionTail.maxChars));
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) sessionTail.maxChars = Math.floor(parsed);
    } else if (choice.includes("Include tool-call") && sessionTail) sessionTail.includeToolCalls = !sessionTail.includeToolCalls;
    else if (choice.includes("Last assistant message")) {
      if (!lastAssistant) {
        lastAssistant = { id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 };
        next.push(lastAssistant);
      } else lastAssistant.enabled = !lastAssistant.enabled;
    } else if (choice === "Set last assistant max chars") {
      if (!lastAssistant) {
        lastAssistant = { id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 };
        next.push(lastAssistant);
      }
      const value = await ctx.ui.input("Last assistant max chars", String(lastAssistant.maxChars));
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) lastAssistant.maxChars = Math.floor(parsed);
    }
    else if (choice === "Add manual snippet") {
      const title = (await ctx.ui.input("Snippet title", "Manual context"))?.trim();
      if (!title) continue;
      const text = await ctx.ui.editor(title, "");
      if (text?.trim()) next.push({ id: `manual-${Date.now().toString(36)}`, type: "manual-snippet", enabled: true, title, text: text.trim() });
    } else if (choice === "Toggle manual snippet") {
      const snippets = next.filter((source) => source.type === "manual-snippet") as Array<Extract<ContextSource, { type: "manual-snippet" }>>;
      if (snippets.length === 0) {
        ctx.ui.notify("No manual snippets.", "warning");
        continue;
      }
      const labels = snippets.map((source) => `${source.enabled ? "✓" : "☐"} ${source.title}`);
      const selected = await ctx.ui.select("Manual snippets", labels);
      if (selected) snippets[labels.indexOf(selected)]!.enabled = !snippets[labels.indexOf(selected)]!.enabled;
    }
    ctx.ui.notify(`${describeContextSources(next)} • estimated max ${estimateContextChars(next)} chars`, "info");
  }
}
