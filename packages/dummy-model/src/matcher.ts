import type { Context, Message, TextContent, ImageContent } from "@earendil-works/pi-ai";
import type { DummyRule, DummyRuleMatcher } from "./schema.ts";
import type { ParsedDummyRuleFile } from "./rules.ts";

export interface ContextSummary {
	messageCount: number;
	callIndex: number;
	lastUserText?: string;
	lastAssistantText?: string;
	lastToolResult?: {
		toolName: string;
		text: string;
	};
	toolNames: string[];
}

export interface RuleSelection {
	rule: DummyRule;
	index: number;
	summary: ContextSummary;
}

export interface NoRuleMatch {
	summary: ContextSummary;
	reason: string;
}

export function summarizeContext(context: Context): ContextSummary {
	let lastUserText: string | undefined;
	let lastAssistantText: string | undefined;
	let lastToolResult: ContextSummary["lastToolResult"];
	let assistantCount = 0;

	for (const message of context.messages as Message[]) {
		if (message.role === "user") {
			lastUserText = contentToText(message.content);
		} else if (message.role === "assistant") {
			assistantCount++;
			lastAssistantText = message.content
				.map((block) => (block.type === "text" ? block.text : block.type === "thinking" ? block.thinking : ""))
				.filter(Boolean)
				.join("\n");
		} else if (message.role === "toolResult") {
			lastToolResult = {
				toolName: message.toolName,
				text: contentToText(message.content),
			};
		}
	}

	return {
		messageCount: context.messages.length,
		callIndex: assistantCount,
		lastUserText,
		lastAssistantText,
		lastToolResult,
		toolNames: (context.tools ?? []).map((tool) => tool.name),
	};
}

export function selectRule(ruleFile: ParsedDummyRuleFile, context: Context): RuleSelection | NoRuleMatch {
	const summary = summarizeContext(context);
	const index = ruleFile.rules.findIndex((rule) => matchesRule(rule.when, summary));

	if (index === -1) {
		return {
			summary,
			reason: `No dummy rule matched context: ${formatContextSummary(summary)}`,
		};
	}

	return { rule: ruleFile.rules[index]!, index, summary };
}

export function isRuleSelection(selection: RuleSelection | NoRuleMatch): selection is RuleSelection {
	return "rule" in selection;
}

export function matchesRule(matcher: DummyRuleMatcher, summary: ContextSummary): boolean {
	if (matcher.callIndex !== undefined && matcher.callIndex !== summary.callIndex) return false;
	if (matcher.messageCount !== undefined && matcher.messageCount !== summary.messageCount) return false;
	if (matcher.lastUserIncludes !== undefined && !summary.lastUserText?.includes(matcher.lastUserIncludes)) return false;
	if (matcher.lastUserRegex !== undefined && !matchesRegex(summary.lastUserText, matcher.lastUserRegex)) return false;
	if (matcher.lastAssistantIncludes !== undefined && !summary.lastAssistantText?.includes(matcher.lastAssistantIncludes)) return false;

	if (matcher.lastToolResult !== undefined) {
		const toolResult = summary.lastToolResult;
		if (!toolResult) return false;
		if (matcher.lastToolResult.toolName !== undefined && matcher.lastToolResult.toolName !== toolResult.toolName) return false;
		if (matcher.lastToolResult.textIncludes !== undefined && !toolResult.text.includes(matcher.lastToolResult.textIncludes)) {
			return false;
		}
		if (matcher.lastToolResult.textRegex !== undefined && !matchesRegex(toolResult.text, matcher.lastToolResult.textRegex)) return false;
	}

	return true;
}

export function formatContextSummary(summary: ContextSummary): string {
	return JSON.stringify({
		messageCount: summary.messageCount,
		callIndex: summary.callIndex,
		lastUserText: truncate(summary.lastUserText),
		lastAssistantText: truncate(summary.lastAssistantText),
		lastToolResult: summary.lastToolResult
			? { toolName: summary.lastToolResult.toolName, text: truncate(summary.lastToolResult.text) }
			: undefined,
		toolNames: summary.toolNames,
	});
}

function matchesRegex(value: string | undefined, pattern: string): boolean {
	if (value === undefined) return false;
	return new RegExp(pattern).test(value);
}

function contentToText(content: string | (TextContent | ImageContent)[]): string {
	if (typeof content === "string") return content;
	return content
		.map((block) => (block.type === "text" ? block.text : `[image:${block.mimeType}]`))
		.join("\n");
}

function truncate(value: string | undefined, max = 200): string | undefined {
	if (value === undefined) return undefined;
	return value.length <= max ? value : `${value.slice(0, max)}…`;
}
