# Watch mode, fuzz mode, and web UI

## Watch mode

`zig build --watch` continuously rebuilds when source files change.

Good for:
- tight local loops
- package-level test cycles
- interactive development where the agent expects repeated edits

## Fuzz mode

`zig build --fuzz[=limit]` continuously searches for unit test failures in the build graph.

Use:
- `--fuzz=1K` or `--fuzz=10K` for bounded runs
- bare `--fuzz` for a long-lived session

## Web UI

`zig build --webui` enables the build-system web interface.

Also note:
- `--time-report` implies `--webui`
- bare `--fuzz` implies `--webui`

## Important limitation

Current build runner explicitly rejects using `--webui` together with `--watch`.

So choose one:
- `--watch` for terminal-driven rebuild loops
- `--webui` / `--fuzz` / `--time-report` for browser-driven inspection

## Agent guidance

- prefer `--watch` for fast edit/verify cycles
- prefer `--fuzz=limit` for bounded fuzz verification
- prefer `--time-report` when diagnosing slow builds
- do not combine `--watch` with `--webui`
