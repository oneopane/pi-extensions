import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import {
  formatPythonRunResult,
  generatePythonProgram,
  runPython,
  type PythonExecutor,
  type PythonExecutorRequest,
  type PythonExecutorResult,
} from "../../shared/src/python-axi/index.js";

const roots: string[] = [];

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "python-axi-test-"));
  roots.push(root);
  return root;
}

function result(overrides: Partial<PythonExecutorResult> = {}): PythonExecutorResult {
  return {
    stdout: "",
    stderr: "",
    code: 0,
    durationMs: 12,
    timedOut: false,
    cancelled: false,
    ...overrides,
  };
}

function scriptPath(request: PythonExecutorRequest): string {
  const pythonIndex = request.args.indexOf("python");
  return request.args[pythonIndex + 1]!;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("python-axi runner", () => {
  test("generates imports, structured functions, and main for an isolated uv call", async () => {
    const root = temporaryRoot();
    const requests: PythonExecutorRequest[] = [];
    let generatedSource = "";
    const executor: PythonExecutor = async (request) => {
      requests.push(request);
      generatedSource = readFileSync(scriptPath(request), "utf8");
      return result({ stdout: "42\n" });
    };

    const output = await runPython(
      {
        imports: ["import json"],
        functions: [{ name: "answer", parameters: "value: int = 42", body: "return value" }],
        main: "print(answer())",
        packages: ["rich>=13"],
        pythonVersion: "3.12",
      },
      { root, stateDir: join(root, "state"), executor, idFactory: () => "py_000000000001", now: () => 100 },
    );

    expect(output.status).toBe("success");
    expect(output.retryToken).toBeUndefined();
    expect(output.stdout).toBe("42\n");
    expect(generatedSource).toContain("import json\n\ndef answer(value: int = 42):\n    return value");
    expect(generatedSource).toContain("def __pi_main__():\n    print(answer())");
    expect(requests[0]!.args.slice(0, 7)).toEqual(["run", "--no-project", "--python", "3.12", "--with", "rich>=13", "python"]);
    expect(existsSync(join(root, "state", "runs", "py_000000000001"))).toBe(false);
  });

  test("maps a main syntax failure and retries with only corrected main", async () => {
    const root = temporaryRoot();
    let attempt = 0;
    const executor: PythonExecutor = async (request) => {
      attempt += 1;
      if (attempt === 1) {
        const path = scriptPath(request);
        return result({ code: 1, stderr: `  File "${path}", line 4\n    data = {\n           ^\nSyntaxError: '{' was never closed\n` });
      }
      return result({ stdout: "fixed\n" });
    };
    const options = { root, stateDir: join(root, "state"), executor, idFactory: () => "py_000000000002", now: () => 200 };

    const failed = await runPython({ imports: ["import json"], main: "data = {\nprint(data)" }, options);
    expect(failed.status).toBe("syntax_error");
    expect(failed.retryToken).toBe("py_000000000002");
    expect(failed.diagnostics).toEqual([{
      section: "main",
      line: 1,
      generatedLine: 4,
      type: "SyntaxError",
      message: "'{' was never closed",
    }]);

    const repaired = await runPython(
      { retry: failed.retryToken, main: `print("fixed")` },
      { ...options, now: () => 300 },
    );
    expect(repaired.status).toBe("success");
    expect(repaired.revision).toBe(2);
    expect(repaired.retryToken).toBeUndefined();
    expect(repaired.stdout).toBe("fixed\n");
  });

  test("replaces one failed function by name while preserving its signature and other components", async () => {
    const root = temporaryRoot();
    const generated: string[] = [];
    let attempt = 0;
    const executor: PythonExecutor = async (request) => {
      attempt += 1;
      const path = scriptPath(request);
      generated.push(readFileSync(path, "utf8"));
      return attempt === 1
        ? result({ code: 1, stderr: `Traceback (most recent call last):\n  File "${path}", line 2, in calculate\n    return missing\nNameError: name 'missing' is not defined\n` })
        : result({ stdout: "42\n" });
    };
    const options = { root, stateDir: join(root, "state"), executor, idFactory: () => "py_000000000003" };

    const failed = await runPython({
      functions: [{ name: "calculate", parameters: "value: int", body: "return missing" }],
      main: "print(calculate(42))",
    }, options);
    expect(failed.diagnostics[0]).toMatchObject({ section: "functions.calculate", line: 1, type: "NameError" });

    const repaired = await runPython({
      retry: failed.retryToken,
      functions: [{ name: "calculate", body: "return value" }],
    }, options);
    expect(repaired.status).toBe("success");
    expect(generated[1]).toContain("def calculate(value: int):\n    return value");
    expect(generated[1]).toContain("print(calculate(42))");
  });

  test("uses the project environment and parses structured JSON output", async () => {
    const root = temporaryRoot();
    const requests: PythonExecutorRequest[] = [];
    const output = await runPython(
      { main: "print('{}')", environment: "project", output: "json" },
      {
        root,
        stateDir: join(root, "state"),
        idFactory: () => "py_000000000004",
        executor: async (request) => {
          requests.push(request);
          return result({ stdout: `{"answer":42}\n` });
        },
      },
    );

    expect(output.json).toEqual({ answer: 42 });
    expect(requests[0]!.args).not.toContain("--no-project");
    expect(formatPythonRunResult(output)).toContain('"answer": 42');
    expect(formatPythonRunResult(output)).not.toContain("script_path");
  });

  test("validates structured definitions before invoking uv", async () => {
    const root = temporaryRoot();
    const options = { root, stateDir: join(root, "state"), executor: async () => result() };
    await expect(runPython({ main: "print(1)", imports: ["json"] }, options)).rejects.toThrow("import statement");
    await expect(runPython({ main: "print(1)", functions: [{ name: "not-valid!", body: "pass" }] }, options)).rejects.toThrow("function name");
    await expect(runPython({ functions: [] }, options)).rejects.toThrow("require main");
  });

  test("generates async functions and pass bodies deterministically", () => {
    const generated = generatePythonProgram({
      imports: [],
      functions: [{ name: "load", parameters: "", body: "", async: true }],
      main: "",
    });
    expect(generated.source).toContain("async def load():\n    pass");
    expect(generated.source).toContain("def __pi_main__():\n    pass");
  });

  test("executes a structured stdlib-only program with the installed uv binary", async () => {
    if (spawnSync("uv", ["--version"], { encoding: "utf8" }).status !== 0) return;
    const root = temporaryRoot();
    const output = await runPython(
      {
        imports: ["import json"],
        functions: [{ name: "build", body: "return {'answer': 42}" }],
        main: "print(json.dumps(build()))",
        output: "json",
      },
      { root, stateDir: join(root, "state"), idFactory: () => "py_000000000005" },
    );
    expect(output.status).toBe("success");
    expect(output.json).toEqual({ answer: 42 });
  });
});
