import { describe, expect, test } from "bun:test";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDummySdkSession } from "../../../test/pi-sdk-session";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

describe("dummy model SDK integration", () => {
	test("returns deterministic text through the normal agent loop", async () => {
		const { session, cleanup } = await createDummySdkSession({ cwd: packageDir, rulesPath: "test/fixtures/basic-text.rules.json" });
		try {
			const deltas: string[] = [];
			session.subscribe((event) => {
				if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
					deltas.push(event.assistantMessageEvent.delta);
				}
			});

			await session.prompt("hello from sdk");

			expect(deltas.join("")).toBe("Hello from the deterministic dummy model.");
			expect(session.messages.at(-1)).toMatchObject({
				role: "assistant",
				provider: "dummy",
				model: "rulebot",
				stopReason: "stop",
			});
		} finally {
			await cleanup();
		}
	});

	test("executes a deterministic tool-call loop", async () => {
		const { session, cleanup } = await createDummySdkSession({ cwd: packageDir, rulesPath: "test/fixtures/tool-read.rules.json", tools: ["read"] });
		try {
			const toolEvents: string[] = [];
			session.subscribe((event) => {
				if (event.type === "tool_execution_start" || event.type === "tool_execution_end") {
					toolEvents.push(`${event.type}:${event.toolName}`);
				}
			});

			await session.prompt("please read package");

			expect(toolEvents).toEqual(["tool_execution_start:read", "tool_execution_end:read"]);
			expect(session.messages.map((message) => message.role)).toEqual(["user", "assistant", "toolResult", "assistant"]);
			const final = session.messages.at(-1);
			expect(final?.role).toBe("assistant");
			if (final?.role === "assistant") {
				expect(final.content).toContainEqual({ type: "thinking", thinking: "Observed the read result." });
				expect(final.content).toContainEqual({ type: "text", text: "I read package.json deterministically." });
			}
		} finally {
			await cleanup();
		}
	});
});
