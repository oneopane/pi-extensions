import {
  createBashTool,
  createCodingTools,
  createReadOnlyTools,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { AgentToolMode } from "./loop-types.js";

/** Pi builtin names admitted by each explicit workflow tool mode. */
export const TOOL_NAMES_FOR_MODE: Record<AgentToolMode, readonly string[]> = {
  read: ["find", "grep", "ls", "read"],
  verify: ["bash", "find", "grep", "ls", "read"],
  write: ["bash", "edit", "read", "write"],
};

export function toolNamesForMode(mode: AgentToolMode): readonly string[] {
  return TOOL_NAMES_FOR_MODE[mode];
}

export function createToolsForMode(cwd: string, mode: AgentToolMode): ToolDefinition[] {
  switch (mode) {
    case "read":
      return createReadOnlyTools(cwd) as ToolDefinition[];
    case "verify":
      return [...createReadOnlyTools(cwd), createBashTool(cwd)] as ToolDefinition[];
    case "write":
      return createCodingTools(cwd) as ToolDefinition[];
  }
}
