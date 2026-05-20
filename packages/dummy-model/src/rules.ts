import { validateDummyRuleFile, type DummyRuleFile, type ValidationIssue, DummyRuleValidationError } from "./schema.ts";

export interface ParsedDummyRuleFile extends DummyRuleFile {
	readonly sourcePath: string;
	readonly ruleIds: readonly string[];
}

export function parseRuleFile(raw: string, sourcePath = "<inline>"): ParsedDummyRuleFile {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new DummyRuleValidationError([{ path: "$", message: `invalid JSON: ${message}` }]);
	}

	const ruleFile = validateDummyRuleFile(value);
	validateUniqueRuleIds(ruleFile);

	return {
		...ruleFile,
		sourcePath,
		ruleIds: ruleFile.rules.map((rule) => rule.id),
	};
}

function validateUniqueRuleIds(ruleFile: DummyRuleFile): void {
	const seen = new Map<string, number>();
	const issues: ValidationIssue[] = [];

	ruleFile.rules.forEach((rule, index) => {
		const previous = seen.get(rule.id);
		if (previous !== undefined) {
			issues.push({ path: `$.rules[${index}].id`, message: `duplicate rule id "${rule.id}" first used at $.rules[${previous}].id` });
		} else {
			seen.set(rule.id, index);
		}
	});

	if (issues.length > 0) throw new DummyRuleValidationError(issues);
}
