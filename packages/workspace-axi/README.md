# workspace-axi

AXI-style Pi extension for safe workspace inspection and package/check planning.

Tools:

- `workspace_query`: detect Bun/Node `package.json`, Python `pyproject.toml`/`uv.lock`, and Zig `build.zig`/`build.zig.zon`; show overview, scripts, dependencies, checks, or toolchain views.
- `workspace_check`: plan known checks and optionally run them with `confirm:true` using argv arrays and bounded output.
- `workspace_package`: list dependencies and produce dry-run package-operation plans. Apply is deferred in the MVP.

The reusable provider core lives in `packages/shared/src/workspace-axi`.
