import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PiLiveTargetSnapshot } from "@oneopane/shared/prompt";

function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : undefined;
}

export function capturePiLiveTargetSnapshot(ctx: ExtensionCommandContext): PiLiveTargetSnapshot {
  const anyCtx = ctx as any;
  const model = anyCtx.model ?? {};
  const registryMeta = typeof anyCtx.modelRegistry?.getModel === "function" ? anyCtx.modelRegistry.getModel(model.id) : undefined;
  return {
    schemaVersion: "prompt.piLiveTargetSnapshot.v1",
    provider: model.provider,
    model: model.id ?? model.model,
    api: model.api,
    contextWindow: typeof model.contextWindow === "number" ? model.contextWindow : typeof registryMeta?.contextWindow === "number" ? registryMeta.contextWindow : undefined,
    maxTokens: typeof model.maxTokens === "number" ? model.maxTokens : undefined,
    thinkingLevel: typeof anyCtx.getThinkingLevel === "function" ? anyCtx.getThinkingLevel() : typeof anyCtx.thinkingLevel === "string" ? anyCtx.thinkingLevel : undefined,
    activeTools: stringArray(anyCtx.activeTools),
    availableCommands: stringArray(anyCtx.availableCommands),
    availableTemplates: stringArray(anyCtx.availableTemplates),
    availableSkills: stringArray(anyCtx.availableSkills),
    capturedAt: new Date().toISOString(),
  };
}
