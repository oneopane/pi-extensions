export type DummyStopReason = "stop" | "length" | "toolUse";

export interface DummyRuleFile {
	version: 1;
	defaults?: DummyRuleDefaults;
	rules: DummyRule[];
}

export interface DummyRuleDefaults {
	streaming?: {
		chunk?: "full";
	};
	usage?: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
	};
}

export interface DummyRule {
	id: string;
	when: DummyRuleMatcher;
	respond: DummyResponseAction[];
	stopReason?: DummyStopReason;
}

export interface DummyRuleMatcher {
	callIndex?: number;
	messageCount?: number;
	lastUserIncludes?: string;
	lastUserRegex?: string;
	lastAssistantIncludes?: string;
	lastToolResult?: {
		toolName?: string;
		textIncludes?: string;
		textRegex?: string;
	};
}

export type DummyResponseAction =
	| { text: string; chunks?: string[] }
	| { thinking: string; chunks?: string[] }
	| { toolCall: { name: string; arguments?: Record<string, unknown>; id?: string } }
	| { error: { message: string } }
	| { delayMs: number };

export interface ValidationIssue {
	path: string;
	message: string;
}

export class DummyRuleValidationError extends Error {
	readonly issues: ValidationIssue[];

	constructor(issues: ValidationIssue[]) {
		super(`Invalid dummy rule file:\n${issues.map((issue) => `- ${issue.path}: ${issue.message}`).join("\n")}`);
		this.name = "DummyRuleValidationError";
		this.issues = issues;
	}
}

export function validateDummyRuleFile(value: unknown): DummyRuleFile {
	const issues: ValidationIssue[] = [];
	validateRuleFile(value, "$", issues);
	if (issues.length > 0) throw new DummyRuleValidationError(issues);
	return value as DummyRuleFile;
}

function validateRuleFile(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	if (value.version !== 1) issues.push({ path: `${path}.version`, message: "expected literal 1" });
	if (!Array.isArray(value.rules)) {
		issues.push({ path: `${path}.rules`, message: "expected array" });
	} else {
		value.rules.forEach((rule, index) => validateRule(rule, `${path}.rules[${index}]`, issues));
	}
	if (value.defaults !== undefined) validateDefaults(value.defaults, `${path}.defaults`, issues);
}

function validateDefaults(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	if (value.streaming !== undefined) {
		if (!isRecord(value.streaming)) {
			issues.push({ path: `${path}.streaming`, message: "expected object" });
		} else if (value.streaming.chunk !== undefined && value.streaming.chunk !== "full") {
			issues.push({ path: `${path}.streaming.chunk`, message: 'expected "full"' });
		}
	}
	if (value.usage !== undefined) {
		if (!isRecord(value.usage)) {
			issues.push({ path: `${path}.usage`, message: "expected object" });
		} else {
			for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) {
				if (value.usage[key] !== undefined && !isNonNegativeNumber(value.usage[key])) {
					issues.push({ path: `${path}.usage.${key}`, message: "expected non-negative number" });
				}
			}
		}
	}
}

function validateRule(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	if (typeof value.id !== "string" || value.id.length === 0) {
		issues.push({ path: `${path}.id`, message: "expected non-empty string" });
	}
	validateMatcher(value.when, `${path}.when`, issues);
	if (!Array.isArray(value.respond) || value.respond.length === 0) {
		issues.push({ path: `${path}.respond`, message: "expected non-empty array" });
	} else {
		value.respond.forEach((action, index) => validateAction(action, `${path}.respond[${index}]`, issues));
	}
	if (value.stopReason !== undefined && !["stop", "length", "toolUse"].includes(String(value.stopReason))) {
		issues.push({ path: `${path}.stopReason`, message: 'expected "stop", "length", or "toolUse"' });
	}
}

function validateMatcher(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	if (value.callIndex !== undefined && !isNonNegativeInteger(value.callIndex)) {
		issues.push({ path: `${path}.callIndex`, message: "expected non-negative integer" });
	}
	if (value.messageCount !== undefined && !isNonNegativeInteger(value.messageCount)) {
		issues.push({ path: `${path}.messageCount`, message: "expected non-negative integer" });
	}
	for (const key of ["lastUserIncludes", "lastUserRegex", "lastAssistantIncludes"] as const) {
		if (value[key] !== undefined && typeof value[key] !== "string") {
			issues.push({ path: `${path}.${key}`, message: "expected string" });
		}
	}
	if (value.lastToolResult !== undefined) {
		if (!isRecord(value.lastToolResult)) {
			issues.push({ path: `${path}.lastToolResult`, message: "expected object" });
		} else {
			for (const key of ["toolName", "textIncludes", "textRegex"] as const) {
				if (value.lastToolResult[key] !== undefined && typeof value.lastToolResult[key] !== "string") {
					issues.push({ path: `${path}.lastToolResult.${key}`, message: "expected string" });
				}
			}
		}
	}
}

function validateAction(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	const actionKeys = ["text", "thinking", "toolCall", "error", "delayMs"].filter((key) => value[key] !== undefined);
	if (actionKeys.length !== 1) {
		issues.push({ path, message: "expected exactly one action key: text, thinking, toolCall, error, or delayMs" });
		return;
	}
	if (value.text !== undefined) validateTextualAction(value, path, "text", issues);
	if (value.thinking !== undefined) validateTextualAction(value, path, "thinking", issues);
	if (value.delayMs !== undefined && !isNonNegativeInteger(value.delayMs)) {
		issues.push({ path: `${path}.delayMs`, message: "expected non-negative integer" });
	}
	if (value.toolCall !== undefined) validateToolCallAction(value.toolCall, `${path}.toolCall`, issues);
	if (value.error !== undefined) {
		if (!isRecord(value.error)) {
			issues.push({ path: `${path}.error`, message: "expected object" });
		} else if (typeof value.error.message !== "string" || value.error.message.length === 0) {
			issues.push({ path: `${path}.error.message`, message: "expected non-empty string" });
		}
	}
}

function validateTextualAction(
	value: Record<string, unknown>,
	path: string,
	key: "text" | "thinking",
	issues: ValidationIssue[],
): void {
	if (typeof value[key] !== "string") issues.push({ path: `${path}.${key}`, message: "expected string" });
	if (value.chunks !== undefined) {
		if (!Array.isArray(value.chunks) || value.chunks.some((chunk) => typeof chunk !== "string")) {
			issues.push({ path: `${path}.chunks`, message: "expected string array" });
		}
	}
}

function validateToolCallAction(value: unknown, path: string, issues: ValidationIssue[]): void {
	if (!isRecord(value)) {
		issues.push({ path, message: "expected object" });
		return;
	}
	if (typeof value.name !== "string" || value.name.length === 0) {
		issues.push({ path: `${path}.name`, message: "expected non-empty string" });
	}
	if (value.id !== undefined && (typeof value.id !== "string" || value.id.length === 0)) {
		issues.push({ path: `${path}.id`, message: "expected non-empty string" });
	}
	if (value.arguments !== undefined && !isRecord(value.arguments)) {
		issues.push({ path: `${path}.arguments`, message: "expected object" });
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
