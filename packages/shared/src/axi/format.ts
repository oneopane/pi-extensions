export function okText(text: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text }], details };
}

export function formatNextSteps(lines: string[]): string {
  return lines.length ? `\nnext[${lines.length}]:\n${lines.map((line) => `  ${line}`).join("\n")}` : "";
}

export function clipOneLinePreview(text: string, maxChars: number, full?: boolean): string {
  const oneLine = text.trim().replace(/\s+/g, " ");
  return full || oneLine.length <= maxChars ? oneLine : `${oneLine.slice(0, maxChars)}…`;
}

export function truncateText(text: string, maxChars: number, full?: boolean): { text: string; truncated: boolean } {
  if (full || text.length <= maxChars) return { text, truncated: false };
  return { text: `${text.slice(0, maxChars)}\n... (truncated, ${text.length} chars total; request full=true or larger maxChars)`, truncated: true };
}

export function formatAxiRows(name: string, headers: string[], rows: string[]): string {
  return `${name}[${rows.length}]{${headers.join(",")}}:\n${rows.length ? rows.map((row) => `  ${row}`).join("\n") : "  0 results"}`;
}

export function quoteCell(value: unknown): string {
  return `"${String(value ?? "").replaceAll('"', '\\"')}"`;
}
