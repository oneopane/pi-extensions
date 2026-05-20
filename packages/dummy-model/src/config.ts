import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseRuleFile, type ParsedDummyRuleFile } from "./rules.ts";

export interface DummyModelConfig {
	ruleFilePath?: string;
	ruleFile?: ParsedDummyRuleFile;
	loadError?: Error;
}

export function loadDummyModelConfig(cwd = process.cwd(), env: NodeJS.ProcessEnv = process.env): DummyModelConfig {
	const ruleFilePath = resolveRuleFilePath(cwd, env);
	if (!ruleFilePath) return {};

	try {
		const raw = readFileSync(ruleFilePath, "utf8");
		return { ruleFilePath, ruleFile: parseRuleFile(raw, ruleFilePath) };
	} catch (error) {
		return { ruleFilePath, loadError: error instanceof Error ? error : new Error(String(error)) };
	}
}

export function resolveRuleFilePath(cwd = process.cwd(), env: NodeJS.ProcessEnv = process.env): string | undefined {
	const explicit = env.PI_DUMMY_RULES?.trim();
	if (explicit) return resolve(cwd, explicit);

	const conventional = resolve(cwd, ".pi", "dummy-model", "rules.json");
	if (existsSync(conventional)) return conventional;

	return undefined;
}
