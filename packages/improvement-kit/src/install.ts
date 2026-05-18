import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import { registerFeedbackCommands } from "./commands/feedbackCommands";
import { registerFormCommands } from "./commands/formCommands";
import { discoverExtensionDomains } from "./domains/autodiscovery";
import { registerFeedbackRecordTool } from "./tools/feedbackRecordTool";
import { getImprovementKitRuntime, type RuntimeOptions } from "@oneopane/shared/improvement";

export interface InstallOptions extends RuntimeOptions {}

export type { ImprovementKitRuntime } from "@oneopane/shared/improvement";
export { createImprovementKitRuntime, getImprovementKitRuntime } from "@oneopane/shared/improvement";

export function installImprovementKit(pi: ExtensionAPI, options: InstallOptions = {}): ImprovementKitApi {
  const runtime = getImprovementKitRuntime(pi, options);
  if (!runtime.extensionInstalled) {
    registerFeedbackRecordTool(pi, runtime.api);
    registerFeedbackCommands(pi, runtime.api);
    registerFormCommands(pi, runtime.api);
    pi.on("session_start", () => discoverExtensionDomains(pi, runtime.domains));
    runtime.extensionInstalled = true;
  }
  return runtime.api;
}

export const installImprovementKitExtension = installImprovementKit;

export default installImprovementKit;
