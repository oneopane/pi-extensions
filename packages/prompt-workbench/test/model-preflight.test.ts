import { describe, expect, test } from "bun:test";

describe("Prompt Workbench model preflight", () => {
  test("fails before model streaming when no active model is selected", async () => {
    const { generateImprovedPrompt } = await import("../model");
    let streamed = false;
    const piAiModule = {
      streamText: async function* () {
        streamed = true;
        yield { content: [] };
      }
    } as any;

    await expect(generateImprovedPrompt({ ctx: { modelRegistry: {} } as any, prompt: "rough", piAiModule })).rejects.toThrow("No active model selected");
    expect(streamed).toBe(false);
  });
});
