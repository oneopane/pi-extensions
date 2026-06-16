import {
  createBashTool,
  createCodingTools,
  createReadOnlyTools,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { AgentToolMode } from "./loop-types.js";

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
