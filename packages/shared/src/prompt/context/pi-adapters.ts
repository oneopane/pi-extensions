import { renderPromptContextBundle } from "./renderer";
import type { PromptContextBundle, PromptContextRenderOptions } from "./types";

export interface PromptContextPiAdapterOptions extends PromptContextRenderOptions {
  label?: string;
  path?: string;
}

export function renderBundleForSessionPrompt(bundle: PromptContextBundle, userPrompt: string, options: PromptContextPiAdapterOptions = {}): string {
  const rendered = bundle.render?.text && !options.format && options.maxBytes === undefined ? bundle.render.text : renderPromptContextBundle(bundle, options).text;
  return `${rendered}\n\n<user_prompt>\n${userPrompt}\n</user_prompt>`;
}

export function toPiCustomMessage(bundle: PromptContextBundle, options: PromptContextPiAdapterOptions = {}): { customType: string; content: string; display?: string; details: Record<string, unknown> } {
  const rendered = bundle.render?.text && !options.format && options.maxBytes === undefined ? bundle.render : renderPromptContextBundle(bundle, options);
  return {
    customType: "prompt-context-bundle",
    content: rendered.text,
    display: options.label ?? bundle.title ?? `Context bundle ${bundle.id}`,
    details: {
      schemaVersion: bundle.schemaVersion,
      bundleId: bundle.id,
      outputSha256: rendered.sha256,
      outputBytes: rendered.byteLength,
      omittedSources: bundle.omittedSources.map(source => ({ id: source.id, kind: source.kind, reason: source.reason })),
      truncations: bundle.manifest.truncations,
    },
  };
}

export function toPiUserMessageContent(bundle: PromptContextBundle, userPrompt: string, options: PromptContextPiAdapterOptions = {}): string {
  return renderBundleForSessionPrompt(bundle, userPrompt, options);
}

export function toAgentsFilesOverrideEntry(bundle: PromptContextBundle, options: PromptContextPiAdapterOptions = {}): { path: string; content: string } {
  const rendered = bundle.render?.text && !options.format && options.maxBytes === undefined ? bundle.render.text : renderPromptContextBundle(bundle, options).text;
  return { path: options.path ?? `.pi/context-bundles/${safePathPart(bundle.id)}.${(options.format ?? bundle.render?.format ?? "xml") === "markdown" ? "md" : "xml"}`, content: rendered };
}

function safePathPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "context-bundle";
}
