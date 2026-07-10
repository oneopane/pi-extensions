# pi-python-axi

A structured, uv-backed Python tool for Pi agents. It replaces shell heredocs with a normal tool call built from import statements, named functions, and the body of a generated main function.

## Basic call

```ts
python({
  imports: ["import json", "from pathlib import Path"],
  functions: [
    {
      name: "build_data",
      parameters: "root: Path",
      body: `return {"answer": 42, "root": root.name}`,
    },
  ],
  main: `
data = build_data(Path.cwd())
print(json.dumps(data, indent=2))
`,
})
```

The tool internally generates and runs:

```py
import json
from pathlib import Path

def build_data(root: Path):
    return {"answer": 42, "root": root.name}

def __pi_main__():
    data = build_data(Path.cwd())
    print(json.dumps(data, indent=2))

if __name__ == "__main__":
    __pi_main__()
```

The generated file is an implementation detail and is never part of the agent-facing workflow.

## Dependencies

```ts
python({
  imports: ["import httpx"],
  main: `print(httpx.get("https://example.com").status_code)`,
  packages: ["httpx"],
})
```

`environment: "isolated"` is the default. Use `environment: "project"` when the program needs the current uv project's dependencies or imports.

## Failure recovery

A failed call returns diagnostics mapped to `imports`, `functions.<name>`, or `main`, plus an opaque retry token. Correct only the failed component:

```ts
python({
  retry: "py_0123456789ab",
  functions: [
    {
      name: "build_data",
      body: `return {"answer": 42}`,
    },
  ],
})
```

Unspecified imports, functions, main, dependencies, and execution options are reused. A call with only `retry` reruns the same program. Retry state is removed after success.

Complete tool arguments and structured results remain in Pi session JSONL for later usage analysis.

## Execution model

- imports are complete one-line Python import statements;
- functions use structured `name`, optional `parameters`, `body`, and optional `async` fields;
- `main` is body code placed in a generated main function;
- stdout and stderr are captured and bounded;
- `output: "json"` parses successful stdout into structured data;
- Python has the same filesystem, environment, network, and subprocess authority as Pi's Bash tool—it is not sandboxed.

Internal retry state can be relocated with `PI_PYTHON_AXI_HOME`.
