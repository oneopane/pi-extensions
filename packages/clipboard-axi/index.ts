import { spawn } from "node:child_process";
import os from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import { Type } from "typebox";

type ClipboardWriteParams = {
  text: string;
  label?: string;
  dryRun?: boolean;
  maxPreviewChars?: number;
};

type ClipboardCommand = { command: string; args: string[]; stdin?: string };

const MAX_TEXT_BYTES = 1_000_000;
const DEFAULT_PREVIEW_CHARS = 200;
const MAX_PREVIEW_CHARS = 2_000;

export default function registerClipboardAxi(pi: ExtensionAPI) {
  pi.registerTool({
    name: "clipboard_write",
    label: "Clipboard AXI: Write",
    description: "Write explicit user-requested text to the local system clipboard with a bounded preview; does not read clipboard contents.",
    promptSnippet: "Use clipboard_write only when the user explicitly asks to copy generated text to their clipboard.",
    promptGuidelines: [
      "Write-only clipboard tool; it never reads clipboard contents.",
      "Use only for explicit user intent such as 'copy this', 'put it on my clipboard', or 'generate and copy'.",
      "Prefer dryRun:true when unsure or when the clipboard content is large/sensitive.",
      "Text-only; do not use for files, images, HTML clipboard formats, or secrets unless the user explicitly asks.",
    ],
    parameters: Type.Object({
      text: Type.String({ description: "Plain text to place on the system clipboard." }),
      label: Type.Optional(Type.String({ description: "Short human label for the copied content, used only in the result summary." })),
      dryRun: Type.Optional(Type.Boolean({ description: "Preview what would be copied without changing the clipboard." })),
      maxPreviewChars: Type.Optional(Type.Number({ description: "Maximum characters to include in the result preview; clamped to 0..2000." })),
    }),
    execute: async (_id: string, p: ClipboardWriteParams) => {
      const result = await runClipboardWrite(p);
      return okText(formatClipboardWriteResult(result), { tool: "clipboard_write", ...result });
    },
  });

  pi.registerCommand("clipboard", {
    description: "Show Clipboard AXI extension status",
    handler: async (_args, ctx) => ctx.ui.notify("Clipboard AXI loaded. Use clipboard_write to copy explicit user-requested text.", "info"),
  });
}

export async function runClipboardWrite(p: ClipboardWriteParams): Promise<
  | { ok: true; dryRun: boolean; platform: NodeJS.Platform; bytes: number; chars: number; label?: string; preview: string; truncatedPreview: boolean }
  | { ok: false; dryRun: boolean; platform: NodeJS.Platform; bytes: number; chars: number; label?: string; preview: string; truncatedPreview: boolean; error: string }
> {
  const text = typeof p.text === "string" ? p.text : "";
  const bytes = Buffer.byteLength(text, "utf8");
  const previewInfo = preview(text, p.maxPreviewChars);
  const base = { dryRun: p.dryRun === true, platform: process.platform, bytes, chars: [...text].length, label: p.label, ...previewInfo };

  if (bytes > MAX_TEXT_BYTES) return { ok: false, ...base, error: `Refusing to write ${bytes} bytes to clipboard; limit is ${MAX_TEXT_BYTES} bytes.` };
  if (p.dryRun) return { ok: true, ...base };

  const command = resolveClipboardCommand(process.platform, os.release(), text);
  if (!command) return { ok: false, ...base, error: `No supported clipboard writer found for platform ${process.platform}.` };

  try {
    await runCommand(command, text);
    return { ok: true, ...base };
  } catch (error) {
    return { ok: false, ...base, error: error instanceof Error ? error.message : String(error) };
  }
}

export function resolveClipboardCommand(platform: NodeJS.Platform, release: string, text: string): ClipboardCommand | undefined {
  if (platform === "darwin") return { command: "pbcopy", args: [] };
  if (platform === "win32") return { command: "clip.exe", args: [] };
  if (platform === "linux") {
    if (process.env.WAYLAND_DISPLAY) return { command: "wl-copy", args: [] };
    if (process.env.DISPLAY) return { command: "xclip", args: ["-selection", "clipboard"] };
    if (release.toLowerCase().includes("microsoft")) return { command: "clip.exe", args: [], stdin: text.replaceAll("\n", "\r\n") };
  }
  return undefined;
}

function preview(text: string, requested: number | undefined): { preview: string; truncatedPreview: boolean } {
  const max = Math.max(0, Math.min(MAX_PREVIEW_CHARS, Math.floor(requested ?? DEFAULT_PREVIEW_CHARS)));
  const chars = [...text];
  const truncatedPreview = chars.length > max;
  return { preview: chars.slice(0, max).join(""), truncatedPreview };
}

function runCommand(command: ClipboardCommand, fallbackStdin: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args, { stdio: ["pipe", "ignore", "pipe"] });
    const stderr: string[] = [];
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => stderr.push(chunk));
    child.on("error", (error) => reject(new Error(`Failed to start ${command.command}: ${error.message}`)));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command.command} exited with code ${code}${stderr.length ? `: ${stderr.join("").trim()}` : ""}`));
    });
    child.stdin.end(command.stdin ?? fallbackStdin, "utf8");
  });
}

function formatClipboardWriteResult(result: Awaited<ReturnType<typeof runClipboardWrite>>): string {
  const title = result.ok ? (result.dryRun ? "Clipboard write dry run" : "Copied to clipboard") : "Clipboard write failed";
  const lines = [
    title,
    `platform: ${result.platform}`,
    `size: ${result.bytes} bytes, ${result.chars} chars`,
    ...(result.label ? [`label: ${result.label}`] : []),
    ...(result.preview ? ["preview:", result.preview + (result.truncatedPreview ? "…" : "")] : []),
    ...(!result.ok ? [`error: ${result.error}`] : []),
  ];
  return lines.join("\n");
}
