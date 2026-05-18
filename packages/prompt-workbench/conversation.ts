type ContentBlock = {
  type?: string;
  text?: string;
  name?: string;
  arguments?: Record<string, unknown>;
};

type SessionEntry = {
  type: string;
  message?: {
    role?: string;
    content?: unknown;
  };
};

function truncateLine(value: string, max = 700): string {
  const oneLine = value.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

export function extractTextParts(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  const textParts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const block = part as ContentBlock;
    if (block.type === "text" && typeof block.text === "string") textParts.push(block.text);
  }
  return textParts;
}

export function extractToolCallLines(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const toolCalls: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const block = part as ContentBlock;
    if (block.type !== "toolCall" || typeof block.name !== "string") continue;
    toolCalls.push(`Assistant tool call: ${block.name}(${truncateLine(JSON.stringify(block.arguments ?? {}), 500)})`);
  }
  return toolCalls;
}

export function buildConversationTextTail(entries: SessionEntry[], opts?: { maxChars?: number; maxMessages?: number; includeToolCalls?: boolean }): string {
  const maxChars = opts?.maxChars ?? 25_000;
  const maxMessages = opts?.maxMessages ?? 20;
  const includeToolCalls = opts?.includeToolCalls ?? true;

  const sections: string[] = [];
  let total = 0;
  let kept = 0;

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.type !== "message" || !entry.message?.role) continue;
    const role = entry.message.role;
    const isUser = role === "user";
    const isAssistant = role === "assistant";
    if (!isUser && !isAssistant) continue;

    const textParts = extractTextParts(entry.message.content);
    const toolLines = includeToolCalls && isAssistant ? extractToolCallLines(entry.message.content) : [];
    const messageText = textParts.join("\n").trim();
    const lines: string[] = [];
    if (messageText) lines.push(`${isUser ? "User" : "Assistant"}: ${messageText}`);
    if (toolLines.length > 0) lines.push(...toolLines);
    if (lines.length === 0) continue;

    const section = lines.join("\n");
    const projected = total + section.length + 2;
    if (kept >= maxMessages || projected > maxChars) break;
    sections.unshift(section);
    total = projected;
    kept++;
  }

  return sections.join("\n\n");
}

export function getLastAssistantMessage(entries: SessionEntry[], maxChars: number): string {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.type !== "message" || entry.message?.role !== "assistant") continue;
    const text = extractTextParts(entry.message.content).join("\n").trim();
    if (!text) continue;
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n[truncated]` : text;
  }
  return "";
}
