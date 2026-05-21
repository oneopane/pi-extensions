# 01 — Pi SDK / session lifecycle research report

## 1. Executive summary

**Verdict: viable for a curated v0, uncertain for a fully general multi-client Pi workbench without SDK changes.**

The current Pi SDK can support a global daemon that owns multiple live Pi sessions/runtimes if the daemon is the in-process SDK host. The right primitive is **one daemon-owned `AgentSessionRuntime` per live runtime**, not one frontend-owned runtime. Each runtime can own one current `AgentSession`, and the daemon can expose local HTTP/WebSocket APIs for session creation, live event fan-out, prompt/steer/follow-up/abort, controller leases, and metadata links.

However, the proposal has several sharp edges:

- `AgentSessionRuntime` supports **replacement of its one active session**, not multiple sessions inside one runtime. Multiple live sessions means multiple runtime objects.
- `AgentSession.subscribe()` subscriptions are tied to a specific `AgentSession`; replacement requires resubscription.
- `bindExtensions()` is not a harmless UI-context setter. It emits `session_start` and resource discovery. A daemon should bind a **stable daemon UI broker** once per session/runtime and route UI requests to the current controller, rather than rebinding on every frontend attach/lease change.
- Some Pi state is process-global or effectively global (`resetApiProviders()`, theme/keybinding helpers used by native TUI components, HTTP dispatcher config). This is manageable for curated bundles and one daemon process, but risky for arbitrary third-party extensions and per-session profile/theme/provider mutation.
- Current PAM SDK dispatch is batch-like: it creates one `AgentSession`, runs `prompt()`, records an index, then disposes. It does not yet model daemon-owned live runtimes.

Recommended v0: build a daemon-side `RuntimeRegistry` over public SDK APIs, with daemon-owned metadata separate from Pi JSONL, stable extension UI broker per runtime, and strict curated capability profiles. Defer hot profile mutation semantics.

## 2. Exact SDK capabilities we can rely on

Public exports are sufficient for a prototype:

- Session factories:
  - `createAgentSession()` for one `AgentSession`.
  - `createAgentSessionRuntime()` for a replaceable runtime host.
  - `createAgentSessionServices()` + `createAgentSessionFromServices()` for cwd-bound service construction.
- Runtime replacement:
  - `runtime.newSession()`
  - `runtime.switchSession(sessionPath, options?)`
  - `runtime.fork(entryId, options?)`
  - `runtime.importFromJsonl(inputPath, cwdOverride?)`
  - `runtime.dispose()`
  - `runtime.setRebindSession(handler)`
  - `runtime.setBeforeSessionInvalidate(handler)`
- Session interaction:
  - `session.prompt(text, options?)`
  - `session.steer(text, images?)`
  - `session.followUp(text, images?)`
  - `session.abort()`
  - `session.clearQueue()`
  - `session.subscribe(listener)`
  - `session.messages`, `session.isStreaming`, `session.sessionId`, `session.sessionFile`
- Tree/navigation/session state:
  - `session.navigateTree(targetId, options?)`
  - `session.sessionManager.getEntries()`, `getTree()`, `getBranch()`, `getLeafId()`, `getSessionFile()`, `getSessionId()`
  - `SessionManager.create/open/continueRecent/inMemory/list/listAll/forkFrom()`
- Extension binding:
  - `session.bindExtensions({ uiContext, commandContextActions, abortHandler, shutdownHandler, onError })`
  - extension UI types are exported (`ExtensionUIContext`, `ExtensionCommandContextActions`, etc.).
- Tool/profile-ish controls:
  - creation-time `tools`, `noTools`, `customTools`
  - runtime `session.getActiveToolNames()`, `session.getAllTools()`, `session.setActiveToolsByName()`
  - extension-side `pi.registerTool()`, `pi.setActiveTools()`, `pi.getAllTools()`.
- Reload/resource discovery:
  - `session.reload()` reloads settings/resources/extensions for the current session and emits reload lifecycle events.
  - `ResourceLoader.reload()` exists; `DefaultResourceLoader` handles standard discovery.

