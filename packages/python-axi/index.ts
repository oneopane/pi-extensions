import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import { formatPythonRunResult, runPython, type PythonRunParams } from "@oneopane/shared/python-axi";
import { Type } from "typebox";

const FunctionDefinition = Type.Object({
  name: Type.String({ description: "Python function name." }),
  parameters: Type.Optional(Type.String({ description: "Function parameter list without parentheses, such as 'path: Path, limit: int = 10'." })),
  body: Type.Optional(Type.String({ description: "Function body without the def line. Required for new functions; optional when updating a retry." })),
  async: Type.Optional(Type.Boolean({ description: "Generate async def instead of def." })),
});

export default function registerPythonAxi(pi: ExtensionAPI) {
  pi.registerTool({
    name: "python",
    label: "Python",
    description: "Run structured one-off Python through uv using imports, function definitions, and a generated main function.",
    promptSnippet: "Run structured one-off Python through uv with imports, functions, and main; failed calls can be retried with partial component replacements.",
    promptGuidelines: [
      "Use python for one-off Python logic instead of bash heredocs or python -c.",
      "For a fresh python call, provide main plus optional import statements and structured functions.",
      "Python function bodies and main contain body code only; python generates the def lines and entry point.",
      "Pass third-party dependencies in python packages rather than installing into system Python.",
      "On failure, call python with the returned retry token and only the corrected imports, functions, main, or execution options.",
      "Python runs with the same user privileges and environment access as Pi's bash tool.",
      "Use environment=project only when current uv project dependencies are needed; isolated is the default.",
    ],
    parameters: Type.Object({
      retry: Type.Optional(Type.String({ description: "Retry token from a failed python call. Unspecified program components are reused." })),
      imports: Type.Optional(Type.Array(Type.String(), { description: "Complete one-line Python import statements. On retry, replaces the previous import list." })),
      functions: Type.Optional(Type.Array(FunctionDefinition, { description: "Named function definitions. On retry, entries replace matching functions by name or append new functions." })),
      main: Type.Optional(Type.String({ maxLength: 1_000_000, description: "Body of the generated main function. Required for a fresh call; optional on retry." })),
      packages: Type.Optional(Type.Array(Type.String(), { maxItems: 64, description: "uv package specifications available to the program." })),
      pythonVersion: Type.Optional(Type.String({ description: "Python version or interpreter request passed to uv, such as 3.12." })),
      environment: Type.Optional(StringEnum(["isolated", "project"] as const, { description: "isolated ignores the current project; project uses its uv environment." })),
      cwd: Type.Optional(Type.String({ description: "Working directory, resolved from Pi's cwd unless absolute." })),
      args: Type.Optional(Type.Array(Type.String(), { maxItems: 256, description: "Arguments passed to the generated program." })),
      stdin: Type.Optional(Type.String({ maxLength: 1_000_000, description: "Text supplied to the program on standard input." })),
      timeoutMs: Type.Optional(Type.Number({ description: "Execution timeout in milliseconds; clamped to 100..1200000." })),
      output: Type.Optional(StringEnum(["text", "json"] as const, { description: "Parse successful stdout as JSON when set to json." })),
      maxChars: Type.Optional(Type.Number({ description: "Combined stdout/stderr character budget; clamped to 1000..50000." })),
    }),
    execute: async (_id: string, params: PythonRunParams, signal, onUpdate, ctx) => {
      onUpdate?.({ content: [{ type: "text", text: "Running Python through uv…" }], details: {} });
      const result = await runPython(params, { root: ctx?.cwd ?? process.cwd(), signal });
      return okText(formatPythonRunResult(result), { tool: "python", ...result });
    },
  });

  pi.registerCommand("python-axi", {
    description: "Show Python AXI extension status",
    handler: async (_args, ctx) => ctx.ui.notify("Python AXI loaded. Use python with imports, functions, and main.", "info"),
  });
}
