import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

type TextContentBlock = { type: "text"; text: string };
type MessageEntry = {
  type: "message";
  id?: string;
  timestamp?: string;
  message?: {
    role?: string;
    content?: string | Array<TextContentBlock | Record<string, unknown>>;
  };
};

type ExtractedResponse = {
  index: number;
  role: "user" | "assistant";
  entryId?: string;
  timestamp?: string;
  text: string;
};

export default function registerSessionTranscriptExtension(pi: ExtensionAPI) {
  pi.registerCommand("session-responses", {
    description: "Export current session user/assistant text responses to Markdown",
    handler: async (args, ctx) => exportSessionResponses(args, ctx),
  });
}

async function exportSessionResponses(args: string, ctx: ExtensionCommandContext): Promise<void> {
  const parsed = parseArgs(args);
  if (!parsed.ok) {
    notify(ctx, parsed.error, "error");
    return;
  }

  const sessionFile = ctx.sessionManager.getSessionFile();
  const entries = ctx.sessionManager.getEntries();
  const responses = extractResponses(entries);
  const outputPath = resolveOutputPath(parsed.output, ctx);
  const markdown = renderMarkdown({ responses, sessionFile, cwd: ctx.cwd });

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, markdown, "utf8");

  const userCount = responses.filter((response) => response.role === "user").length;
  const assistantCount = responses.filter((response) => response.role === "assistant").length;
  notify(
    ctx,
    `Exported ${responses.length} responses (${userCount} user, ${assistantCount} assistant) to ${outputPath}`,
    "info",
  );
}

function parseArgs(args: string): { ok: true; output?: string } | { ok: false; error: string } {
  const trimmed = args.trim();
  if (!trimmed) return { ok: true };

  if (trimmed === "--help" || trimmed === "-h") {
    return {
      ok: false,
      error: "Usage: /session-responses [output.md]\nExports user and assistant text responses from the current session file.",
    };
  }

  // Keep parsing intentionally simple: the remaining text is the output path, so
  // filenames with spaces work without shell-style quote parsing.
  return { ok: true, output: trimmed };
}

function resolveOutputPath(output: string | undefined, ctx: ExtensionCommandContext): string {
  const filename = output?.trim() || defaultFilename(ctx);
  const normalized = filename.endsWith(".md") ? filename : `${filename}.md`;
  return path.resolve(ctx.cwd, normalized);
}

function defaultFilename(ctx: ExtensionCommandContext): string {
  const sessionName = ctx.sessionManager.getSessionName?.() || undefined;
  const sessionId = ctx.sessionManager.getSessionId?.() || undefined;
  return `${slugify(sessionName || sessionId || "pi-session")}-responses.md`;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "pi-session";
}

function extractResponses(entries: unknown[]): ExtractedResponse[] {
  const responses: ExtractedResponse[] = [];

  for (const entry of entries) {
    if (!isMessageEntry(entry)) continue;

    const message = entry.message;
    if (!message) continue;
    const role = message.role;
    if (role !== "user" && role !== "assistant") continue;

    const text = extractText(message.content).trim();
    if (!text) continue;

    responses.push({
      index: responses.length + 1,
      role,
      entryId: entry.id,
      timestamp: entry.timestamp,
      text,
    });
  }

  return responses;
}

function isMessageEntry(entry: unknown): entry is MessageEntry {
  return typeof entry === "object" && entry !== null && (entry as { type?: unknown }).type === "message";
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .filter((block): block is TextContentBlock => isTextBlock(block))
    .map((block) => block.text)
    .join("\n");
}

function isTextBlock(block: unknown): block is TextContentBlock {
  return (
    typeof block === "object" &&
    block !== null &&
    (block as { type?: unknown }).type === "text" &&
    typeof (block as { text?: unknown }).text === "string"
  );
}

function renderMarkdown(input: { responses: ExtractedResponse[]; sessionFile?: string; cwd: string }): string {
  const userCount = input.responses.filter((response) => response.role === "user").length;
  const assistantCount = input.responses.filter((response) => response.role === "assistant").length;
  const parts: string[] = [];

  parts.push("# Pi session user/assistant responses");
  parts.push("");
  if (input.sessionFile) parts.push(`Source: \`${input.sessionFile}\``);
  parts.push(`Working directory: \`${input.cwd}\``);
  parts.push("");
  parts.push(`Extracted ${input.responses.length} responses (${userCount} user, ${assistantCount} assistant).`);
  parts.push("");
  parts.push(
    "Only `message` entries with role `user` or `assistant` are included. Assistant thinking blocks, tool calls, tool results, bash executions, and other session entries are omitted.",
  );
  parts.push("");

  for (const response of input.responses) {
    const label = response.role === "user" ? "User Response" : "Assistant Response";
    parts.push(`## ${response.index}. ${label}`);
    parts.push("");
    if (response.entryId) parts.push(`- entry: \`${response.entryId}\``);
    if (response.timestamp) parts.push(`- timestamp: \`${response.timestamp}\``);
    parts.push("");
    parts.push(response.text);
    parts.push("");
  }

  return parts.join("\n");
}

function notify(ctx: ExtensionCommandContext, message: string, level: "info" | "warning" | "error"): void {
  ctx.ui?.notify?.(message, level);
}
