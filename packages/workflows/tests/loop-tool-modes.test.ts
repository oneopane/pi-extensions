import assert from "node:assert/strict";
import test from "node:test";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { composeAgentTools } from "../src/agent.js";
import { createToolsForMode } from "../src/tool-modes.js";

function toolNames(tools: ToolDefinition[]): string[] {
  return tools.map((tool) => tool.name).sort();
}

function fakeTool(name: string): ToolDefinition {
  return { name } as ToolDefinition;
}

test("createToolsForMode read profile excludes mutating and shell tools", () => {
  const names = toolNames(createToolsForMode(process.cwd(), "read"));

  assert.deepEqual(names, ["find", "grep", "ls", "read"]);
  assert.equal(names.includes("bash"), false);
  assert.equal(names.includes("edit"), false);
  assert.equal(names.includes("write"), false);
});

test("createToolsForMode verify profile adds bash without edit/write tools", () => {
  const names = toolNames(createToolsForMode(process.cwd(), "verify"));

  assert.deepEqual(names, ["bash", "find", "grep", "ls", "read"]);
  assert.equal(names.includes("edit"), false);
  assert.equal(names.includes("write"), false);
});

test("createToolsForMode write profile uses the default coding tools", () => {
  const names = toolNames(createToolsForMode(process.cwd(), "write"));

  assert.deepEqual(names, ["bash", "edit", "read", "write"]);
});

test("composeAgentTools appends run tools by default", () => {
  const baseTools = [fakeTool("read"), fakeTool("bash")];
  const runTools = [fakeTool("custom")];

  const composed = composeAgentTools(baseTools, { tools: runTools });

  assert.deepEqual(toolNames(composed), ["bash", "custom", "read"]);
  assert.notEqual(composed, baseTools);
  assert.notEqual(composed, runTools);
});

test("composeAgentTools replaces base tools when requested", () => {
  const composed = composeAgentTools([fakeTool("read"), fakeTool("bash")], {
    tools: [fakeTool("custom-readonly")],
    replaceTools: true,
  });

  assert.deepEqual(toolNames(composed), ["custom-readonly"]);
});
