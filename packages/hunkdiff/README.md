# @oneopane/hunkdiff

Pi package resources for [Hunk](https://github.com/modem-dev/hunk), a review-first terminal diff viewer.

This package includes:

- the `hunk-review` skill
- a Pi extension that registers first-class `hunk_session_*` tools
- docs for using Pi to steer live Hunk review windows

## Install

```bash
pi install /path/to/pi-extensions/packages/hunkdiff
```

For development from this monorepo, load the extension directly:

```bash
pi -e ./packages/hunkdiff/pi-extension/index.ts
```

## Usage

1. Start a normal Hunk review in another terminal, for example `hunk diff` or `hunk show`.
2. In Pi, ask the model to use the Hunk session tools.
3. The extension invokes `hunk session ... --json` through Hunk's local daemon to list, inspect, navigate, reload, and comment on the live window.

The extension does **not** embed Hunk's TUI inside Pi. It keeps Hunk review-first and controls the live terminal window through the existing session broker.

## Launcher resolution

The tool runner resolves Hunk in this order:

1. `HUNK_PI_COMMAND`
2. package-local `bin/hunk.cjs`
3. bundled `node_modules/hunkdiff/bin/hunk.cjs`
4. `hunk` on `PATH`

Use `HUNK_PI_COMMAND` during development to point at a source checkout or custom binary.
