export interface StructuredOutputToolPayload {
  arguments: unknown;
  index: number;
  raw: unknown;
}

export function extractNamedToolPayloads(assistantMessage: unknown, toolName: string): StructuredOutputToolPayload[] {
  const content = (assistantMessage as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return [];
  const payloads: StructuredOutputToolPayload[] = [];
  content.forEach((part, index) => {
    if ((part as any)?.type === "toolCall" && (part as any)?.name === toolName) {
      payloads.push({ arguments: (part as any).arguments, index, raw: part });
    }
  });
  return payloads;
}

export function extractAssistantText(assistantMessage: unknown): string {
  const content = (assistantMessage as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part: any) => part?.type === "text" && typeof part.text === "string")
    .map((part: any) => part.text)
    .join("\n")
    .trim();
}
