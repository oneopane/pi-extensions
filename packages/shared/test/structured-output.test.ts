import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { codexResponsesStructuredOutputAdapter, extractAssistantText, extractJsonCandidatesFromText, extractNamedToolPayloads, getForcedToolChoiceForPiModel, resolveStructuredOutput, resolveStructuredOutputAdapter, validatorFromZod } from "../src/structured-output";

const toolName = "final_output";

describe("structured-output tool choice", () => {
  test("returns provider options for supported APIs", () => {
    expect(getForcedToolChoiceForPiModel({ api: "anthropic-messages" }, toolName)).toMatchObject({ supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "tool", name: toolName } } });
    expect(getForcedToolChoiceForPiModel({ api: "openai-completions" }, toolName)).toMatchObject({ supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "function", function: { name: toolName } } } });
    expect(getForcedToolChoiceForPiModel({ api: "mistral-conversations" }, toolName)).toMatchObject({ supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "function", function: { name: toolName } } } });
    expect(getForcedToolChoiceForPiModel({ api: "bedrock-converse-stream" }, toolName)).toMatchObject({ supported: true, mode: "named_tool", providerOptions: { toolChoice: { type: "tool", name: toolName } } });
    expect(getForcedToolChoiceForPiModel({ api: "google-generative-ai" }, toolName)).toMatchObject({ supported: true, mode: "any_tool", providerOptions: { toolChoice: "any" } });
    expect(getForcedToolChoiceForPiModel({ api: "google-vertex" }, toolName)).toMatchObject({ supported: true, mode: "any_tool", providerOptions: { toolChoice: "any" } });
    const codex = getForcedToolChoiceForPiModel({ api: "openai-codex-responses" }, toolName);
    expect(codex).toMatchObject({ supported: true, mode: "named_tool" });
    const payload = { tool_choice: "auto" };
    expect((codex.providerOptions?.onPayload as (payload: unknown) => unknown)(payload)).toBe(payload);
    expect(payload.tool_choice).toEqual({ type: "function", name: toolName });
  });

  test("marks non-Codex response APIs and unknown APIs unsupported", () => {
    expect(getForcedToolChoiceForPiModel({ api: "openai-responses" }, toolName).supported).toBe(false);
    expect(getForcedToolChoiceForPiModel({ api: "azure-openai-responses" }, toolName).supported).toBe(false);
    expect(getForcedToolChoiceForPiModel({ api: "unknown" }, toolName)).toMatchObject({ supported: false, mode: "unsupported", providerOptions: {} });
  });
});

describe("structured-output adapters", () => {
  test("matches Codex Responses and exposes verified metadata", () => {
    expect(codexResponsesStructuredOutputAdapter.matches({ api: "openai-codex-responses" })).toBe(true);
    expect(codexResponsesStructuredOutputAdapter.matches({ api: "openai-responses" })).toBe(false);
    expect(codexResponsesStructuredOutputAdapter).toMatchObject({
      id: "openai-codex-responses",
      strategy: "payload_hook_named_tool_choice",
      confidence: "verified",
    });
  });

  test("forces Codex Responses named tool choice through onPayload", () => {
    const { providerOptions } = codexResponsesStructuredOutputAdapter.buildProviderOptions({ toolName });
    const onPayload = providerOptions.onPayload as (payload: unknown) => unknown;
    const payload = { tool_choice: "auto" };

    expect(onPayload(payload)).toBe(payload);
    expect(payload.tool_choice).toEqual({ type: "function", name: toolName });
    expect(onPayload("not-object")).toBe("not-object");
  });

  test("resolves Codex adapter with allowlist metadata", () => {
    const result = resolveStructuredOutputAdapter({ api: "openai-codex-responses" }, { allowedAdapterIds: ["openai-codex-responses"] });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.adapter.id).toBe("openai-codex-responses");
      expect(result.metadata).toEqual({
        adapterId: "openai-codex-responses",
        strategy: "payload_hook_named_tool_choice",
        confidence: "verified",
      });
    }
  });

  test("reports unsupported or disallowed structured-output adapters", () => {
    for (const api of ["openai-responses", "anthropic-messages", "unknown"]) {
      const result = resolveStructuredOutputAdapter({ api }, { allowedAdapterIds: ["openai-codex-responses"] });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.diagnostics[0]?.code).toBe("unsupported-structured-output-adapter");
    }

    const disallowed = resolveStructuredOutputAdapter({ api: "openai-codex-responses" }, { allowedAdapterIds: ["some-future-adapter"] });
    expect(disallowed.ok).toBe(false);
    if (disallowed.ok === false) expect(disallowed.failureKind).toBe("adapter_not_allowed");
  });
});

