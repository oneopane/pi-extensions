import type { ForcedToolChoiceResult } from "./types";

export function getForcedToolChoiceForPiModel(model: { api?: string } | undefined | null, toolName: string): ForcedToolChoiceResult {
  switch (model?.api) {
    case "anthropic-messages":
    case "bedrock-converse-stream":
      return { supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "tool", name: toolName } } };
    case "openai-completions":
    case "mistral-conversations":
      return { supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "function", function: { name: toolName } } } };
    case "google-generative-ai":
    case "google-vertex":
      return { supported: true, mode: "any_tool", providerOptions: { toolChoice: "any" } };
    case "openai-codex-responses":
      // pi-ai's Codex Responses provider currently defaults to `tool_choice: "auto"`
      // and does not expose a first-class `toolChoice` option. It does expose
      // `onPayload`, so force the named output-channel function at the payload
      // boundary using the Responses API shape.
      return {
        supported: true,
        mode: "named_tool",
        providerOptions: {
          onPayload(payload: unknown) {
            if (payload && typeof payload === "object") (payload as { tool_choice?: unknown }).tool_choice = { type: "function", name: toolName };
            return payload;
          },
        },
      };
    case "openai-responses":
    case "azure-openai-responses":
      return { supported: false, mode: "unsupported", providerOptions: {}, reason: `Forced structured-output tool choice is not supported for ${model.api}` };
    default:
      return { supported: false, mode: "unsupported", providerOptions: {}, reason: `Forced structured-output tool choice is not supported for model API ${model?.api ?? "unknown"}` };
  }
}
