import { describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";

const cliSmokeTest = process.env.PI_DUMMY_MODEL_CLI_SMOKE === "1" ? test : test.skip;
const packageDir = resolve(import.meta.dir, "..");

function parseJsonLines(stdout: string): any[] {
	return stdout
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => JSON.parse(line));
}

function waitForRpcAgentEnd(child: ReturnType<typeof spawn>, stderr: () => string): Promise<any[]> {
	let buffer = "";
	const events: any[] = [];
	return new Promise((resolveEvents, reject) => {
		const timeout = setTimeout(() => reject(new Error(`Timed out waiting for RPC agent_end. stderr:\n${stderr()}`)), 10_000);
		const cleanup = () => {
			clearTimeout(timeout);
			child.stdout.off("data", onData);
			child.off("error", onError);
			child.off("exit", onExit);
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
			cleanup();
			reject(new Error(`pi RPC exited before agent_end: code=${code} signal=${signal} stderr:\n${stderr()}`));
		};
		const onData = (chunk: Buffer) => {
			buffer += chunk.toString("utf8");
			for (;;) {
				const newline = buffer.indexOf("\n");
				if (newline < 0) break;
				const rawLine = buffer.slice(0, newline).replace(/\r$/, "");
				buffer = buffer.slice(newline + 1);
				if (!rawLine.trim()) continue;
				const event = JSON.parse(rawLine);
				events.push(event);
				if (event.type === "agent_end") {
					cleanup();
					resolveEvents(events);
					return;
				}
			}
		};

		child.stdout.on("data", onData);
		child.on("error", onError);
		child.on("exit", onExit);
	});
}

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
				env: { ...process.env, PI_DUMMY_RULES: "test/fixtures/basic-text.rules.json", NO_COLOR: "1" },
				encoding: "utf8",
			},
		);

		expect(result.status).toBe(0);
		const events = parseJsonLines(result.stdout);
		expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
		expect(events.at(-1)).toMatchObject({ type: "agent_end" });
	});

	cliSmokeTest("accepts prompts and streams deterministic text in RPC mode", async () => {
		const stderrChunks: string[] = [];
		const child = spawn(
			"pi",
			["--mode", "rpc", "--no-session", "--no-extensions", "-e", "./index.ts", "--provider", "dummy", "--model", "rulebot"],
			{
				cwd: packageDir,
				env: { ...process.env, PI_DUMMY_RULES: "test/fixtures/basic-text.rules.json", NO_COLOR: "1" },
				stdio: "pipe",
			},
		);
		child.stderr.on("data", (chunk) => stderrChunks.push(chunk.toString("utf8")));
		const stderr = () => stderrChunks.join("");

		try {
			const eventsPromise = waitForRpcAgentEnd(child, stderr);
			child.stdin.write(`${JSON.stringify({ id: "prompt-1", type: "prompt", message: "hello" })}\n`);
			const events = await eventsPromise;
			expect(events).toContainEqual({ id: "prompt-1", type: "response", command: "prompt", success: true });
			expect(events.some((event) => event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta" && event.assistantMessageEvent.delta === "Hello from the deterministic dummy model.")).toBe(true);
		} finally {
			child.kill();
		}
	});
});
