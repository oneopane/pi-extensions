import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { CompletionDebug, GenerationResult } from "./types";

type RequestAuth = {
  apiKey?: string;
  headers?: Record<string, string>;
};

type PiAiModule = { stream: (...args: any[]) => any };

let piAiModulePromise: Promise<PiAiModule> | undefined;

async function importPiAi(): Promise<PiAiModule> {
  if (piAiModulePromise) return piAiModulePromise;
  piAiModulePromise = (async () => {
    try {
      return (await import("@earendil-works/pi-ai")) as PiAiModule;
    } catch {
      // Extensions are loaded by Pi's jiti runtime, which may not expose Pi's
      // nested ESM-only dependencies to CommonJS resolution. Fall back to the
      // active/global Pi installation path.
      const candidates: string[] = [];
      try {
        const cli = realpathSync(process.argv[1] ?? "");
        const root = dirname(dirname(cli));
        candidates.push(join(root, "node_modules", "@earendil-works", "pi-ai", "dist", "index.js"));
      } catch {
        // ignore
      }
      candidates.push(
        "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/index.js",
        "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/index.js",
      );
      const found = candidates.find((candidate) => existsSync(candidate));
      if (!found) throw new Error("Could not locate @earendil-works/pi-ai for model streaming");
      return (await import(pathToFileURL(found).href)) as PiAiModule;
    }
  })();
  return piAiModulePromise;
}

function extractTextFromAssistantMessage(msg: any): { text: string; debug: CompletionDebug } {
  const debug: CompletionDebug = {
    stopReason: msg?.stopReason,
    errorMessage: msg?.errorMessage,
    provider: msg?.provider,
    model: msg?.model,
  };
  const content = msg?.content;
  if (!Array.isArray(content)) return { text: debug.errorMessage ? `Error: ${debug.errorMessage}` : "(no content returned)", debug };
  const text = content
    .filter((part: any) => part?.type === "text" && typeof part.text === "string")
    .map((part: any) => part.text)
    .join("\n")
    .trim();
  if (text) return { text, debug };
  if (debug.errorMessage) return { text: `Error: ${debug.errorMessage}`, debug };
  if (debug.stopReason && debug.stopReason !== "stop") return { text: `No text returned (stopReason: ${debug.stopReason})`, debug };
  return { text: "(no text returned)", debug };
}

export async function resolveModelAuth(ctx: ExtensionCommandContext, model: any): Promise<{ ok: true; auth: RequestAuth } | { ok: false; error: string }> {
  const registry = ctx.modelRegistry as any;
  if (typeof registry.getApiKeyAndHeaders === "function") {
    const result = await registry.getApiKeyAndHeaders(model);
    if (!result?.ok) return { ok: false, error: result?.error ?? `Failed to resolve auth for ${model.provider}/${model.id}` };
    return { ok: true, auth: { apiKey: result.apiKey, headers: result.headers } };
  }
  if (typeof registry.getApiKey === "function") return { ok: true, auth: { apiKey: await registry.getApiKey(model) } };
  if (typeof registry.getApiKeyForProvider === "function") return { ok: true, auth: { apiKey: await registry.getApiKeyForProvider(model.provider) } };
  return { ok: false, error: "This Pi version does not expose a compatible model auth helper." };
}

export async function generateImprovedPrompt(params: {
  ctx: ExtensionCommandContext;
  prompt: string;
  onUpdate?: (partialText: string) => void;
  signal?: AbortSignal;
}): Promise<GenerationResult> {
  const { ctx, prompt, onUpdate } = params;
  const model = ctx.model;
  if (!model) throw new Error("No active model selected");
  const authResult = await resolveModelAuth(ctx, model);
  if (authResult.ok !== true) throw new Error(authResult.error);
  const auth = authResult.auth;
  if (!auth.apiKey && !auth.headers) throw new Error(`No request auth available for ${model.provider}/${model.id}`);

  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  params.signal?.addEventListener("abort", abortFromParent, { once: true });
  const systemPrompt = ctx.getSystemPrompt().trim() || "You are a helpful assistant.";

  const { stream } = await importPiAi();
  const s = stream(
    model,
    {
      systemPrompt,
      messages: [
        {
          role: "user" as const,
          content: [{ type: "text" as const, text: prompt }],
          timestamp: Date.now(),
        },
      ],
    },
    { apiKey: auth.apiKey, headers: auth.headers, signal: controller.signal, reasoningEffort: "low" } as any,
  );

  const parts: Record<number, string> = {};
  const update = () => {
    const text = Object.keys(parts)
      .map(Number)
      .sort((a, b) => a - b)
      .map((index) => parts[index] ?? "")
      .join("\n");
    onUpdate?.(text);
  };

  try {
    for await (const ev of s as any) {
      if (ev?.type === "text_delta") {
        const i = typeof ev.contentIndex === "number" ? ev.contentIndex : 0;
        parts[i] = (parts[i] ?? "") + String(ev.delta ?? "");
        update();
      }
    }
  } catch {
    // The final stream result carries provider errors/abort metadata when available.
  } finally {
    params.signal?.removeEventListener("abort", abortFromParent);
  }

  const finalMsg = await s.result();
  const { text, debug } = extractTextFromAssistantMessage(finalMsg as any);
  let status: GenerationResult["status"] = "done";
  if (debug.stopReason === "aborted") status = "aborted";
  else if (debug.stopReason === "error") status = "error";
  return { text, debug, status };
}
