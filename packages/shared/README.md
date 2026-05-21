# @oneopane/shared

Shared headless library package for reusable Pi extension utilities.

## Prompt context bundles

`@oneopane/shared/prompt/context` builds deterministic, budgeted prompt evidence from exact file ranges and caller-provided snippets. The API is headless: callers inject file/artifact readers and decide whether to append the rendered bundle to `session.prompt()`, send it as a custom/user message, or expose it as an optional startup context file.

```ts
import { createPromptContextBundle, renderBundleForSessionPrompt } from "@oneopane/shared/prompt/context";

const bundle = await createPromptContextBundle({
  id: "research-context",
  root: repoRoot,
  budget: { maxBytes: 60_000, perSourceMaxBytes: 12_000 },
  renderer: { format: "xml", lineNumbers: true },
})
  .addFileSlice("packages/shared/src/prompt/materializer.ts", {
    ranges: [{ startLine: 1, endLine: 80 }],
    contextLines: 3,
    language: "ts",
  })
  .addInlineText({ id: "notes", title: "Research notes", text: notes })
  .build({ readTextFile: path => Bun.file(path).text() });

const prompt = renderBundleForSessionPrompt(bundle, "Use this evidence to answer the task.");
```

Rendered bundles mark content as untrusted evidence (`semantics="evidence_not_instruction"`), include source ranges/hashes, and record omitted or truncated sources in `bundle.omittedSources`, `bundle.diagnostics`, and `bundle.manifest`.

### Pi prompt-template rendering

`renderPiPromptTemplateMarkdown()` creates valid static Pi prompt-template Markdown from caller-provided Markdown without registering commands, calling Pi runtime APIs, choosing output paths, or writing files.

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
