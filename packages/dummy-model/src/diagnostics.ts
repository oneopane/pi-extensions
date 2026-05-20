export function formatConfigError(error: Error, ruleFilePath?: string): string {
	const location = ruleFilePath ? ` from ${ruleFilePath}` : "";
	return `Failed to load dummy model rules${location}: ${error.message}`;
}

export function traceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.PI_DUMMY_TRACE === "1" || env.PI_DUMMY_TRACE === "true";
}

export function trace(message: string, env: NodeJS.ProcessEnv = process.env): void {
	if (!traceEnabled(env)) return;
	console.error(`[pi-dummy-model] ${message}`);
}
