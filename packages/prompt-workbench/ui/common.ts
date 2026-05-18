import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

export function notifyError(ctx: ExtensionCommandContext, err: unknown, prefix: string): void {
  if (!ctx.hasUI) return;
  ctx.ui.notify(`${prefix}: ${err instanceof Error ? err.message : String(err)}`, "error");
}

export async function choose(ctx: ExtensionCommandContext, title: string, options: string[]): Promise<string | undefined> {
  if (!ctx.hasUI) return undefined;
  return ctx.ui.select(title, options);
}

export function summarizeText(text: string, max = 80): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}
