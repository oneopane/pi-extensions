import { describe, expect, test } from "bun:test";
import { formatPamObjectRef, parsePamObjectRef, refEquals, type PamObjectRef } from "../src/core/objects";

const canonicalRefs: PamObjectRef[] = [
  { type: "run", id: "run-abc" },
  { type: "task", id: "task-abc" },
  { type: "invocation", id: "invocation-abc" },
  { type: "manifest", id: "invocation-abc" },
  { type: "agent", id: "repo-summarizer" },
  { type: "revision", id: "agent-rev-abc" },
  { type: "policy", id: "read-only" },
  { type: "artifact", id: "artifact-abc" },
  { type: "flowGraph", id: "flow-graph-abc" },
  { type: "attentionItem", id: "attn-abc" },
  { type: "program", id: "std.ralph.loop" },
  { type: "programRun", id: "program-run-abc" },
  { type: "nodeRun", id: "node-run-abc" },
  { type: "checkpoint", id: "checkpoint-abc" },
  { type: "budgetLedger", id: "budget-abc" },
  { type: "contextHandle", id: "context-abc" },
  { type: "observation", id: "obs-abc" },
  { type: "agentSessionBinding", id: "binding-abc" },
  { type: "loopRun", id: "loop-abc" },
  { type: "recursiveWorkspace", id: "workspace-abc" }
];

const aliases: Array<[string, PamObjectRef]> = [
  ["r:run-abc", { type: "run", id: "run-abc" }],
  ["t:task-abc", { type: "task", id: "task-abc" }],
  ["i:invocation-abc", { type: "invocation", id: "invocation-abc" }],
  ["m:invocation-abc", { type: "manifest", id: "invocation-abc" }],
  ["a:repo-summarizer", { type: "agent", id: "repo-summarizer" }],
  ["rev:agent-rev-abc", { type: "revision", id: "agent-rev-abc" }],
  ["p:read-only", { type: "policy", id: "read-only" }],
  ["art:artifact-abc", { type: "artifact", id: "artifact-abc" }],
  ["fg:flow-graph-abc", { type: "flowGraph", id: "flow-graph-abc" }],
  ["attn:attn-abc", { type: "attentionItem", id: "attn-abc" }],
  ["prog:std.ralph.loop", { type: "program", id: "std.ralph.loop" }],
  ["pr:program-run-abc", { type: "programRun", id: "program-run-abc" }],
  ["nr:node-run-abc", { type: "nodeRun", id: "node-run-abc" }],
  ["cp:checkpoint-abc", { type: "checkpoint", id: "checkpoint-abc" }],
  ["budget:budget-abc", { type: "budgetLedger", id: "budget-abc" }],
  ["ch:context-abc", { type: "contextHandle", id: "context-abc" }],
  ["obs:obs-abc", { type: "observation", id: "obs-abc" }],
  ["asb:binding-abc", { type: "agentSessionBinding", id: "binding-abc" }],
  ["lr:loop-abc", { type: "loopRun", id: "loop-abc" }],
  ["rw:workspace-abc", { type: "recursiveWorkspace", id: "workspace-abc" }]
];

describe("PAM object references", () => {
  test("parses every canonical object ref string", () => {
    for (const ref of canonicalRefs) expect(parsePamObjectRef(formatPamObjectRef(ref))).toEqual(ref);
  });

  test("parses every short alias", () => {
    for (const [input, ref] of aliases) expect(parsePamObjectRef(input)).toEqual(ref);
  });

  test("formatting round-trips through parsing", () => {
    for (const ref of canonicalRefs) expect(parsePamObjectRef(formatPamObjectRef(ref))).toEqual(ref);
  });

  test("invalid refs return undefined", () => {
    for (const input of ["", "run", "run:", ":abc", "unknown:abc", " run ", "r:", "task"]) {
      expect(parsePamObjectRef(input)).toBeUndefined();
    }
  });

  test("ref equality compares type and id", () => {
    expect(refEquals({ type: "run", id: "same" }, { type: "run", id: "same" })).toBe(true);
    expect(refEquals({ type: "run", id: "same" }, { type: "task", id: "same" })).toBe(false);
    expect(refEquals({ type: "run", id: "same" }, { type: "run", id: "other" })).toBe(false);
  });
});
