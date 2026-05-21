const DEFAULT_MAX_CHARS = 12_000;

export function textContent(text: string) {
  return [{ type: "text" as const, text }];
}

export function truncateText(text: string, maxChars = DEFAULT_MAX_CHARS): { text: string; truncated: boolean; omittedChars: number } {
  if (text.length <= maxChars) return { text, truncated: false, omittedChars: 0 };
  return { text: `${text.slice(0, maxChars)}\n… [truncated ${text.length - maxChars} chars]`, truncated: true, omittedChars: text.length - maxChars };
}

export function formatList(items: string[], empty: string): string {
  if (items.length === 0) return empty;
  return items.map((item) => `- ${item}`).join("\n");
}
