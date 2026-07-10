/// <reference path="../../types/workflow.d.ts" />

agent("Inspect the repository.", {
  label: "repository scout",
  mode: "read",
  executionProfile: "fast-scout",
  model: "openai/gpt-5.6-sol",
  thinkingLevel: "xhigh",
});
