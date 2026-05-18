import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { ImproveOptions } from "./types";

type PiCodingAgentModule = { copyToClipboard?: (text: string) => Promise<void> };

let piCodingAgentModulePromise: Promise<PiCodingAgentModule> | undefined;

async function importPiCodingAgent(): Promise<PiCodingAgentModule> {
  if (piCodingAgentModulePromise) return piCodingAgentModulePromise;
  piCodingAgentModulePromise = (async () => {
    try {
      return (await import("@earendil-works/pi-coding-agent")) as PiCodingAgentModule;
    } catch {
      const candidates: string[] = [];
      try {
        const cli = realpathSync(process.argv[1] ?? "");
        candidates.push(join(dirname(dirname(cli)), "dist", "index.js"));
      } catch {
        // ignore
      }
      candidates.push(
        "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js",
        "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js",
      );
      const found = candidates.find((candidate) => existsSync(candidate));
      if (!found) throw new Error("Could not locate @earendil-works/pi-coding-agent clipboard helper");
      return (await import(pathToFileURL(found).href)) as PiCodingAgentModule;
    }
  })();
  return piCodingAgentModulePromise;
}

export async function copyToClipboard(text: string): Promise<void> {
  const mod = await importPiCodingAgent();
  if (typeof mod.copyToClipboard !== "function") throw new Error("Pi clipboard helper is unavailable");
  await mod.copyToClipboard(text);
}

export async function applyFinalPrompt(ctx: ExtensionCommandContext, text: string, options: ImproveOptions): Promise<void> {
  if (options.finalPromptBehavior === "copy-only") {
    await copyToClipboard(text);
    if (ctx.hasUI) ctx.ui.notify("Copied improved prompt to clipboard. Editor unchanged.", "info");
    return;
  }
  if (ctx.hasUI) ctx.ui.setEditorText(text);
  if (ctx.hasUI) ctx.ui.notify("Inserted improved prompt into the editor. It was not submitted.", "info");
}
