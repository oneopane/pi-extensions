# Extension UI broker and attention

Draft status: substantive draft.

This document defines the daemon-side UI broker and attention model. It comes before the OpenTUI/Solid frontend design because it defines the product contract that any frontend must implement.

The broker exists because daemon-owned Pi sessions and transient frontend clients have different lifetimes. Pi extensions may call `ctx.ui`, but the frontend must not be bound directly into the Pi session. Instead, the daemon binds a stable UI broker to each runtime/session generation and routes structured UI needs to clients or an attention queue.

Brokered UI is declarative and schema-validated. Daemon services and curated Pi extensions may request known UI shapes; they may not ship arbitrary Solid/OpenTUI code through the daemon protocol.

## Goals

1. Let curated Pi extensions and session adapters request human attention without owning frontend UI.
2. Preserve daemon runtime ownership: frontend attach/detach must not rebind Pi extensions.
3. Support unattended/background runtimes safely.
4. Make UI requests durable enough to survive frontend restart when appropriate.
5. Define a constrained, declarative, schema-validated UI protocol that can map to an intentional OpenTUI component system later.
6. Fail visibly for unsupported arbitrary custom UI instead of silently no-oping.

## Non-goals

- Do not provide arbitrary `ctx.ui.custom()` compatibility in v0/v0.5.
- Do not serialize random Pi TUI components to the frontend.
- Do not let extension UI requests bypass controller leases or capability policy.
- Do not make attention state canonical in Pi JSONL.
- Do not require OpenTUI-specific types in the daemon protocol; frontend rendering is an implementation detail.
- Do not confuse trusted local workbench plugins with daemon-brokered extension UI requests.

## Core concept

```text
Pi extension / session adapter
  calls ctx.ui.*
      ↓
DaemonExtensionUiBroker bound to current runtime/session generation
      ↓
daemon attention/router/policy
      ↓
attached controller client, observers, persisted attention queue, or safe default
```

The broker is part of the daemon runtime record, not part of a frontend connection.

Key invariants:

1. One live runtime can have many observing clients but only one controller lease.
2. Frontends answer structured daemon requests; they are not Pi `ExtensionUIContext` objects.
3. Every blocking UI request is associated with `runtimeId` and `runtimeGeneration` when it originates from a runtime.
4. Requests from old runtime generations cannot resolve into the new session after replacement.
5. Security-sensitive requests default deny/cancel when no capable controller is attached.

## Broker lifecycle

Broker lifecycle follows runtime/session lifecycle in `03-daemon-runtime-lifecycle.md`.

1. Runtime is created.
2. Daemon creates a `DaemonExtensionUiBroker` for the runtime.
3. Daemon binds the broker to the current Pi session via `session.bindExtensions(...)`.
4. Broker emits structured UI/attention requests to the daemon router.
5. On session replacement:
   - close/cancel pending requests tied to the old `runtimeGeneration`;
   - increment `runtimeGeneration`;
   - bind the broker or broker child to the new session;
   - emit generation-aware cancellation/rebind events.
6. On runtime close/lost:
   - cancel all pending requests;
   - mark persisted attention items `cancelled` or `runtime_lost`.

Open implementation choice: either one broker object survives across generations, or each generation gets a broker child. The protocol requirement is generation fencing, not object identity.

## Request classification

v0.5 should support only the structured request kinds needed to prove the contract: `notify`, `status`, `confirm`, and `select`. `input` and `editor` remain in the model as later-compatible shapes, but should not be required until prompt/editor ownership is proven.

### Class A: status/notification, no response required

Examples:

- `notify`
- `setStatus`
- `setTitle`
- progress/status line updates
- non-blocking diagnostics

Behavior:

- broadcast to attached clients;
- persist latest status when useful;
- optionally create low-severity attention item if no clients are attached;
- never block the Pi extension call longer than necessary.

### Class B: blocking choice/confirmation

Examples:

- `confirm`
- `select`
- approval/checkpoint decisions

Behavior:

- route to current capable controller if attached;
- optionally show to observers as read-only;
- if no capable controller exists, create attention item and wait until timeout/deadline;
- resolve by safe default on timeout or unattended state;
- include origin and policy metadata.

### Class C: blocking text/editor input

Examples:

- `input`
- `editor`
- multiline text edits

Behavior:

- not required for v0.5, but should fit the same request/response model;
- require a capable attached controller;
- if unattended, create attention item or fail with explicit unavailable response;
- never mutate a frontend editor buffer without controller/user-visible action.

