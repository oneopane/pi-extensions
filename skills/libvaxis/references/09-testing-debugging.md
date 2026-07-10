# Testing and Debugging

## Testing Modes in libvaxis

### 1) Core low-level tests: `TestTty`

- Location: `libs/libvaxis/src/tty.zig`
- Selection: `pub const Tty = if (builtin.is_test) TestTty else ...`
- Behavior:
  - pipe-backed read side
  - allocating writer for captured output
  - deterministic fake winsize

Any test that instantiates `vaxis.Tty` uses this mode; parser/window logic tests may also bypass TTY entirely.

### 2) PTY path: terminal widget internals

- Location: `libs/libvaxis/src/widgets/terminal/Pty.zig`
- Purpose: embedded terminal widget process emulation (`widgets/terminal/Terminal.zig`)
- Scope: specialized integration behavior, not default core low-level harness

### 3) Interactive integration traces: `pilotty`

Use `pilotty` when debugging an interactive path end-to-end.

Treat `pilotty` as a deterministic PTY driver:

1. Spawn app in named session.
2. Force terminal size.
3. Wait for sentinel text.
4. Drive keys/types along a single path of interest.
5. Capture snapshots and traces at each step.

Prefer keyboard-driven flows (`key`, `type`) over `click` for reliability.

## Recommended Pilotty Workflow

```bash
# 1) start app
pilotty spawn --cwd <repo> --name <session> <command...>

# 2) stabilize layout
pilotty resize -s <session> <cols> <rows>

# 3) wait for deterministic UI state
pilotty wait-for -s <session> "<sentinel text>" -t 8000

# 4) capture baseline
pilotty snapshot -s <session> --format text

# 5) drive scenario
pilotty key -s <session> Tab
pilotty type -s <session> "query"
pilotty key -s <session> Enter
pilotty snapshot -s <session> --format text
```

## Scenario Contract for Debug Scripts

For each debugging script, define:

- **Path of interest**: one concrete user flow.
- **Fixed geometry**: cols/rows must be explicit.
- **Sentinels**: exact strings indicating state transitions.
- **Input sequence**: deterministic key/type steps.
- **Capture points**: named snapshots after each critical step.

## Suggested Artifact Layout

```
artifacts/<scenario>/<timestamp>/
  steps.log
  snapshots/
    001-initial.txt
    002-after-input.txt
    003-after-render.txt
  trace.ndjson
  summary.json
```

Suggested `trace.ndjson` fields:

- `ts`
- `phase` (`input`, `event`, `state`, `render`)
- `kind`
- `payload`

Use the same layout every run so regressions are diffable.

## Practical Commands

From `libs/libvaxis`:

- `zig build test`
- `zig build bench -- <iterations>`
- `zig build example -Dexample=main`

## Debug Strategy

1. Reproduce with smallest example.
2. Trace source path for one full event/frame cycle.
3. Confirm winsize handling and resize call.
4. Confirm capability detection flow and caps state.
5. Confirm draw buffer writes before blaming render.
6. Compare expected vs emitted output sequence when needed.
7. For interactive bugs, add a `pilotty` scenario script and capture artifacts.

## Common Debug Targets

- input decode: `Parser.zig`
- event forwarding/caps: `Loop.zig`
- terminal mode and raw I/O: `tty.zig`
- draw writes and clipping: `Window.zig`
- render diff logic: `Vaxis.zig`, `InternalScreen.zig`
