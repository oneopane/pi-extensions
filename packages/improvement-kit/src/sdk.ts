import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "./api";
import { getImprovementKitRuntime, type RuntimeOptions } from "./runtime";

export function getImprovementKit(pi: ExtensionAPI, options?: RuntimeOptions): ImprovementKitApi {
  return getImprovementKitRuntime(pi, options).api;
}

export { createImprovementKitRuntime, getImprovementKitRuntime } from "./runtime";
export type { ImprovementKitRuntime, RuntimeOptions } from "./runtime";
export { installImprovementKit, installImprovementKitExtension } from "./install";
export type { InstallOptions } from "./install";
export type { ImprovementKitApi } from "./api";
export type * from "./types";
export * as toolBox from "./ui/toolBox";
