import { describe, expect, test } from "bun:test";
import { parseRuleFile } from "../src/rules.ts";
import { DummyRuleValidationError } from "../src/schema.ts";

describe("dummy rule schema", () => {
	test("parses valid v1 rule files", () => {
		const parsed = parseRuleFile(
			JSON.stringify({
				version: 1,
				rules: [{ id: "hello", when: { lastUserIncludes: "hi" }, respond: [{ text: "hello" }] }],
			}),
			"inline",
		);

		expect(parsed.version).toBe(1);
		expect(parsed.ruleIds).toEqual(["hello"]);
	});

	test("rejects duplicate rule ids", () => {
		expect(() =>
			parseRuleFile(
				JSON.stringify({
					version: 1,
					rules: [
						{ id: "same", when: {}, respond: [{ text: "one" }] },
						{ id: "same", when: {}, respond: [{ text: "two" }] },
					],
				}),
			),
		).toThrow(DummyRuleValidationError);
	});

	test("rejects invalid action shape", () => {
		expect(() =>
			parseRuleFile(
				JSON.stringify({
					version: 1,
					rules: [{ id: "bad", when: {}, respond: [{ text: "x", thinking: "y" }] }],
				}),
			),
		).toThrow("expected exactly one action key");
	});
});
