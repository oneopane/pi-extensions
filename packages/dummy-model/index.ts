import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadDummyModelConfig } from "./src/config.ts";
import { createDummyStream, DUMMY_API } from "./src/provider.ts";

export default function (pi: ExtensionAPI) {
	const config = loadDummyModelConfig();

	pi.registerProvider("dummy", {
		name: "Dummy Model",
		baseUrl: "memory://dummy",
		apiKey: "dummy",
		api: DUMMY_API,
		models: [
			{
				id: "rulebot",
				name: "Rulebot (Dummy)",
				api: DUMMY_API,
				reasoning: false,
				input: ["text"],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 128000,
				maxTokens: 4096,
			},
		],
		streamSimple: createDummyStream(config),
	});
}