## 3. Footguns for daemon-owned multiple runtimes

1. **Runtime/session identity split.** `AgentSessionRuntime` is a mutable container. `runtime.session` can change after new/resume/fork/import. Any daemon registry that stores only `sessionId` will lose the live object boundary.
2. **Subscriptions are not runtime subscriptions.** Event listeners attach to the current `AgentSession`; after replacement, unsubscribe and resubscribe.
3. **Extension UI binding is session-lifecycleful.** Calling `bindExtensions()` emits `session_start` and `resources_discover`; do not call it for every observer/controller attach.
4. **Dispose semantics matter.** Replacement calls `session_shutdown`, then host `beforeSessionInvalidate`, then `session.dispose()`. Daemon UI state must tear down synchronously in the hook.
5. **Abort does not clear queued messages.** `session.abort()` aborts current work and waits for idle. If “abort-takeover” means discard queued steer/follow-up work, call `session.clearQueue()` as part of daemon policy.
6. **Global mutable provider state.** Pi calls `resetApiProviders()` during `session.reload()` and `ModelRegistry.refresh()`. Multiple live runtimes with dynamically registered providers may affect each other.
7. **Native UI globals.** Some native TUI helpers use global theme/keybinding state. A daemon should avoid exposing arbitrary native Pi TUI components as-is for v0.
8. **Extensions are trusted local code.** A global daemon magnifies this: one bad curated extension can affect all sessions in-process.
9. **Cwd-bound services are real.** Switching to a session from another cwd recreates services for that cwd. Workspace isolation must be daemon-enforced, not assumed from Pi alone.
10. **PAM currently disposes SDK sessions.** Existing `packages/pam/src/sdkDispatch.ts` cannot be treated as a live-session backend without redesign.

## 4. What requires public Pi SDK changes

Not strictly needed for v0, but important before a robust product:

- A public, side-effect-light API to update extension UI bindings without re-emitting `session_start`.
- A public runtime-level event stream that survives session replacement, or an explicit replacement event API with old/new session metadata.
- First-class `runtimeId` / live runtime metadata in Pi SDK, or at least a recommended host identity model.
- Public profile/bundle mutation APIs with semantics: hot-swap vs reload/rebind vs replacement.
- Better isolation for model/provider registrations; current provider reset is process-global risk.
- Public APIs for autocomplete/theme/rendering helpers if a non-native frontend must broker extension UI faithfully.
- Optional SDK support for “controller vs observer” is not required; daemon can own it, but SDK-native hooks would reduce accidental concurrent prompts.

## 5. How to model `runtimeId` vs `sessionId/sessionFile`

Recommended daemon model:

- `runtimeId`: daemon-owned stable id for one live `AgentSessionRuntime` object. It persists across `newSession()`, `switchSession()`, and `fork()` unless the daemon intentionally creates a replacement runtime object.
- `sessionId`: Pi JSONL header id for the current session file. Changes on new/fork/switch/import.
- `sessionFile`: canonical Pi JSONL path for persistent sessions. May be absent for in-memory/no-session modes.
- `runtimeGeneration`: daemon increment every time `runtime.session` is replaced. Use to invalidate stale event cursors/UI bindings.
- `workspaceId/projectId`: daemon-owned isolation boundary mapping cwd, allowed roots, metadata/index path, curated bundle, and policy profile.

Pi JSONL remains canonical for conversation history. Daemon metadata/links should be sidecar and rebuildable where possible, like `packages/shared/src/pi/session-index` already treats session files as canonical and index records as derived.

## 6. How to attach/send prompt/steer/follow-up/abort

Daemon attach:

1. Lookup `runtimeId`.
2. Return current snapshot: `runtimeId`, `runtimeGeneration`, `sessionId`, `sessionFile`, `cwd`, `isStreaming`, `messages`, queue state.
3. Add WebSocket observer to daemon event fan-out.
4. If requesting control, acquire daemon controller lease before accepting mutating input.

