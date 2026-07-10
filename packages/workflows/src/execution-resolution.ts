import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { AgentToolMode } from "./loop-types.js";
import { toolNamesForMode } from "./tool-modes.js";

const BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);

export interface ResolvedToolSurface {
  /** Undefined preserves Pi's legacy extension discovery behavior. */
  allowlist?: string[];
  /** SDK tools only; built-ins are created by Pi from the allowlist. */
  customTools: ToolDefinition[];
}

/**
 * Resolve the complete name surface before a session is created.
 *
 * Explicit modes use Pi's persistent `tools` allowlist. The workflow's builtin
 * definitions are intentionally not passed as SDK custom tools: Pi supplies
 * those builtins itself, while SDK-only tools such as structured_output remain
 * registered and are named in the allowlist.
 */
export function resolveToolSurface(
  cwd: string,
  mode: AgentToolMode | undefined,
  customTools: ToolDefinition[],
): ResolvedToolSurface {
  if (!mode) return { customTools: deduplicateTools(customTools) };

  // `cwd` remains an input to keep this policy aligned with the tool factory;
  // Pi creates the selected built-ins for that cwd from the names below.
  void cwd;
  const builtinNames = toolNamesForMode(mode);
  const sdkTools = deduplicateTools(customTools).filter((tool) => !BUILTIN_TOOL_NAMES.has(tool.name));
  return {
    allowlist: [...new Set([...builtinNames, ...sdkTools.map((tool) => tool.name)])].sort(),
    customTools: sdkTools,
  };
}

function deduplicateTools(tools: ToolDefinition[]): ToolDefinition[] {
  const byName = new Map<string, ToolDefinition>();
  for (const tool of tools) byName.set(tool.name, tool);
  return [...byName.values()];
}
