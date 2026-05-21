import { describe, expect, test } from "bun:test";
import { validatePamWorkflowTypeScript } from "../src/workflows/tsValidator";

const valid = `export default async function run(ctx) {\n  const a = await ctx.flow.call("agent-a", { task: ctx.input.task });\n  return a;\n}`;

describe("workflow TypeScript validator", () => {
  test("accepts constrained workflow", () => {
    const result = validatePamWorkflowTypeScript(valid);
    expect(result.ok).toBe(true);
  });
  test("rejects imports, process, eval, and imperative loops", () => {
    expect(validatePamWorkflowTypeScript(`import fs from "fs";\nexport default async function run(ctx){ return 1; }`).diagnostics.some(d => d.code === "import_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ return process.env; }`).diagnostics.some(d => d.code === "identifier_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ return eval("1"); }`).diagnostics.some(d => d.code === "identifier_disallowed" || d.code === "call_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ while(true){} }`).diagnostics.some(d => d.code === "while_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ for(;;){} }`).diagnostics.some(d => d.code === "loop_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ do {} while(true); }`).diagnostics.some(d => d.code === "loop_disallowed")).toBe(true);
    expect(validatePamWorkflowTypeScript(`export default async function run(ctx){ for (const x of [1,2]) { return x; } }`).diagnostics.some(d => d.code === "loop_disallowed")).toBe(true);
  });
  test("rejects unknown ctx API", () => {
    const result = validatePamWorkflowTypeScript(`export default async function run(ctx){ return ctx.fs.read(); }`);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(d => d.code === "ctx_member_disallowed")).toBe(true);
  });
  test("rejects obvious escape hatches and arbitrary calls", () => {
    const cases: Array<[string, string]> = [
      [`const leaked = 1; export default async function run(ctx){ return leaked; }`, "top_level_disallowed"],
      [`export default async function run(ctx){ return this; }`, "this_disallowed"],
      [`export default async function run(ctx){ return globalThis["process"]; }`, "computed_access_disallowed"],
      [`export default async function run(ctx){ return helper(); }`, "call_disallowed"],
      [`export default async function run(ctx){ return import("fs"); }`, "dynamic_import_disallowed"],
      [`export default async function run(ctx){ class X {} return 1; }`, "class_disallowed"],
      [`export default async function run(ctx){ return new Function("return 1"); }`, "new_function_disallowed"],
      [`export default async function run(ctx){ return ({}).constructor.constructor("return process")(); }`, "property_disallowed"]
    ];
    for (const [source, code] of cases) {
      const result = validatePamWorkflowTypeScript(source);
      expect(result.ok).toBe(false);
      expect(result.diagnostics.some(d => d.code === code)).toBe(true);
    }
  });
});