### Class D: frontend editor operations

Examples:

- suggest editor text;
- insert generated artifact into composer;
- request current draft text.

Behavior:

- treat as controller-scoped UI state;
- if no controller is attached, create an attention item with suggested action;
- do not treat daemon as owner of a global editor buffer.

### Class E: arbitrary custom UI/components

Examples:

- `ctx.ui.custom()` with Pi TUI component factories;
- custom footer/header/editor components;
- arbitrary extension-supplied render functions.

Behavior:

- unsupported by default;
- return explicit `unsupported` diagnostics or create an attention item describing the unsupported UI;
- do not silently no-op;
- future support requires a deliberate OpenTUI-native component-extension model.

## Structured request model

Protocol-level request shape:

```ts
type UiRequest = {
  schemaVersion: string;
  uiRequestId: string;
  attentionId?: string;

  runtimeId?: string;
  runtimeGeneration?: number;
  workspaceId?: string;
  projectId?: string;

  kind:
    | "notify"
    | "status"
    | "confirm"
    | "select"
    | "input"
    | "editor"
    | "approval"
    | "unsupported";

  title: string;
  body?: string;
  severity?: "info" | "warning" | "danger";
  priority?: "low" | "normal" | "high" | "urgent";

  origin: UiOrigin;
  policy: UiRequestPolicy;
  routing?: UiRoutingPolicy;
  persistence?: UiPersistencePolicy;
  cancellation?: UiCancellationPolicy;
  capabilityRequirements?: string[];
  accessibility?: UiAccessibility;
  presentation?: UiPresentationHint;

  options?: UiOption[];
  defaultResponse?: unknown;
  initialValue?: unknown;
  deadlineAt?: string;

  status: "open" | "answered" | "expired" | "cancelled" | "unsupported";
  createdAt: string;
  updatedAt: string;
};

type UiOrigin = {
  extensionId?: string;
  toolName?: string;
  service?: "runtime" | "orchestration" | "context-artifact" | "daemon";
  command?: string;
  objectRef?: string;
  summary?: string;
};

type UiRequestPolicy = {
  requiresController?: boolean;
  requiresLease?: boolean;
  sensitivity?: "normal" | "filesystem" | "network" | "execution" | "security";
  defaultAction?: "allow" | "deny" | "cancel" | "timeout";
  timeoutMs?: number;
  audit?: boolean;
};

type UiRoutingPolicy = {
  target?: "controller" | "any-attached-client" | "attention-queue" | "broadcast";
  observerVisibility?: "hidden" | "summary" | "read-only";
  unattendedBehavior?: "queue" | "cancel" | "deny" | "use-default";
};

type UiPersistencePolicy = {
  persistAttention?: boolean;
  retainAfterResolution?: boolean;
  redactBody?: boolean;
};

type UiCancellationPolicy = {
  cancelOnRuntimeGenerationChange?: boolean;
  cancelOnRuntimeClose?: boolean;
  updateKey?: string;
};

type UiAccessibility = {
  label: string;
  description?: string;
  destructiveActionLabel?: string;
};

type UiPresentationHint = {
  preferredSurface?: "toast" | "right-rail" | "modal" | "inline" | "command-palette";
  blocking?: boolean;
  groupKey?: string;
};

type UiOption = {
  id: string;
  label: string;
  description?: string;
  danger?: boolean;
  value?: unknown;
};
```

The protocol should avoid OpenTUI-specific component names. `presentation` is a hint; each frontend chooses rendering. Required request data includes schema version, stable request id, source/scope, priority/severity, routing policy, timeout/default behavior, persistence policy, cancellation/update semantics, capability requirements, and accessible labels.

## Response model

```ts
type UiResponse = {
  uiRequestId: string;
  attentionId?: string;
  runtimeId?: string;
  runtimeGeneration?: number;
  leaseId?: string;
  leaseGeneration?: number;
  response:
    | { kind: "confirmed"; value: boolean }
    | { kind: "selected"; optionId: string; value?: unknown }
    | { kind: "input"; value: string }
    | { kind: "editor"; value: string }
    | { kind: "cancelled"; reason?: string }
    | { kind: "unsupported"; reason?: string };
  clientId: string;
  respondedAt: string;
};
```

Validation:

1. Request exists and is still open.
2. Runtime/generation matches if request is runtime-bound.
3. Controller lease is present if `requiresLease` or `requiresController`.
4. Client capability supports the response kind.
5. Request has not expired or been cancelled by generation replacement.

