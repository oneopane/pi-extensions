import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { dummyModelArgs } from "../../../test/dummy-pi";
import { createIsolatedPiEnvironment } from "../../../test/pi-isolation";
import { parseJsonLines } from "../../../test/pi-jsonl";
import { startPiRpc } from "../../../test/pi-rpc-process";

const cliSmokeTest = process.env.PI_DUMMY_MODEL_CLI_SMOKE === "1" ? test : test.skip;
const repoRoot = resolve(import.meta.dir, "../../..");

async function isolatedDummyEnv(rulesPath: string): Promise<{ env: NodeJS.ProcessEnv; cleanup(): Promise<void> }> {
	const environment = await createIsolatedPiEnvironment("dummy-model-cli-");
	return {
		env: { ...environment.env, PI_DUMMY_RULES: rulesPath },
		cleanup: environment.cleanup,
	};
} 

describe("dummy model CLI smoke", () => {
	cliSmokeTest("streams deterministic text in JSON mode", async () => {
		const { env, cleanup } = await isolatedDummyEnv("packages/dummy-model/test/fixtures/basic-text.rules.json");
		try {
			const result = spawnSync(
				"pi",
				["--mode", "json", ...dummyModelArgs(), "hello"],
				{
					cwd: repoRoot,
					env,
					encoding: "utf8",
				},
			);

			expect(result.status).toBe(0);
			const events = parseJsonLines(result.stdout);
			expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
			expect(events.at(-1)).toMatchObject({ type: "agent_end" });
		} finally {
			await cleanup();
		}
	});

	cliSmokeTest("accepts prompts and streams deterministic text in RPC mode", async () => {
		const { env, cleanup } = await isolatedDummyEnv("packages/dummy-model/test/fixtures/basic-text.rules.json");
		const rpc = startPiRpc(dummyModelArgs(), { cwd: repoRoot, env });

		try {
			const eventsPromise = rpc.waitForEvent(event => event.type === "agent_end", "agent_end");
			rpc.send({ id: "prompt-1", type: "prompt", message: "hello" });
			const events = await eventsPromise;
			expect(events).toContainEqual({ id: "prompt-1", type: "response", command: "prompt", success: true });
			expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
		} finally {
			rpc.close();
			await cleanup();
		}
	});

	cliSmokeTest("aborts delayed deterministic responses in RPC mode", async () => {
		const { env, cleanup } = await isolatedDummyEnv("packages/dummy-model/test/fixtures/delayed-abort.rules.json");
		const rpc = startPiRpc(dummyModelArgs(), { cwd: repoRoot, env });

		try {
			const started = rpc.waitForEvent(event => event.type === "message_start", "message_start");
			rpc.send({ id: "prompt-abort", type: "prompt", message: "wait before abort" });
			await started;

			const eventsPromise = rpc.waitForEvent(event => event.type === "agent_end", "agent_end");
			const abortResponsePromise = rpc.waitForResponse("abort-delayed");
			rpc.send({ id: "abort-delayed", type: "abort" });
			const events = await eventsPromise;
			const abortResponse = await abortResponsePromise;
			expect(abortResponse).toMatchObject({ id: "abort-delayed", type: "response", command: "abort", success: true });
			expect(events.some(event => event.type === "turn_end" && event.message?.stopReason === "aborted")).toBe(true);
			expect(events.some(event => event.type === "message_update" && event.assistantMessageEvent?.delta?.includes("This text should not be emitted"))).toBe(false);

			const statePromise = rpc.waitForResponse("state-after-abort");
			rpc.send({ id: "state-after-abort", type: "get_state" });
			const state = await statePromise;
			expect(state).toMatchObject({ id: "state-after-abort", type: "response", command: "get_state", success: true });
		} finally {
			rpc.close();
			await cleanup();
		}
	});
});
