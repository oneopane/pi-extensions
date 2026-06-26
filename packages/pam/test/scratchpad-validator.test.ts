import { describe, expect, test } from "bun:test";
import { validatePamScratchpadTypeScript } from "../src/scratchpad";

const valid = `export default async function run(ctx) {
  await ctx.phase("Plan", { safe: true });
  await ctx.defineAgent("inline-scout", { instructions: "You are a read-only scratchpad scout.", policy: "read-only" });
  const inline = await ctx.agent({ id: "inline-reviewer", instructions: "Review safely.", policy: "read-only" }, { task: "inline" });
  const a = await ctx.agent("agent-a", { task: ctx.input.task }, { label: "A", policy: "read-only" });
  const fanout = await ctx.parallel({
    b: () => ctx.agent("agent-b", { task: "b" }),
    c: ctx.agent("agent-c", { task: "c" })
  }, { maxConcurrency: 2, mode: "settled" });
  const pipe = await ctx.pipeline([{ task: "x" }], item => ctx.agent("agent-a", { task: item.task }));
  const output = ctx.outputOnly(a);
  await ctx.log("done", { count: 1 });
  await ctx.evidence({ summary: "safe evidence", refs: ["artifact:summary"] });
  return { status: a.status, inline, fanout, pipe, output, refs: ctx.evidenceRefs() };
}`;

describe("scratchpad TypeScript validator", () => {
  test("accepts constrained scratchpad API usage", () => {
    const result = validatePamScratchpadTypeScript(valid);
    expect(result.ok).toBe(true);
  });

  test("rejects imports, globals, loops, constructors, and helper calls", () => {
    const cases: Array<[string, string]> = [
      [`import fs from "fs"; export default async function run(ctx){ return 1; }`, "import_disallowed"],
      [`export default async function run(ctx){ return process.env; }`, "identifier_disallowed"],
      [`export default async function run(ctx){ return Math.random; }`, "identifier_disallowed"],
      [`export default async function run(ctx){ return eval("1"); }`, "identifier_disallowed"],
      [`export default async function run(ctx){ while(true){} }`, "while_disallowed"],
      [`export default async function run(ctx){ for(;;){} }`, "loop_disallowed"],
      [`export default async function run(ctx){ return helper(); }`, "call_disallowed"],
      [`export default async function run(ctx){ return import("fs"); }`, "dynamic_import_disallowed"],
      [`export default async function run(ctx){ class X {} return 1; }`, "class_disallowed"],
      [`export default async function run(ctx){ return new Function("return 1"); }`, "new_function_disallowed"],
      [`export default async function run(ctx){ return ({}).constructor; }`, "property_disallowed"],
    ];
    for (const [source, code] of cases) {
      const result = validatePamScratchpadTypeScript(source);
      expect(result.ok).toBe(false);
      expect(result.diagnostics.some(d => d.code === code)).toBe(true);
    }
  });

  test("rejects workflow/global APIs and reserved ctx members", () => {
    const globalAgent = validatePamScratchpadTypeScript(`export default async function run(ctx){ return await agent("agent-a", {}); }`);
    expect(globalAgent.ok).toBe(false);
    expect(globalAgent.diagnostics.some(d => d.code === "call_disallowed" || d.code === "global_disallowed")).toBe(true);

    const flow = validatePamScratchpadTypeScript(`export default async function run(ctx){ return await ctx.flow.call("agent-a", {}); }`);
    expect(flow.ok).toBe(false);
    expect(flow.diagnostics.some(d => d.code === "ctx_member_reserved")).toBe(true);

    const loop = validatePamScratchpadTypeScript(`export default async function run(ctx){ return ctx.loop({}); }`);
    expect(loop.ok).toBe(false);
    expect(loop.diagnostics.some(d => d.code === "ctx_member_reserved")).toBe(true);
  });

  test("rejects computed escape hatches and non-callback function literals", () => {
    const computed = validatePamScratchpadTypeScript(`export default async function run(ctx){ return ctx["agent"]("agent-a", {}); }`);
    expect(computed.ok).toBe(false);
    expect(computed.diagnostics.some(d => d.code === "computed_access_disallowed")).toBe(true);

    const helper = validatePamScratchpadTypeScript(`export default async function run(ctx){ const fn = () => 1; return fn; }`);
    expect(helper.ok).toBe(false);
    expect(helper.diagnostics.some(d => d.code === "callback_disallowed")).toBe(true);
  });
});
