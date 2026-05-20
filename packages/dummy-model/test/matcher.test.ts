import { describe, expect, test } from "bun:test";
import type { Context } from "@earendil-works/pi-ai";
import { isRuleSelection, selectRule, summarizeContext } from "../src/matcher.ts";
import { parseRuleFile } from "../src/rules.ts";

const context = {
	messages: [
		{ role: "user", content: "please read package", timestamp: 1 },
		{
			role: "assistant",
			content: [{ type: "toolCall", id: "dummy_call_0001", name: "read", arguments: { path: "package.json" } }],
			api: "dummy-rule-stream",
			provider: "dummy",
			model: "rulebot",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			stopReason: "toolUse",
			timestamp: 2,
		},
		{
			role: "toolResult",
			toolCallId: "dummy_call_0001",
			toolName: "read",
			content: [{ type: "text", text: "{\"name\":\"demo\"}" }],
			isError: false,
			timestamp: 3,
		},
	],
	tools: [{ name: "read", description: "Read", parameters: {} }],
	systemPrompt: "",
} as unknown as Context;

describe("dummy rule matcher", () => {
	test("summarizes context for matching", () => {
		const summary = summarizeContext(context);
		expect(summary.messageCount).toBe(3);
		expect(summary.callIndex).toBe(1);
		expect(summary.lastUserText).toBe("please read package");
		expect(summary.lastToolResult).toEqual({ toolName: "read", text: "{\"name\":\"demo\"}" });
		expect(summary.toolNames).toEqual(["read"]);
	});

	test("selects first matching rule", () => {
		const ruleFile = parseRuleFile(JSON.stringify({
			version: 1,
			rules: [
				{ id: "first", when: { lastToolResult: { toolName: "read", textIncludes: "name" } }, respond: [{ text: "first" }] },
				{ id: "second", when: { lastToolResult: { toolName: "read" } }, respond: [{ text: "second" }] },
			],
		}));
		const selection = selectRule(ruleFile, context);
		expect(isRuleSelection(selection)).toBe(true);
		if (isRuleSelection(selection)) expect(selection.rule.id).toBe("first");
	});

	test("returns deterministic no-match reason", () => {
		const ruleFile = parseRuleFile(JSON.stringify({
			version: 1,
			rules: [{ id: "nope", when: { lastUserIncludes: "unmatched" }, respond: [{ text: "no" }] }],
		}));
		const selection = selectRule(ruleFile, context);
		expect(isRuleSelection(selection)).toBe(false);
		if (!isRuleSelection(selection)) expect(selection.reason).toContain("No dummy rule matched context");
	});
});
