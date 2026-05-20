export type ParsedJsonLines = { events: any[]; diagnostics: string[] };

export function parseJsonLines(text: string): any[] {
  return parseJsonLinesWithDiagnostics(text).events;
}

export function parseJsonLinesWithDiagnostics(text: string): ParsedJsonLines {
  const events: any[] = [];
  const diagnostics: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      diagnostics.push(line);
    }
  }
  return { events, diagnostics };
}

export function normalizePiEvent(event: any): any {
  if (!event || typeof event !== "object") return event;
  return JSON.parse(JSON.stringify(event, (key, value) => {
    if (typeof value !== "string") return value;
    if (key.toLowerCase().includes("timestamp") || key === "createdAt" || key === "updatedAt") return "<timestamp>";
    if (key.toLowerCase().includes("session") && value.includes("/")) return "<session-path>";
    return value.replace(/\/var\/folders\/[^\s"]+/g, "<tmp-path>").replace(/\/tmp\/[^\s"]+/g, "<tmp-path>");
  }));
}

export function eventTypes(events: any[]): string[] {
  return events.map(event => event?.type).filter((type): type is string => typeof type === "string");
}

export function containsEventSubsequence(events: any[], expectedTypes: string[]): boolean {
  let index = 0;
  for (const type of eventTypes(events)) if (type === expectedTypes[index]) index += 1;
  return index === expectedTypes.length;
}
