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

export function stringifyBounded(value: unknown, maxChars = DEFAULT_MAX_CHARS): { text: string; truncated: boolean; omittedChars: number } {
  const seen = new WeakSet<object>();
  const text = JSON.stringify(
    value,
    (_key, nested) => {
      if (typeof nested === "bigint") return nested.toString();
      if (typeof nested === "object" && nested !== null) {
        if (seen.has(nested)) return "[Circular]";
        seen.add(nested);
      }
      return nested;
    },
    2,
  ) ?? "null";
  return truncateText(text, maxChars);
}
