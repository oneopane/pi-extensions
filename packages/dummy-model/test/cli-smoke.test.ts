import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { dummyModelEnv } from "../../../test/dummy-pi";
import { parseJsonLines } from "../../../test/pi-jsonl";
import { startPiRpc } from "../../../test/pi-rpc-process";

const cliSmokeTest = process.env.PI_DUMMY_MODEL_CLI_SMOKE === "1" ? test : test.skip;
const packageDir = resolve(import.meta.dir, "..");

describe("dummy model CLI smoke", () => {
	cliSmokeTest("streams deterministic text in JSON mode", () => {
		const result = spawnSync(
			"pi",
			[
				"--mode",
				"json",
				"--no-session",
				"--no-extensions",
				"-e",
				"./index.ts",
				"--provider",
				"dummy",
				"--model",
				"rulebot",
				"hello",
			],
			{
				cwd: packageDir,
				env: dummyModelEnv({ rulesPath: "test/fixtures/basic-text.rules.json" }),
				encoding: "utf8",
			},
		);

		expect(result.status).toBe(0);
		const events = parseJsonLines(result.stdout);
		expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
		expect(events.at(-1)).toMatchObject({ type: "agent_end" });
	});

	cliSmokeTest("accepts prompts and streams deterministic text in RPC mode", async () => {
		const rpc = startPiRpc(["--no-session", "--no-extensions", "-e", "./index.ts", "--provider", "dummy", "--model", "rulebot"], {
			cwd: packageDir,
			env: dummyModelEnv({ rulesPath: "test/fixtures/basic-text.rules.json" }),
		});

		try {
			const eventsPromise = rpc.waitForEvent(event => event.type === "agent_end", "agent_end");
			rpc.send({ id: "prompt-1", type: "prompt", message: "hello" });
			const events = await eventsPromise;
			expect(events).toContainEqual({ id: "prompt-1", type: "response", command: "prompt", success: true });
			expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
		} finally {
			rpc.close();
		}
	});

	cliSmokeTest("aborts delayed deterministic responses in RPC mode", async () => {
		const rpc = startPiRpc(["--no-session", "--no-extensions", "-e", "./index.ts", "--provider", "dummy", "--model", "rulebot"], {
			cwd: packageDir,
			env: dummyModelEnv({ rulesPath: "test/fixtures/delayed-abort.rules.json" }),
		});

		try {
			const started = rpc.waitForEvent(event => event.type === "message_start", "message_start");
			rpc.send({ id: "prompt-abort", type: "prompt", message: "wait before abort" });
			await started;
			const eventsPromise = rpc.waitForEvent(event => event.type === "agent_end", "agent_end");
			rpc.send({ type: "abort" });
			const events = await eventsPromise;
			expect(events.some(event => event.type === "turn_end" && event.message?.stopReason === "aborted")).toBe(true);
			expect(events.some(event => event.type === "message_update" && event.assistantMessageEvent?.delta?.includes("This text should not be emitted"))).toBe(false);
		} finally {
			rpc.close();
		}
	});
});
