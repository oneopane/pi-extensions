import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { CaptureResult } from "./types";

export async function resolveCapture(args: string, ctx: ExtensionCommandContext, fallbackTitle = "Raw capture"): Promise<CaptureResult | undefined> {
  const argText = args.trim();
  if (argText) return { source: "command-args", text: argText };

  // Future selected-text support goes here when Pi exposes a selection API.

  if (ctx.hasUI && typeof ctx.ui.getEditorText === "function") {
    const editorText = String(ctx.ui.getEditorText() ?? "").trim();
    if (editorText) return { source: "active-editor", text: editorText };
  }

  if (!ctx.hasUI) return undefined;
  const modalText = await ctx.ui.editor(fallbackTitle, "");
  const trimmed = modalText?.trim();
  if (!trimmed) return undefined;
  return { source: "modal-editor", text: trimmed };
}

export async function resolveCorrectionNote(args: string, ctx: ExtensionCommandContext): Promise<string | undefined> {
  const trimmed = args.trim();
  if (trimmed) return trimmed;
  if (!ctx.hasUI) return undefined;
  const note = await ctx.ui.editor("Correction note", "");
  return note?.trim() || undefined;
}
