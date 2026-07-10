/// <reference path="../../types/workflow.d.ts" />

agent("Inspect the repository.", {
  // Pi SDK 0.78.0 does not support max; this must fail until the peer dependency changes.
  // @ts-expect-error WorkflowThinkingLevel excludes max for the package-resolved SDK.
  thinkingLevel: "max",
});
