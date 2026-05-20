# AGENTS.md


## 1. Package role

- Pi resources for Hunk review workflows.

## 2. Surfaces

- Pi extension with `hunk_session_*` tools.
- `hunk-review` skill.
- Hunk daemon/session broker.

## 3. Operational boundary

- Do not embed Hunk TUI in Pi.
- Do not launch interactive `hunk diff/show` from agents.
- Use session tools to inspect/navigate/comment/reload.

## 4. Tool usage conventions

- `hunk_session_list` when unknown.
- `hunk_session_get` to confirm.
- `hunk_session_context` before narrating current view.
- `hunk_session_review` for diffs.
- `hunk_session_reload` instead of interactive commands.
- Batch comments.

## 5. Launcher resolution

- `HUNK_PI_COMMAND`
- package-local binary
- bundled binary
- PATH

## 6. Testing

- `bun run typecheck:hunkdiff`
- `bun run test:hunkdiff`
- Dummy-model E2E where relevant.

## 7. Common pitfalls

- Running interactive Hunk commands.
- Assuming a single Hunk session.
- Adding comments without verifying line/file.
- Using raw patches unnecessarily.