Send input:

- `mode: "prompt"`
  - if idle: `await session.prompt(text, { source: "daemon" as any })`
  - if streaming: reject unless caller explicitly chooses `steer` or `follow-up`.
- `mode: "steer"`
  - `await session.steer(text, images)` or `await session.prompt(text, { streamingBehavior: "steer", source })`.
- `mode: "follow-up"`
  - `await session.followUp(text, images)` or `await session.prompt(text, { streamingBehavior: "followUp", source })`.
- `mode: "abort-takeover"`
  - daemon policy should usually: verify controller lease, call `session.clearQueue()`, call `await session.abort()`, then optionally call `session.prompt(newText, { source })` once idle.

Only one controller should be allowed to call these mutating methods at a time. Observers can subscribe to daemon fan-out only.

## 7. How extension UI should be rebound/brokered

Use a **stable daemon-side `ExtensionUIContext` broker** per runtime/session binding:

```text
Pi extension ctx.ui
  -> DaemonExtensionUiBroker
      -> current controller client if present
      -> attention queue if no controller or request needs approval
      -> safe defaults/timeouts when unavailable
```

Do not bind the frontend’s UI context directly. Frontends are transient clients; Pi sessions are daemon-owned. The broker object should survive controller lease changes and route requests dynamically.

On session replacement, use `runtime.setBeforeSessionInvalidate()` to synchronously close pending UI requests for the old session and `runtime.setRebindSession()` to bind a fresh broker to the new `runtime.session`, then resubscribe events.

For v0, implement simple brokered UI methods (`notify`, `select`, `confirm`, `input`, `editor`, `setStatus`, `setTitle`, string widgets) and explicitly reject/defer arbitrary Pi TUI component factories.

## 8. Wrong or risky assumptions in the proposed design

- **“A runtime equals a session.”** Not quite. A runtime is a replaceable live host; its current session can change.
- **“Attaching a frontend means rebinding extensions.”** Wrong for daemon architecture. Rebinding has extension lifecycle side effects.
- **“All session/profile changes can be hot-swapped.”** Wrong/unknown. Active tools can change; dynamic extension tools can register; full extension bundles/resources generally require reload or replacement.
- **“Multiple runtimes are just independent objects.”** Mostly, but global provider/theme/keybinding state can leak across runtimes.
- **“Backward compatibility is a non-goal, so extension UI is easy.”** Even curated Pi/PAM extensions use `ctx.ui`; the daemon still needs a broker or no-op policy.
- **“PAM already uses SDK sessions, so it is close.”** PAM’s current SDK path is disposable batch dispatch, not live daemon-owned orchestration.

## 9. Recommended v0 session lifecycle architecture

```text
DaemonRuntimeRegistry
  runtimeId -> RuntimeRecord

RuntimeRecord
  runtime: AgentSessionRuntime
  generation: number
  workspaceId/cwd/agentDir
  current sessionId/sessionFile
  controllerLease?: { clientId, expiresAt }
  observers: WebSocket[]
  extensionUiBroker
  daemon metadata links/index record
```

Lifecycle:

1. Daemon starts and loads workspace registry/metadata.
2. `createRuntime(workspace, target)` constructs cwd-bound services and `AgentSessionRuntime`.
3. Install `setBeforeSessionInvalidate()` and `setRebindSession()` immediately.
4. Bind stable daemon extension UI broker once for the current session.
5. Subscribe to current session and fan out normalized events.
6. On replacement, increment generation, close old UI requests, unsubscribe, bind fresh broker, resubscribe, emit `runtime.session_replaced` over WebSocket.
7. Persist daemon metadata/links separately from Pi JSONL; index JSONL opportunistically.
8. PAM service/plugin talks to daemon registry to create/use runtimes; it should not create disposable SDK sessions for live jobs.

This satisfies v0 acceptance criteria with public SDK APIs, as long as v0 keeps extension bundles curated and defers arbitrary hot profile mutation.