describe("structured-output assistant message extraction", () => {
  test("handles no content", () => {
    expect(extractNamedToolPayloads({}, toolName)).toEqual([]);
    expect(extractAssistantText({})).toBe("");
  });

  test("extracts one or more matching tool payloads and ignores non-matching tools", () => {
    const msg = { content: [
      { type: "toolCall", name: "other", arguments: { ignored: true } },
      { type: "toolCall", name: toolName, arguments: { value: 1 } },
      { type: "toolCall", name: toolName, arguments: { value: 2 } },
    ] };
    expect(extractNamedToolPayloads(msg, toolName).map(item => item.arguments)).toEqual([{ value: 1 }, { value: 2 }]);
  });

  test("concatenates text parts without parsing them as tool calls", () => {
    const msg = { content: [
      { type: "text", text: "hello" },
      { type: "text", text: "world" },
      { type: "text", text: JSON.stringify({ name: toolName, arguments: { value: 1 } }) },
    ] };
    expect(extractAssistantText(msg)).toBe(`hello\nworld\n${JSON.stringify({ name: toolName, arguments: { value: 1 } })}`);
    expect(extractNamedToolPayloads(msg, toolName)).toEqual([]);
  });
});

describe("structured-output JSON extraction", () => {
  test("extracts raw, fenced, embedded, and multiple JSON candidates without throwing", () => {
    expect(extractJsonCandidatesFromText('{"a":1}')[0]).toMatchObject({ ok: true, value: { a: 1 }, source: "raw" });
    expect(extractJsonCandidatesFromText('```json\n{"a":2}\n```')[0]).toMatchObject({ ok: true, value: { a: 2 }, source: "fenced" });
    expect(extractJsonCandidatesFromText('Here is {"a":3} thanks')[0]).toMatchObject({ ok: true, value: { a: 3 }, source: "embedded" });
    expect(extractJsonCandidatesFromText('one {"a":1} two [1,2]')).toHaveLength(2);
    expect(extractJsonCandidatesFromText('{not json}')[0]).toMatchObject({ ok: false });
  });
});

describe("structured-output validation", () => {
  test("wraps zod schemas with pathful diagnostics", () => {
    const validate = validatorFromZod(z.object({ name: z.string(), count: z.number() }));
    expect(validate({ name: "ok", count: 1 })).toMatchObject({ ok: true, value: { name: "ok", count: 1 } });
    const invalid = validate({ name: "ok", count: "bad" });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.diagnostics[0]?.path).toBe("$.count");
  });
});

describe("structured-output resolver", () => {
  const validate = validatorFromZod(z.object({ summary: z.string() }));

  test("resolves valid payloads", () => {
    const result = resolveStructuredOutput({ toolName, payloads: [{ summary: "done" }], validate });
    expect(result).toMatchObject({ ok: true, value: { summary: "done" }, captureMethod: "provider_tool_call" });
  });

  test("fails when payload is missing and fallback is disabled", () => {
    const result = resolveStructuredOutput({ toolName, assistantMessage: { content: [] }, validate, allowAssistantTextFallback: false });
    expect(result).toMatchObject({ ok: false, failureKind: "missing_required_tool_call" });
  });

  test("uses assistant-text JSON fallback and tool-call envelope unwrapping", () => {
    const result = resolveStructuredOutput({ toolName, assistantText: JSON.stringify({ name: toolName, arguments: { summary: "fallback" } }), validate, allowAssistantTextFallback: true });
    expect(result).toMatchObject({ ok: true, value: { summary: "fallback" }, captureMethod: "assistant_text_json_fallback" });
  });

  test("handles duplicate tool calls by policy", () => {
    const error = resolveStructuredOutput({ toolName, payloads: [{ summary: "first" }, { summary: "last" }], validate });
    expect(error).toMatchObject({ ok: false, failureKind: "multiple_tool_calls" });
    const last = resolveStructuredOutput({ toolName, payloads: [{ summary: "first" }, { summary: "last" }], validate, duplicateToolCallPolicy: "last" });
    expect(last).toMatchObject({ ok: true, value: { summary: "last" } });
  });

  test("uses repair payloads and synthesis", () => {
    const repair = resolveStructuredOutput({ toolName, payloads: [{ nope: true }], repairPayload: { summary: "repaired" }, repairAttempts: 1, validate });
    expect(repair).toMatchObject({ ok: true, value: { summary: "repaired" }, captureMethod: "repair_provider_tool_call" });
    const synthesized = resolveStructuredOutput({
      toolName,
      payloads: [{ title: "draft" }],
      validate,
      synthesize(value) {
        return typeof (value as any)?.title === "string" ? { ok: true, value: { summary: (value as any).title }, diagnostics: [{ severity: "warning", code: "synthesized", message: "Synthesized summary" }] } : undefined;
      },
    });
    expect(synthesized).toMatchObject({ ok: true, value: { summary: "draft" }, captureMethod: "provider_tool_call_synthesized" });
  });
});
