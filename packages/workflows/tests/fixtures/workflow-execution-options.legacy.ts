/// <reference path="../../types/workflow.d.ts" />

// Existing workflows remain valid without executionProfile or thinkingLevel.
agent("Inspect the repository.", {
  label: "repository scout",
  mode: "read",
  model: "openai/gpt-5.6-sol",
});
