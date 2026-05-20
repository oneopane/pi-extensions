import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	type Context,
	createAssistantMessageEventStream,
	type Model,
	type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import type { DummyModelConfig } from "./config.ts";
import { formatConfigError, trace } from "./diagnostics.ts";
import { formatContextSummary, isRuleSelection, selectRule } from "./matcher.ts";
import type { DummyResponseAction, DummyStopReason } from "./schema.ts";

export const DUMMY_API = "dummy-rule-stream" as Api;

export function createEmptyUsage(): AssistantMessage["usage"] {
	return {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

async function emitActions(
	actions: DummyResponseAction[],
	output: AssistantMessage,
	stream: AssistantMessageEventStream,
	explicitStopReason: DummyStopReason | undefined,
	options?: SimpleStreamOptions,
): Promise<"stop" | "length" | "toolUse"> {
	let sawToolCall = false;

	for (const [actionIndex, action] of actions.entries()) {
		if (options?.signal?.aborted) throw new Error("Request was aborted");
		if ("text" in action) emitText(action.text, action.chunks, output, stream);
		else if ("thinking" in action) emitThinking(action.thinking, action.chunks, output, stream);
		else if ("toolCall" in action) {
			sawToolCall = true;
			emitToolCall(action.toolCall, actionIndex, output, stream);
		} else if ("error" in action) {
			throw new Error(action.error.message);
		} else if ("delayMs" in action) {
			await delay(action.delayMs, options?.signal);
		}
	}

	return explicitStopReason ?? (sawToolCall ? "toolUse" : "stop");
}

function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
	if (ms <= 0) return Promise.resolve();
	if (signal?.aborted) return Promise.reject(new Error("Request was aborted"));
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(done, ms);
		function done() {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}
		function onAbort() {
			clearTimeout(timeout);
			signal?.removeEventListener("abort", onAbort);
			reject(new Error("Request was aborted"));
		}
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

function emitText(
	text: string,
	chunks: string[] | undefined,
	output: AssistantMessage,
	stream: AssistantMessageEventStream,
): void {
	const contentIndex = output.content.length;
	output.content.push({ type: "text", text: "" });
	stream.push({ type: "text_start", contentIndex, partial: output });

	const block = output.content[contentIndex];
	if (block?.type !== "text") throw new Error("Internal dummy model stream error: expected text block");
	for (const delta of chunks ?? [text]) {
		block.text += delta;
		stream.push({ type: "text_delta", contentIndex, delta, partial: output });
	}
	stream.push({ type: "text_end", contentIndex, content: block.text, partial: output });
}

function emitThinking(
	thinking: string,
	chunks: string[] | undefined,
	output: AssistantMessage,
	stream: AssistantMessageEventStream,
): void {
	const contentIndex = output.content.length;
	output.content.push({ type: "thinking", thinking: "" });
	stream.push({ type: "thinking_start", contentIndex, partial: output });

	const block = output.content[contentIndex];
	if (block?.type !== "thinking") throw new Error("Internal dummy model stream error: expected thinking block");
	for (const delta of chunks ?? [thinking]) {
		block.thinking += delta;
		stream.push({ type: "thinking_delta", contentIndex, delta, partial: output });
	}
	stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial: output });
}

function emitToolCall(
	toolCall: { name: string; arguments?: Record<string, unknown>; id?: string },
	actionIndex: number,
	output: AssistantMessage,
	stream: AssistantMessageEventStream,
): void {
	const contentIndex = output.content.length;
	const id = toolCall.id ?? `dummy_call_${String(actionIndex + 1).padStart(4, "0")}`;
	const args = toolCall.arguments ?? {};
	output.content.push({ type: "toolCall", id, name: toolCall.name, arguments: {} });
	stream.push({ type: "toolcall_start", contentIndex, partial: output });

	const block = output.content[contentIndex];
	if (block?.type !== "toolCall") throw new Error("Internal dummy model stream error: expected toolCall block");
	const delta = JSON.stringify(args);
	block.arguments = args;
	stream.push({ type: "toolcall_delta", contentIndex, delta, partial: output });
	stream.push({ type: "toolcall_end", contentIndex, toolCall: block, partial: output });
}

export function createDummyStream(config: DummyModelConfig = {}) {
	return function streamDummyRules(
		model: Model<Api>,
		context: Context,
		options?: SimpleStreamOptions,
	): AssistantMessageEventStream {
		const stream = createAssistantMessageEventStream();

		(async () => {
			const output: AssistantMessage = {
				role: "assistant",
				content: [],
				api: model.api,
				provider: model.provider,
				model: model.id,
				usage: createEmptyUsage(),
				stopReason: "stop",
				timestamp: Date.now(),
			};

			try {
				if (options?.signal?.aborted) throw new Error("Request was aborted");
				if (config.loadError) throw new Error(formatConfigError(config.loadError, config.ruleFilePath));

				stream.push({ type: "start", partial: output });
				let doneReason: "stop" | "length" | "toolUse" = "stop";
				if (config.ruleFile) {
					const selection = selectRule(config.ruleFile, context);
					if (!isRuleSelection(selection)) throw new Error(selection.reason);
					trace(`matched rule ${selection.rule.id} at index ${selection.index}: ${formatContextSummary(selection.summary)}`);
					doneReason = await emitActions(selection.rule.respond, output, stream, selection.rule.stopReason, options);
				} else {
					trace("no rule file configured; using fallback response");
					doneReason = await emitActions([{ text: "Dummy model response." }], output, stream, "stop", options);
				}

				stream.push({ type: "done", reason: doneReason, message: output });
				stream.end();
			} catch (error) {
				output.stopReason = options?.signal?.aborted ? "aborted" : "error";
				output.errorMessage = error instanceof Error ? error.message : String(error);
				stream.push({ type: "error", reason: output.stopReason, error: output });
				stream.end();
			}
		})();

		return stream;
	};
}
