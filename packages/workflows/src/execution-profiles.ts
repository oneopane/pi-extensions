import type { WorkflowExecutionProfileDefinition } from "./execution-resolution.js";

/** Version of the packaged lifecycle profile contract. Bump when any mapping changes. */
export const WORKFLOW_EXECUTION_PROFILES_VERSION = "2026-07-10";

/**
 * Packaged lifecycle profiles supplied by the extension host.
 *
 * These are explicit command-layer mappings. The generic resolver never infers a
 * role or profile from prompt text.
 */
export const WORKFLOW_EXECUTION_PROFILES = {
  "fast-scout": { model: "gpt-5.6-sol", thinkingLevel: "low", mode: "read" },
  "manifest-extraction": { model: "gpt-5.6-sol", thinkingLevel: "medium", mode: "read" },
  "balanced-implementation": { model: "gpt-5.6-terra", thinkingLevel: "medium", mode: "write" },
  "deep-implementation": { model: "gpt-5.6-luna", thinkingLevel: "high", mode: "write" },
  "test-validation": { model: "gpt-5.6-terra", thinkingLevel: "low", mode: "verify" },
  "semantic-review": { model: "gpt-5.6-luna", thinkingLevel: "high", mode: "read" },
  "adaptive-repair": { model: "gpt-5.6-terra", thinkingLevel: "high", mode: "write" },
  "result-synthesis": { model: "gpt-5.6-terra", thinkingLevel: "medium", mode: "read" },
} as const satisfies Readonly<Record<string, WorkflowExecutionProfileDefinition>>;
