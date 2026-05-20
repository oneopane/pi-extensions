# @oneopane/shared

Shared headless library package for reusable Pi extension utilities.

## Pi session index

`@oneopane/shared/pi/session-index` provides a rebuildable, non-authoritative index over normal Pi session JSONL files. Pi session files remain canonical; the index stores derived metadata plus sidecar annotations and links.

```ts
import { createPiSessionIndexStore, registerSessionManager } from "@oneopane/shared/pi/session-index";
import { SessionManager } from "@earendil-works/pi-coding-agent";

const sessionManager = SessionManager.create(process.cwd());

await registerSessionManager(sessionManager, {
  namespace: "pam",
  ownerKind: "agent",
  ownerId: "agent-1",
  purpose: "worker",
  labels: { runId: "run-1" },
});

const index = createPiSessionIndexStore({ scope: "project" });
const workers = await index.query({ namespace: "pam", purpose: "worker", labels: { runId: "run-1" } });
```

### Rebuild from session roots

```ts
import { rebuildPiSessionIndex } from "@oneopane/shared/pi/session-index";

await rebuildPiSessionIndex({
  scope: "project",
  roots: [{ root: ".pi/sessions", allowMissing: true }],
  includeDefaultPiRoot: true,
  maxFiles: 1000,
});
```

### Subprocess/RPC registration

```ts
import { registerJsonModeSession, registerRpcSessionState } from "@oneopane/shared/pi/session-index";

await registerRpcSessionState(getStateResponse, { namespace: "my-extension" });
await registerJsonModeSession({ stdout, sessionDir: "/tmp/my-pi-sessions", metadata: { purpose: "subprocess" } });
```
