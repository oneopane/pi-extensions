import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "./api";
import { registerFeedbackCommands } from "./commands/feedbackCommands";
import { registerFormCommands } from "./commands/formCommands";
import { discoverExtensionDomains } from "./domains/autodiscovery";
import { registerFeedbackRecordTool } from "./tools/feedbackRecordTool";
import { getImprovementKitRuntime, type RuntimeOptions } from "./runtime";

export interface InstallOptions extends RuntimeOptions {}

export type { ImprovementKitRuntime } from "./runtime";
export { createImprovementKitRuntime, getImprovementKitRuntime } from "./runtime";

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
