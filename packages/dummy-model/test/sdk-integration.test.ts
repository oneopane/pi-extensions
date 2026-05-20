import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	AuthStorage,
	createAgentSession,
	DefaultResourceLoader,
	ModelRegistry,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const extensionPath = join(packageDir, "index.ts");
const previousRules = process.env.PI_DUMMY_RULES;
let tempDir: string | undefined;

beforeEach(() => {
	tempDir = mkdtempSync(join(tmpdir(), "pi-dummy-model-sdk-"));
});

afterEach(() => {
	if (previousRules === undefined) delete process.env.PI_DUMMY_RULES;
	else process.env.PI_DUMMY_RULES = previousRules;
	if (tempDir) rmSync(tempDir, { recursive: true, force: true });
	tempDir = undefined;
});

async function createDummySession(options: { fixture: string; tools?: string[] }) {
	if (!tempDir) throw new Error("missing temp dir");
	process.env.PI_DUMMY_RULES = resolve(packageDir, options.fixture);

	const authStorage = AuthStorage.create(join(tempDir, "auth.json"));
	const modelRegistry = ModelRegistry.create(authStorage, join(tempDir, "models.json"));
	const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false } });
	const resourceLoader = new DefaultResourceLoader({
		cwd: packageDir,
		agentDir: tempDir,
		additionalExtensionPaths: [extensionPath],
	});
	await resourceLoader.reload();

	const { session } = await createAgentSession({
		cwd: packageDir,
		agentDir: tempDir,
		resourceLoader,
		sessionManager: SessionManager.inMemory(packageDir),
		settingsManager,
		authStorage,
		modelRegistry,
		tools: options.tools,
	});

	const model = modelRegistry.find("dummy", "rulebot");
	if (!model) throw new Error("dummy/rulebot was not registered");
	await session.setModel(model);
	return session;
}

describe("dummy model SDK integration", () => {
	test("returns deterministic text through the normal agent loop", async () => {
		const session = await createDummySession({ fixture: "test/fixtures/basic-text.rules.json" });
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
			session.dispose();
		}
	});

	test("executes a deterministic tool-call loop", async () => {
		const session = await createDummySession({ fixture: "test/fixtures/tool-read.rules.json", tools: ["read"] });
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
			session.dispose();
		}
	});
});
