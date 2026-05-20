import { describe, expect, test } from "bun:test";
import { WORKBENCH_COMPILER_SYSTEM_PROMPT } from "../system-prompt";

let lastStreamArgs: any[] | undefined;

const piAiModule = {
  stream: (...args: any[]) => {
    lastStreamArgs = args;
    return {
      async *[Symbol.asyncIterator]() {
        yield {
          type: "toolcall_end",
          partial: { content: [{ type: "toolCall", name: "prompt_workbench_output", arguments: { improvedPrompt: "Preview prompt" } }] },
        };
      },
      async result() {
        return {
          stopReason: "stop",
          provider: "mock-provider",
          model: "mock-model",
          content: [{ type: "toolCall", name: "prompt_workbench_output", arguments: { improvedPrompt: "Final prompt" } }],
        };
      },
    };
  },
};

describe("Prompt Workbench direct model generation", () => {
  test("uses Workbench compiler system prompt instead of ambient Pi system prompt", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "mock-provider", id: "mock-model", api: "anthropic-messages" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
      getSystemPrompt: () => { throw new Error("ambient system prompt should not be read"); },
    } as any;

    const result = await generateImprovedPrompt({ ctx, prompt: "<raw_capture>rough</raw_capture>", onUpdate: () => undefined, piAiModule });

    expect(result.structuredOutput?.improvedPrompt).toBe("Final prompt");
    expect(lastStreamArgs?.[1]?.systemPrompt).toBe(WORKBENCH_COMPILER_SYSTEM_PROMPT);
    expect(lastStreamArgs?.[1]?.tools?.[0]?.name).toBe("prompt_workbench_output");
    expect(result.manifest?.hashes.compilerSystemPromptSha256).toBeString();
    expect(result.manifest?.outputChannel.attempted).toBe(true);
    expect(result.manifest?.outputChannel.used).toBe(true);
    expect(result.manifest?.outputChannel.forcedToolChoiceMode).toBe("named_tool");
    expect(result.manifest?.outputChannel.assistantTextFallbackAttempted).toBe(false);
    expect(result.manifest?.outputChannel.synthesized).toBe(true);
  });

  test("fails early for unsupported structured-output model APIs", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "mock-provider", id: "mock-model", api: "openai-responses" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
    } as any;

    await expect(generateImprovedPrompt({ ctx, prompt: "rough", piAiModule })).rejects.toThrow(/requires a model\/API with forced tool choice support/);
  });
});
