export const DEFAULT_ARG_SCALAR_PREVIEW_CHARS = 600;
export const DEFAULT_RESULT_PREVIEW_LINES = 16;
export const DEFAULT_RESULT_PREVIEW_CHARS = 2000;

export function style(theme: unknown, token: string, text: string): string {
  const fg = (theme as { fg?: (name: string, value: string) => string } | undefined)?.fg;
  return typeof fg === "function" ? fg(token, text) : text;
}

export function bold(theme: unknown, text: string): string {
  const boldFn = (theme as { bold?: (value: string) => string } | undefined)?.bold;
  return typeof boldFn === "function" ? boldFn(text) : text;
}

export function safeJson(value: unknown, space?: number): string {
  try {
    return JSON.stringify(value, null, space) ?? String(value);
  } catch {
    return String(value);
  }
}

export function oneLine(value: unknown): string {
  return (typeof value === "string" ? value : safeJson(value)).replace(/\s+/g, " ").trim();
}

export function compactValue(value: unknown, max = 100): string {
  const text = typeof value === "string" ? value : safeJson(value);
  if (max <= 0) return "";
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

export function valueSize(value: unknown): string | undefined {
  const text = typeof value === "string" ? value : safeJson(value);
  if (text.length < 512) return undefined;
  if (text.length < 1024) return `${text.length}B`;
  return `${(text.length / 1024).toFixed(1)}KB`;
}

export function previewLines(text: string, maxLines = DEFAULT_RESULT_PREVIEW_LINES, maxChars = DEFAULT_RESULT_PREVIEW_CHARS): string[] {
  const trimmed = text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
  const rawLines = trimmed.split("\n");
  const shown = rawLines.slice(0, maxLines);
  const omittedByLine = rawLines.length > maxLines ? rawLines.length - maxLines : 0;
  const omittedByChar = text.length > maxChars;
  const suffix = omittedByLine || omittedByChar
    ? `  … ${[
      omittedByLine ? `${omittedByLine} more line(s)` : undefined,
      omittedByChar ? `${text.length - maxChars} more char(s)` : undefined
    ].filter(Boolean).join(", ")} omitted`
    : undefined;
  return [...shown.map(line => `  ${line}`), suffix].filter((line): line is string => Boolean(line));
}

export function compactArgValue(value: unknown, max = 90): string {
  const size = valueSize(value);
  const text = compactValue(oneLine(value), max);
  return size ? `${size} ${text}` : text;
}

export function expandedArgLines(key: string, value: unknown, maxLines = 12): string[] {
  const size = valueSize(value);
  if (value === undefined) return [`  ${key}: undefined`];
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
    const text = typeof value === "string" ? value : String(value);
    const preview = text.length > DEFAULT_ARG_SCALAR_PREVIEW_CHARS ? `${text.slice(0, DEFAULT_ARG_SCALAR_PREVIEW_CHARS - 1)}…` : text;
    const rendered = text.includes("\n") ? JSON.stringify(preview) : preview;
    return [`  ${key}: ${size ? `${size} ` : ""}${rendered}`];
  }
  const json = safeJson(value, 2);
  const lines = json.split("\n");
  const shown = lines.slice(0, maxLines);
  const suffix = lines.length > maxLines ? [`    … ${lines.length - maxLines} more line(s)`] : [];
  return [`  ${key}: ${size ? `${size} JSON` : ""}`, ...shown.map(line => `    ${line}`), ...suffix];
}

export function tableCell(value: unknown, max = 28): string {
  return compactValue(oneLine(value ?? ""), max);
}

export function entriesByPriority(record: Record<string, unknown>, priority: readonly string[]): [string, unknown][] {
  const entries = Object.entries(record).filter(([, value]) => value !== undefined);
  const rank = new Map(priority.map((key, index) => [key, index]));
  return entries.sort(([a], [b]) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999) || a.localeCompare(b));
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}
