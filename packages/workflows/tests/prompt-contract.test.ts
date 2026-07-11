import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { parseWorkflowScript, runWorkflow } from "../src/workflow.js";

const promptsDir = path.resolve(import.meta.dirname, "../prompts");
const promptNames = ["implementation-plan.md", "workflow-implement-plan.md", "workflow-from-plan.md"] as const;

async function prompt(name: (typeof promptNames)[number]): Promise<string> {
  return readFile(path.join(promptsDir, name), "utf8");
}

test("bundled planning prompts share the enforceable adaptive execution contract", async () => {
  for (const name of promptNames) {
    const text = await prompt(name);
    assert.match(text, /executionProfile/);
    assert.match(text, /thinkingLevel/);
    assert.match(text, /catalog requirement/i);
    assert.match(text, /unknown, unavailable, unclassified, or mode-denied/i);
    assert.match(text, /tool-policy\/environment fingerprint|toolEnvironmentFingerprint/);
    assert.match(text, /never (?:emit|silently)|must never be silently/i);
  }

  const implementation = await prompt("implementation-plan.md");
  assert.match(implementation, /verify.*Bash.*not a non-mutating sandbox/is);
  assert.match(implementation, /skills are instructions only/i);

  const execution = await prompt("workflow-implement-plan.md");
  assert.match(execution, /mechanical repair/i);
  assert.match(execution, /semantic repair/i);
  assert.match(execution, /not a safety boundary/i);

  const conversion = await prompt("workflow-from-plan.md");
  assert.match(conversion, /must not request nested `workflow` access/i);
  assert.match(conversion, /catalog IDs as agent options/i);
});

test("workflow-from-plan recommended script remains parser-compatible and raw tool options remain rejected", async () => {
  const conversion = await prompt("workflow-from-plan.md");
  const script = conversion.match(/```js\n([\s\S]*?)\n```/)?.[1];
  assert.ok(script, "expected a fenced reusable workflow script");
  const parsed = parseWorkflowScript(script);
  assert.equal(parsed.meta.name, "implement_plan");
  assert.match(parsed.body, /executionProfile: objective\.executionProfile/);
  assert.doesNotMatch(parsed.body, /\b(?:tools|requiredTools)\s*:/);

  const fakeAgent = {
    async run() {
      return "unexpected";
    },
  };
  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'raw_tools', description: 'invalid raw authority' }\nreturn agent('x', { label: 'x', tools: ['bash'] })`,
        { agent: fakeAgent },
      ),
    /agent options contains unsupported field: tools/,
  );
  await assert.rejects(
    () =>
      runWorkflow(
        `export const meta = { name: 'raw_requirements', description: 'invalid catalog bypass' }\nreturn agent('x', { label: 'x', requiredTools: ['safe_search'] })`,
        { agent: fakeAgent },
      ),
    /agent options contains unsupported field: requiredTools/,
  );
});
