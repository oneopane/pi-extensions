import { describe, expect, test } from "bun:test";
import type { Context, Model } from "@earendil-works/pi-ai";
import { createDummyStream, DUMMY_API } from "../src/provider.ts";
import { parseRuleFile, type ParsedDummyRuleFile } from "../src/rules.ts";

const model = {
	id: "rulebot",
	name: "Rulebot",
	api: DUMMY_API,
	provider: "dummy",
	baseUrl: "memory://dummy",
	reasoning: false,
	input: ["text"],
	contextWindow: 128000,
	maxTokens: 4096,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
} as Model<typeof DUMMY_API>;

async function eventTypes(ruleFile: ParsedDummyRuleFile, context: Context, signal?: AbortSignal): Promise<string[]> {
	const stream = createDummyStream({ ruleFile })(model, context, { signal });
	const events: string[] = [];
	for await (const event of stream) events.push(event.type + (event.type === "done" || event.type === "error" ? `:${event.reason}` : ""));
	return events;
}

describe("dummy provider stream", () => {
	test("streams chunked text", async () => {
		const ruleFile = parseRuleFile(JSON.stringify({
			version: 1,
			rules: [{ id: "text", when: { lastUserIncludes: "hello" }, respond: [{ text: "hello world", chunks: ["hello", " ", "world"] }] }],
		}));
		const stream = createDummyStream({ ruleFile })(model, { messages: [{ role: "user", content: "hello", timestamp: 1 }], tools: [] } as unknown as Context);
		const deltas: string[] = [];
		let final = "";
		for await (const event of stream) {
			if (event.type === "text_delta") deltas.push(event.delta);
			if (event.type === "done") final = event.message.content[0]?.type === "text" ? event.message.content[0].text : "";
		}
		expect(deltas).toEqual(["hello", " ", "world"]);
		expect(final).toBe("hello world");
	});

	test("streams thinking, tool calls, and toolUse done reason", async () => {
		const ruleFile = parseRuleFile(await Bun.file("test/fixtures/tool-read.rules.json").text(), "fixture");
		await expect(eventTypes(ruleFile, { messages: [{ role: "user", content: "please read package", timestamp: 1 }], tools: [] } as unknown as Context)).resolves.toEqual([
			"start",
			"toolcall_start",
			"toolcall_delta",
			"toolcall_end",
			"done:toolUse",
		]);
		await expect(eventTypes(ruleFile, { messages: [
			{ role: "assistant", content: [{ type: "toolCall", id: "dummy_call_0001", name: "read", arguments: { path: "package.json" } }], api: DUMMY_API, provider: "dummy", model: "rulebot", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: 1 },
			{ role: "toolResult", toolCallId: "dummy_call_0001", toolName: "read", content: [{ type: "text", text: "{\"name\":\"demo\"}" }], isError: false, timestamp: 2 },
		], tools: [] } as unknown as Context)).resolves.toEqual([
			"start",
			"thinking_start",
			"thinking_delta",
			"thinking_end",
			"text_start",
			"text_delta",
			"text_end",
			"done:stop",
		]);
	});

	test("emits provider errors and aborts delayed responses", async () => {
		const errorRules = parseRuleFile(JSON.stringify({
			version: 1,
			rules: [{ id: "error", when: { lastUserIncludes: "fail" }, respond: [{ error: { message: "scripted failure" } }] }],
		}));
		await expect(eventTypes(errorRules, { messages: [{ role: "user", content: "fail", timestamp: 1 }], tools: [] } as unknown as Context)).resolves.toEqual(["start", "error:error"]);

		const delayedRules = parseRuleFile(JSON.stringify({
			version: 1,
			rules: [{ id: "delay", when: { lastUserIncludes: "wait" }, respond: [{ delayMs: 50 }, { text: "done" }] }],
		}));
		const controller = new AbortController();
		setTimeout(() => controller.abort(), 1);
		await expect(eventTypes(delayedRules, { messages: [{ role: "user", content: "wait", timestamp: 1 }], tools: [] } as unknown as Context, controller.signal)).resolves.toEqual(["start", "error:aborted"]);
	});
});
