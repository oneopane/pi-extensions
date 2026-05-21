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
          api: args[0]?.api,
          content: [{ type: "toolCall", name: "prompt_workbench_output", arguments: { improvedPrompt: "Final prompt" } }],
        };
      },
    };
  },
};

const codexTextPiAiModule = {
  stream: (...args: any[]) => {
    lastStreamArgs = args;
    return {
      async *[Symbol.asyncIterator]() {},
      async result() {
        return {
          stopReason: "stop",
          provider: "openai-codex",
          model: "gpt-5.5",
          api: "openai-codex-responses",
          content: [{ type: "text", text: "Use this prompt to summarize the repository." }],
        };
      },
    };
  },
};

const sanitizingPiAiModule = {
  stream: (...args: any[]) => {
    lastStreamArgs = args;
    return {
      async *[Symbol.asyncIterator]() {},
      async result() {
        return {
          stopReason: "stop",
          provider: "openai-codex",
          model: "gpt-5.5",
          api: "openai-codex-responses",
          content: [{
            type: "toolCall",
            name: "prompt_workbench_output",
            arguments: {
              improvedPrompt: "Final prompt",
              artifactDraft: {
                objective: "Create a repository summary prompt.",
                contextUsageClaims: ["Used raw capture as the sole source of task intent."],
                finalPromptCandidate: "Final prompt",
              },
            },
          }],
        };
      },
    };
  },
};

describe("Prompt Workbench direct model generation", () => {
  test("uses Workbench compiler system prompt instead of ambient Pi system prompt", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "openai-codex", id: "gpt-5.5", api: "openai-codex-responses" },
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
    expect(result.manifest?.outputChannel.adapterId).toBe("openai-codex-responses");
    expect(result.manifest?.outputChannel.adapterStrategy).toBe("payload_hook_named_tool_choice");
    expect(result.manifest?.outputChannel.adapterConfidence).toBe("verified");
    expect(result.manifest?.outputChannel.toolCallsFound).toBe(1);
    expect(result.manifest?.outputChannel.selectedToolCallIndex).toBe(0);
    expect(result.manifest?.outputChannel.assistantTextFallbackAttempted).toBe(false);
    expect(result.manifest?.outputChannel.synthesized).toBe(true);
  });

  test("uses named-tool payload forcing for OpenAI Codex Responses", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "openai-codex", id: "gpt-5.5", api: "openai-codex-responses" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
    } as any;

    const result = await generateImprovedPrompt({ ctx, prompt: "rough", piAiModule });
    expect(result.manifest?.outputChannel.forcedToolChoiceMode).toBe("named_tool");
    expect(result.manifest?.outputChannel.adapterId).toBe("openai-codex-responses");
    const payload = { tool_choice: "auto" };
    expect(lastStreamArgs?.[2]?.onPayload(payload)).toBe(payload);
    expect(payload.tool_choice).toEqual({ type: "function", name: "prompt_workbench_output" });
  });

  test("records sanitized artifact paths in the manifest", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "openai-codex", id: "gpt-5.5", api: "openai-codex-responses" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
    } as any;

    const result = await generateImprovedPrompt({ ctx, prompt: "rough", piAiModule: sanitizingPiAiModule });
    expect(result.structuredOutput?.artifactDraft?.objective).toBe("Create a repository summary prompt.");
    expect(result.structuredOutput?.artifactDraft?.contextUsageClaims).toBeUndefined();
    expect(result.manifest?.outputChannel.sanitizedArtifactFields).toEqual(["$.contextUsageClaims[0]"]);
    expect(result.manifest?.outputChannel.synthesized).toBe(false);
  });

  test("fails structured Codex generation when no tool call is emitted", async () => {
    const { generateImprovedPrompt } = await import("../model");
    const ctx = {
      model: { provider: "openai-codex", id: "gpt-5.5", api: "openai-codex-responses" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
    } as any;

    const result = await generateImprovedPrompt({ ctx, prompt: "rough", piAiModule: codexTextPiAiModule });
    expect(result.status).toBe("error");
    expect(result.structuredOutput).toBeUndefined();
    expect(result.structuredOutputDiagnostics?.some(diagnostic => diagnostic.code === "missing-structured-tool-call")).toBe(true);
    expect(result.structuredOutputDiagnostics?.some(diagnostic => diagnostic.code === "codex-text-fallback")).toBe(false);
  });

  test("fails early for unsupported structured-output model APIs", async () => {
    const { generateImprovedPrompt } = await import("../model");
    lastStreamArgs = undefined;
    const ctx = {
      model: { provider: "mock-provider", id: "mock-model", api: "openai-responses" },
      modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
    } as any;

    await expect(generateImprovedPrompt({ ctx, prompt: "rough", piAiModule })).rejects.toThrow(/Prompt Workbench structured output currently supports OpenAI Codex Responses only/);
    expect(lastStreamArgs).toBeUndefined();
  });
});
