# Pi SDK SessionManager notes for PAM

Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md` and `examples/sdk/11-sessions.ts`.

## APIs relevant to PAM

- `createAgentSession({ sessionManager, cwd, model })` creates an `AgentSession`.
- `SessionManager.create(cwd)` creates a new persistent normal Pi session in the normal Pi session system.
- `SessionManager.open(path)` opens a specific existing normal Pi session JSONL.
- `SessionManager.continueRecent(cwd)` continues the most recent session for a cwd.
- `SessionManager.list(cwd)` and `SessionManager.listAll(cwd)` enumerate normal Pi sessions.
- `AgentSession` exposes `sessionId` and `sessionFile`.
- Session replacement/forking is runtime-level: `createAgentSessionRuntime(...)` then `runtime.newSession()`, `runtime.switchSession(path)`, and `runtime.fork(...)`.

## PAM binding policy implemented so far

- New PAM agents are metadata-only until first SDK dispatch: their `AgentSessionRef` starts as `bindingStatus: "missing"` with stable `sessionId` equal to `agentId`.
- SDK dispatch now uses `SessionManager.open(agent.session.sessionPath)` when a session path exists.
- Otherwise SDK dispatch uses `SessionManager.create(agent.cwd)` so the session is a normal Pi persistent session.
- Dispatch returns `sessionId`, `sessionPath`, `sessionRoot`, and `bindingStatus`, and PAM updates global agent metadata after the SDK call.

## Remaining design work

- Prefer an explicit create/resume helper that can be used by `pam_call_agent` before prompting.
- Add target resolution modes: `reuse` = open stored session path, `new` = create new normal session and update agent binding, `fork` = use runtime fork APIs once a parent entry id is available.
- Persist invocation-level session refs so audits can distinguish the agent's current session from the session used for a historical call.