## Attention items

Attention is the persisted/user-visible representation of unresolved workbench needs.

Attention can originate from:

- extension UI broker requests;
- daemon/runtime errors;
- controller lease takeover requests;
- project alias collisions;
- orchestration approvals/checkpoints;
- context/artifact export or insertion confirmations;
- unsupported UI diagnostics.

Attention item shape:

```ts
type AttentionItem = {
  attentionId: string;
  workspaceId?: string;
  projectId?: string;
  runtimeId?: string;
  runtimeGeneration?: number;
  source: "ui-request" | "daemon" | "runtime" | "orchestration" | "context-artifact";
  kind: string;
  severity: "info" | "warning" | "danger";
  status: "open" | "answered" | "expired" | "cancelled" | "resolved";
  title: string;
  summary?: string;
  objectRefs: string[];
  defaultAction?: string;
  deadlineAt?: string;
  createdAt: string;
  updatedAt: string;
  dedupeKey?: string;
};
```

Attention items are daemon-store objects and graph nodes. They are not Pi JSONL transcript entries, though optional breadcrumbs may be written for debugging/compatibility.

## Routing rules

### Attached controller available

If a capable controller is attached:

- route blocking request to controller;
- show modal or focused attention UI based on presentation hint;
- broadcast read-only summary to observers if appropriate;
- require lease token for responses that mutate or approve risky work.

### Observers only

If observers exist but no controller:

- show request in observer attention queue;
- allow observer to request/acquire control if policy permits;
- do not let observer answer controller-required request without lease;
- apply timeout/default if no controller answers.

### No clients attached

If no clients are attached:

- persist attention item when useful;
- for security-sensitive requests, default deny/cancel;
- for non-sensitive informational requests, store latest status or drop after logging;
- never auto-allow because the runtime is unattended.

### Runtime generation changes

When runtime generation changes:

- cancel requests tied to old generation unless explicitly marked generation-independent;
- emit `ui.request_cancelled` / `attention.changed`;
- reject late responses with `runtime_generation_mismatch` or `ui_request_cancelled`.

## Safe defaults

Default behavior by sensitivity:

| Sensitivity | No controller default | Notes |
|---|---|---|
| `normal` | timeout/cancel or queue | Depends on request kind. |
| `filesystem` | deny/cancel | Especially writes/deletes. |
| `network` | deny/cancel | Unless profile explicitly allows unattended. |
| `execution` | deny/cancel | Tool execution approvals must be explicit. |
| `security` | deny/cancel | Never auto-allow. |

Default behavior by kind:

| Kind | No controller default |
|---|---|
| `notify` | log/status; no blocking. |
| `status` | update latest status. |
| `confirm` | use policy default, usually false/cancel. |
| `select` | use explicit default option only if policy says safe; otherwise cancel. |
| `input` | unavailable/cancel. |
| `editor` | unavailable/cancel or create suggested action. |
| `unsupported` | diagnostic attention item. |

## Persistence and graph links

Persist:

- open attention items;
- answered/expired/cancelled attention summaries for audit when policy requires;
- security-sensitive UI request metadata;
- response actor/client and lease ref;
- graph edges to runtime, session generation, project, service object, artifact, or orchestration run.

Do not persist by default:

- arbitrary large editor contents unless user submits them;
- full command output or transcript content in attention body;
- secret tokens or environment variables.

Graph examples:

```text
AttentionItem --about--> RuntimeGeneration
AttentionItem --requested-by--> Extension/Tool
AttentionItem --resolved-by--> Client/ControllerLease
AttentionItem --blocks--> OrchestrationRun
AttentionItem --about--> Artifact
```

## Protocol touchpoints

HTTP:

```text
GET  /v0/attention
GET  /v0/attention/:attentionId
POST /v0/attention/:attentionId/respond
POST /v0/runtimes/:runtimeId/ui/respond
```

WebSocket methods/events:

```text
ui.respond
ui.request
ui.resolved
ui.cancelled
attention.opened
attention.changed
attention.resolved
```

Example UI request event:

