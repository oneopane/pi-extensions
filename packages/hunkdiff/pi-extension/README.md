# Hunk Pi extension

This Pi extension exposes first-class `hunk_session_*` tools for inspecting and steering live Hunk review windows from Pi.

Install the npm package as a Pi package:

```bash
pi install npm:hunkdiff
```

For local development, run Pi with the extension entrypoint directly:

```bash
pi -e ./pi-extension/index.ts
```

The tools control existing Hunk TUI windows through Hunk's local loopback session daemon by invoking `hunk session ... --json`. They do not embed the Hunk TUI inside Pi; keep a normal Hunk window open in another terminal with a command such as `hunk diff` or `hunk show`.

Launcher resolution:

1. `HUNK_PI_COMMAND` when set
2. a package-local `bin/hunk.cjs` launcher
3. the bundled `node_modules/hunkdiff/bin/hunk.cjs` launcher
4. `hunk` on `PATH`

Use `HUNK_PI_COMMAND` to point the extension at a source checkout or a custom Hunk binary during development.
