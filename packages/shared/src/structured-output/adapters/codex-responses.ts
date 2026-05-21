import type { StructuredOutputAdapter } from "./types";

/**
 * Codex Responses currently exposes named final-tool forcing only through the
 * public pi-ai `onPayload` hook. Keep this adapter deliberately small: it does
 * not copy provider request construction, stream handling, or response parsing.
 */
export const codexResponsesStructuredOutputAdapter: StructuredOutputAdapter = {
  id: "openai-codex-responses",
  strategy: "payload_hook_named_tool_choice",
  confidence: "verified",

  matches(model) {
    return model?.api === "openai-codex-responses";
  },

  buildProviderOptions({ toolName }) {
    return {
      providerOptions: {
        onPayload(payload: unknown) {
          if (payload && typeof payload === "object") {
            (payload as { tool_choice?: unknown }).tool_choice = {
              type: "function",
              name: toolName,
            };
          }
          return payload;
        },
      },
    };
  },
};