```json
{
  "v": "2026-05-21.v0",
  "eventId": "evt_ui_01",
  "type": "event",
  "ts": "2026-05-21T12:00:06.000Z",
  "topic": "ui.request",
  "runtimeId": "rt_main",
  "runtimeGeneration": 3,
  "payload": {
    "schemaVersion": "2026-05-21.v0",
    "uiRequestId": "ui_req_9",
    "attentionId": "attn_9",
    "kind": "confirm",
    "title": "Allow command?",
    "body": "The session wants to run a filesystem-changing command.",
    "severity": "danger",
    "priority": "urgent",
    "origin": { "extensionId": "policy-gate", "toolName": "bash" },
    "policy": {
      "requiresController": true,
      "requiresLease": true,
      "sensitivity": "execution",
      "defaultAction": "deny",
      "timeoutMs": 10000,
      "audit": true
    },
    "routing": {
      "target": "controller",
      "observerVisibility": "summary",
      "unattendedBehavior": "deny"
    },
    "persistence": { "persistAttention": true, "retainAfterResolution": true },
    "cancellation": { "cancelOnRuntimeGenerationChange": true, "cancelOnRuntimeClose": true },
    "capabilityRequirements": ["runtime.control", "ui.respond.confirm"],
    "accessibility": { "label": "Allow command?", "destructiveActionLabel": "Deny" },
    "status": "open",
    "createdAt": "2026-05-21T12:00:06.000Z",
    "updatedAt": "2026-05-21T12:00:06.000Z"
  }
}
```

## Mapping Pi UI calls to structured requests

Initial mapping:

| Pi/extension need | Broker behavior |
|---|---|
| notify/toast/status | Class A `notify`/`status`. |
| confirm | Class B `confirm`. |
| select/list choice | Class B `select`. |
| input text | Class C `input`, v1/later. |
| editor/multiline | Class C `editor`, v1/later. |
| set editor text | Class D suggested action; controller-scoped. |
| custom component | Class E `unsupported` diagnostic unless curated component model supports it. |
| footer/header component | Unsupported by default; maybe future workbench contribution point. |

The broker should return the closest Pi-compatible value when unsupported, but only after emitting a visible diagnostic. For blocking unsupported requests, prefer explicit cancellation/unsupported response over silent success.

## Relationship to future OpenTUI component extensions

A future workbench can support extension-like UI without arbitrary Pi TUI compatibility.

Potential model:

1. **Structured request kinds**: notify/status/confirm/select first; input/editor later. Safe and portable.
2. **Declarative component specs**: predefined schemas for forms, tables, inspectors, progress, diff views. Rendered by workbench-owned OpenTUI components.
3. **Trusted local workbench plugins**: curated, installed Solid/OpenTUI code loaded under an explicit local trust boundary and capability policy.

Do not jump directly to trusted custom components. First design the OpenTUI component vocabulary and structured schemas. This is tracked in `review-log.md` as an intentional UI design pass.

## Frontend rendering expectations

Any frontend should be able to render the basic attention model. OpenTUI/Solid should likely provide:

- right-rail attention queue;
- modal overlay for attached-session blocking request;
- status/toast area for notifications;
- read-only observer display;
- controller-only response controls;
- expired/cancelled diagnostics;
- audit/provenance details on demand.

The daemon protocol should not depend on these exact components, but the request model should be expressive enough for them.

## v0.5 acceptance criteria

The UI broker/attention layer is successful when:

1. daemon binds a stable broker to a runtime/session generation;
2. frontend attach/detach does not trigger extension rebinding;
3. `notify`/`status` requests are visible to attached clients;
4. `confirm` request routes to attached controller and returns answer to extension;
5. `select` request routes to attached controller and returns selected option;
6. observer-only clients can see but not answer controller-required requests;
7. unattended security-sensitive confirmations default deny/cancel;
8. runtime session replacement cancels stale generation-bound requests;
9. unresolved requests appear in persisted attention queue;
10. unsupported custom UI creates visible diagnostic rather than silent no-op.

## Risks and open questions

| Risk/question | Status |
|---|---|
| Mapping current Pi `ExtensionUIContext` methods exactly | Needs code inspection/spike. |
| Exact v1 design for `input`/`editor` broker requests | Open; v0.5 excludes them unless a spike changes the decision. |
| How much attention history to retain | Needs privacy/retention policy. |
| Whether observer can request control directly from attention item | Product decision. |
| Declarative component schema design | Deferred to UI design pass. |
| Trusted custom OpenTUI component plugins | Future only; requires security/capability model. |
| Broker implementation across runtime generations | Open implementation choice; protocol requires generation fencing. |

## Non-goals for this layer

- Native Pi UI parity.
- Browser-style arbitrary remote component rendering.
- Treating current extension overlays as canonical product UX.
- Storing UI request state in Pi JSONL as the source of truth.
- Allowing unattended risky actions by default.
