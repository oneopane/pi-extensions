---
description: Debug a TUI app end-to-end with pilotty snapshots, input, and logs
argument-hint: "[command / issue]"
---
Use `pilotty` as a self-contained PTY harness to debug this TUI/terminal-app issue:

$ARGUMENTS

Follow this workflow:

1. **Discover how to run the app.**
   - If a command is provided above, use it.
   - Otherwise inspect `package.json`, app docs, or scripts to find the likely dev/TUI command.
   - Prefer an existing local `pilotty` binary at `./node_modules/.bin/pilotty`; otherwise use `pilotty` from `PATH`.

2. **Create an isolated named PTY session.**
   - Use a unique session name such as `debug-<short-topic>`.
   - Prefer spawning `bash` first, then typing the app command into the shell. This keeps the PTY reusable and is more reliable than spawning the app directly.
   - Do not stop all pilotty sessions unless necessary; kill only the named debug session when cleaning up.

   ```bash
   PILOTTY=./node_modules/.bin/pilotty # or pilotty
   SESSION=debug-tui
   $PILOTTY kill -s "$SESSION" >/dev/null 2>&1 || true
   $PILOTTY spawn --name "$SESSION" bash
   $PILOTTY type -s "$SESSION" 'cd /path/to/repo && <APP_COMMAND_WITH_DEBUG_FLAGS>'
   $PILOTTY key -s "$SESSION" Enter
   ```

3. **Capture black-box evidence before changing code.**
   - Wait for startup.
   - Snapshot the rendered screen.
   - Record visible state, errors, cursor position, and route/screen.

   ```bash
   $PILOTTY snapshot -s "$SESSION" --format text
   ```

4. **Replay the exact user interaction.**
   - Send the problematic key, text, click, or sequence via `pilotty`.
   - Snapshot after every meaningful step.

   ```bash
   $PILOTTY key -s "$SESSION" Ctrl+K
   $PILOTTY snapshot -s "$SESSION" --format text
   ```

5. **If black-box evidence is insufficient, add narrow opt-in instrumentation.**
   - Prefer environment-gated logs such as `APP_KEY_DEBUG=1` or project-specific equivalents.
   - Log only the minimal data required: parsed key/input, screen/context, command mapping, dispatch result, and relevant state changes.
   - Write logs to a deterministic local path under the project/dev home when possible.

6. **Localize the failing layer.**

   ```text
   Did pilotty send the input?
     no  -> pilotty/session/command issue
     yes ->
   Did the app log receive/parse it?
     no  -> PTY/runtime/input parser issue
     yes ->
   Did it map to the expected command/action?
     no  -> keymap/routing bug
     yes ->
   Did command/action dispatch?
     no  -> command registry/enablement/visibility bug
     yes ->
   Did state change?
     no  -> store/controller bug
     yes ->
   Did UI render update?
     no  -> reactivity/layout/render bug
   ```

7. **Patch, validate, and verify in the same PTY loop.**
   - Run the project’s typecheck/tests if available.
   - Restart or relaunch the app in the named `pilotty` session.
   - Replay the same interaction.
   - Confirm with snapshots and logs.

8. **Report concisely with artifacts.**
   Include:
   - exact app command and debug flags;
   - pilotty session name;
   - before/after snapshot excerpts;
   - key/input log excerpt if instrumentation was used;
   - root cause by layer;
   - files changed and validation run.
