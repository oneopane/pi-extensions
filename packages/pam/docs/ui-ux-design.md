# PAM UI/UX redesign: object/projection/action architecture

## 0. Design center

> **PAM’s UI should be a projection/action layer over durable orchestration objects; commands are merely entry points into object inspection, relation traversal, and safe state transitions.**

The core triad is:

```ts
PamObjectRef -> PamObjectProjection -> PamObjectAction[]
```

Everything else — `/pam inspect`, attention, topology, lineage, manifests, replay, policy explanation, run monitoring — should be implemented as views over that triad.

PAM should become an **interactive semantic shell over durable orchestration state**, not a dashboard of commands and not a prettier wrapper around tools.

---

# 1. Goals

## Primary UX goals

1. Make PAM object-centric.
2. Make every durable object inspectable.
3. Make object relations navigable.
4. Make safe next actions explicit.
5. Make attention/actionability more important than telemetry.
6. Make manifests first-class execution witnesses.
7. Make topology, timeline, lineage, replay, and policy trace core debugging surfaces.
8. Keep all UI grounded in Pi extension/TUI APIs.

## Non-goals for this pass

- Do not replace PAM’s storage engine.
- Do not remove existing tool names.
- Do not break `src/sdk.ts` or `src/services.ts` public barrels.
- Do not require a web UI.
- Do not invent unsupported Pi UI APIs.
- Do not implement true background execution unless separately designed.

---

# 2. Core model

## 2.1 `PamObjectRef`

Create a canonical object reference type.

**New file:**

```text
agent/extensions/pam/src/core/objects/types.ts
```

```ts
export type PamObjectType =
  | "run"
  | "task"
  | "invocation"
  | "manifest"
  | "agent"
  | "revision"
  | "policy"
  | "artifact"
  | "flowGraph"
  | "attentionItem";

export type PamObjectRef =
  | { type: "run"; id: string }
  | { type: "task"; id: string }
  | { type: "invocation"; id: string }
  | { type: "manifest"; id: string }
  | { type: "agent"; id: string }
  | { type: "revision"; id: string }
  | { type: "policy"; id: string }
  | { type: "artifact"; id: string }
  | { type: "flowGraph"; id: string }
  | { type: "attentionItem"; id: string };
```

### Ref string grammar

Support compact strings everywhere:

```text
run:run-abc
task:task-abc
invocation:invocation-abc
manifest:invocation-abc
agent:repo-summarizer
revision:agent-rev-abc
policy:read-only
artifact:artifact-abc
flowGraph:flow-graph-abc
attentionItem:attn-abc
```

Also support short aliases:

```text
r:run-abc
t:task-abc
i:invocation-abc
m:invocation-abc
a:repo-summarizer
rev:agent-rev-abc
p:read-only
art:artifact-abc
fg:flow-graph-abc
attn:attn-abc
```

Add helpers:

```ts
export function parsePamObjectRef(input: string): PamObjectRef | undefined;
export function formatPamObjectRef(ref: PamObjectRef): string;
export function refEquals(a: PamObjectRef, b: PamObjectRef): boolean;
```

---

## 2.2 `PamRelationEdge`

Relations are generic. Execution lineage is a specialized subset, not a separate primary model.

```ts
export type PamRelationKind =
  | "contains"
  | "produced"
  | "consumed"
  | "caused"
  | "derived-from"
  | "retry-of"
  | "rerun-of"
  | "shadow-of"
  | "fork-of"
  | "approved-by"
  | "blocked-by"
  | "governed-by"
  | "rendered-from"
  | "replayed-from";

export interface PamRelationEdge {
  edgeId: string;
  from: PamObjectRef;
  to: PamObjectRef;
  relation: PamRelationKind;
  createdAt: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}
```

### Relation rules

Examples:

- run `contains` task
- task `caused` invocation
- invocation `produced` manifest
- invocation `governed-by` policy
- policy decision `blocked-by` policy/rule
- manifest `rendered-from` revision
- artifact `produced` invocation
- artifact `consumed` task
- invocation `retry-of` invocation
- run `rerun-of` run
- manifest `replayed-from` manifest
- revision `derived-from` previous revision
- revision `approved-by` approval event / operator metadata

### Persistence strategy

Use two classes of relations:

1. **Derived relations**
   - Computed from existing `MeshState`, events, manifests, flow graphs.
   - No persistence needed.
   - Covers `contains`, `produced`, `consumed`, `governed-by`, `rendered-from`.

2. **Semantic lineage relations**
   - Persisted because they represent operator/runtime intent.
   - Covers `retry-of`, `rerun-of`, `shadow-of`, `fork-of`, `replayed-from`, `approved-by`.

Extend `MeshState`:

**File:**

```text
agent/extensions/pam/src/core/types/runtime.ts
```

Add:

```ts
export interface MeshState {
  // existing fields...
  relations?: Record<Id, PamRelationEdge>;
  attentionItems?: Record<Id, AttentionItem>;
}
```

Update `MeshStore.emptyState()` in:

```text
agent/extensions/pam/src/store.ts
```

to initialize:

```ts
relations: {},
attentionItems: {},
```

Add repository methods in:

```text
agent/extensions/pam/src/core/storage/runtimeRepo.ts
```

```ts
async recordRelation(edge: PamRelationEdge): Promise<PamRelationEdge>;
async listRelations(ref?: PamObjectRef): Promise<PamRelationEdge[]>;
```

### Store access rule

Do not create a fresh `MeshStore` for every UI/service call. The current `MeshStore.update()` queue is instance-local, so multiple instances can race in-process.

Add a singleton-backed helper in the extension runtime:

```ts
let runtimeStore: MeshStore | undefined;

export function getPamStore(): MeshStore {
  return runtimeStore ??= new MeshStore(process.env.PAM_STORE_DIR ?? DEFAULT_STORE_DIR);
}

export const store = getPamStore;
```

A keyed singleton by `(cwd, root)` is acceptable if tests or CLI callers need multiple stores in one process. Longer term, add file locking for cross-process mutation; the singleton only solves in-process races.

---

## 2.3 Timeline events

Create normalized timeline events for all projections.

```ts
export interface TimelineEvent {
  id: string;
  timestamp: string;
  label: string;
  eventType?: string;
  severity?: "info" | "warn" | "error" | "critical";
  refs?: PamObjectRef[];
  details?: Record<string, unknown>;
}
```

Timeline events can be derived from:

- `events.jsonl`
- `createdAt` / `updatedAt`
- invocation start/completion
- task state transitions
- policy decisions
- approval events
- manifest creation events

---

## 2.4 `PamObjectAction`

Actions are state-sensitive and capability-aware.

```ts
export type PamObjectActionKind =
  | "inspect"
  | "rerun"
  | "retry"
  | "replay"
  | "approve"
  | "audit"
  | "diff"
  | "explain-policy"
  | "open-manifest"
  | "open-topology"
  | "open-timeline"
  | "open-lineage"
  | "open-artifact"
  | "open-session"
  | "switch-session"
  | "fork-session"
  | "new-session-from-invocation"
  | "acknowledge"
  | "resolve-attention";

export interface PamObjectAction {
  actionId: string;
  label: string;
  kind: PamObjectActionKind;
  target: PamObjectRef;
  enabled: boolean;
  reasonDisabled?: string;
  risk?: "safe" | "review" | "dangerous";
  requiresConfirmation?: boolean;
  metadata?: Record<string, unknown>;
}
```

### Action rules

Examples:

#### Run

- `inspect`: always enabled
- `audit`: enabled if run exists
- `open-topology`: enabled if run has flow graph or invocations
- `open-timeline`: always enabled
- `open-lineage`: enabled if relations exist
- `rerun`: enabled if enough replay input exists
- `diff`: enabled only when user selects another run

#### Invocation

- `inspect`: always
- `open-manifest`: enabled if manifest exists
- `explain-policy`: enabled if manifest/policy snapshot exists
- `retry`: enabled if invocation failed and replay input exists
- `open-timeline`: always

#### Manifest

- `inspect`: always
- `replay`: enabled only if manifest has replay input ref
- `diff`: enabled when another manifest is selected
- `explain-policy`: enabled if policy snapshot exists

#### Revision

- `approve`: enabled when status is `draft`
- disabled if already active/approved
- risk: `review`
- requires confirmation: true

#### Policy

- `inspect`: always
- `explain-policy`: enabled when invoked from invocation/run context
- direct policy object alone can show policy usage

#### Attention item

- `inspect`: always
- `acknowledge`: enabled if open
- `resolve-attention`: enabled if open/acknowledged

---

## 2.5 `PamObjectProjection`

This is the universal view model.

```ts
export interface PamObjectProjection {
  ref: PamObjectRef;

  title: string;
  subtitle?: string;

  status?: string;
  severity?: "info" | "warn" | "error" | "critical";

  summary?: string;

  provenance: PamObjectRef[];

  relations: Array<{
    label: string;
    ref: PamObjectRef;
    relation?: PamRelationKind;
  }>;

  timeline: TimelineEvent[];

  actions: PamObjectAction[];

  sections?: Array<{
    title: string;
    kind: "text" | "json" | "markdown" | "table" | "list";
    content: unknown;
  }>;

  raw?: unknown;
}
```

Everything in the UI renders this.

---

# 3. Projection service

## 3.1 New service surface

Create:

```text
agent/extensions/pam/src/services/projections.ts
```

Export:

```ts
export async function inspectPamObject(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<PamObjectProjection>;

export async function listPamObjects(
  ctx: ServiceContext,
  type: PamObjectType,
  options?: { limit?: number; query?: string }
): Promise<PamObjectProjection[]>;

export async function searchPamObjects(
  ctx: ServiceContext,
  query: string,
  options?: {
    types?: PamObjectType[];
    limit?: number;
  }
): Promise<PamObjectProjection[]>;

export async function attentionProjectionService(
  ctx: ServiceContext,
  options?: { includeResolved?: boolean; limit?: number }
): Promise<PamObjectProjection[]>;

export async function topologyProjectionService(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<PamObjectProjection>;

export async function timelineProjectionService(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<TimelineEvent[]>;

export async function lineageProjectionService(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<{
  root: PamObjectRef;
  edges: PamRelationEdge[];
  nodes: PamObjectProjection[];
}>;

export async function derivePamObjectActions(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<PamObjectAction[]>;
```

Update:

```text
agent/extensions/pam/src/services/index.ts
agent/extensions/pam/src/services.ts
```

to export projection services.

---

# 4. Object projection behavior

## 4.1 Run projection

Input:

```ts
{ type: "run", id: runId }
```

Source:

- `state.runs[runId]`
- tasks with `task.runId === runId`
- invocations with `invocation.runId === runId`
- flow graphs with matching `flowId` or invocation refs
- events with `runId` or `causality.runId`
- artifacts linked through events

Projection:

```ts
title: `Run ${runId}`
subtitle: `${status} · ${rootTaskCount} root task(s)`
status: run.status
severity:
  failed/blocked -> error
  running/open -> warn
  succeeded -> info
relations:
  - contains task refs
  - contains invocation refs
  - contains flowGraph refs
  - produced artifact refs
timeline:
  - run created
  - task enqueued/running/completed
  - invocation started/completed
  - policy decisions
  - manifest created
actions:
  - inspect
  - audit
  - open-topology
  - open-timeline
  - open-lineage
  - rerun if replayable
```

Sections:

- Overview
- Tasks table
- Invocations table
- Gates
- Artifacts
- Recent events

---

## 4.2 Task projection

Source:

- `state.tasks[taskId]`
- parent run
- agent
- invocation using `taskId`
- attachments/artifacts

Relations:

- run contains task
- task caused invocation
- task consumed artifacts
- task governed-by policy if task/run execution policy exists

Actions:

- inspect
- open invocation
- open run
- retry if failed and invocation replayable

---

## 4.3 Invocation projection

Source:

- `state.invocations[invocationId]`
- task
- run
- manifest ref
- target/caller agents
- structured output
- usage
- activities

Relations:

- invocation belongs to run/task
- invocation targets agent
- invocation produced manifest
- invocation governed-by policy
- invocation rendered-from revision through manifest
- invocation parentInvocationId if present

Actions:

- inspect
- open-manifest
- explain-policy
- retry if failed and replayable
- open-timeline
- open-lineage

Sections:

- Status
- Agent/caller/target
- Structured output
- Usage/cost
- Manifest
- Activities
- Session ref

---

## 4.4 Manifest projection

Manifest ID should be the invocation ID because manifest path is currently:

```text
invocations/manifests/<invocationId>.json
```

Source:

- `store.invocationManifestsDir`
- manifest file
- invocation state if present

Relations:

- manifest rendered-from revision
- manifest governed-by policy
- manifest belongs to invocation/run/task
- manifest rendered system/task prompt snapshots
- manifest replayed-from another manifest if relation exists

Actions:

- inspect
- replay if replay input exists
- diff
- explain-policy
- open invocation
- open agent
- open policy

Sections:

- Execution identity
- Rendered prompts
- Input hash
- Policy snapshot
- Tool surface
- Model config
- Replay eligibility

### Replay requirement

Current manifests have `inputHash` but not enough raw input to replay.

Add optional manifest field:

```ts
replayInputRef?: {
  path: string;
  sha256: string;
  redactionPolicy: string;
}
```

Add method:

```ts
MeshStore.writeReplayInputSnapshot(invocationId: string, value: unknown)
```

or place in manifest builder.

Replay action is:

- disabled for old manifests with no `replayInputRef`
- enabled for new manifests with replay snapshot

---

## 4.5 Agent projection

Source:

- `state.typedRegistry.agents[agentId]`
- `state.typedAgentRevisions`
- durable runtime agent record if present

Relations:

- agent has revisions
- agent used by invocations
- agent default governed-by policy
- agent produced runs/invocations historically

Actions:

- inspect
- run
- show revisions
- open source
- approve draft revisions if any

---

## 4.6 Revision projection

Source:

- `state.typedAgentRevisions[revisionId]`

Relations:

- revision belongs to agent
- revision derived-from previousRevisionId
- revision rendered manifests
- revision approved-by approval relation/event

Actions:

- approve if draft
- inspect
- open agent
- diff with previous revision if available

Trust section must show:

- `trustOrigin`
- `status`
- `persistence`
- `createdByInvocationId`
- `createdByAgentId`
- `rationale`
- `sourceHash`
- `sourcePath`

---

## 4.7 Policy projection

Source:

- `state.typedRegistry.policies[policyId]`
- builtin policies

Relations:

- policy governed invocations
- policy blocked-by/allowed decisions
- policy used by agents as defaults

Actions:

- inspect
- explain usage
- show affected invocations
- diff policy snapshots if selected

Sections:

- Authored policy
- Enforced tool allowlist
- Limits
- Filesystem declarations
- Recent decisions

---

## 4.8 Artifact projection

Source:

- `state.artifacts[artifactId]`

Relations:

- artifact produced by event/invocation
- artifact consumed by task/invocation
- artifact derived-from artifact if relation exists

Actions:

- inspect
- open excerpt if allowed
- validate schema if JSON/YAML
- audit if report/audit artifact

---

## 4.9 Flow graph projection

Source:

- `state.flowGraphs[flowGraphId]`

Relations:

- flow graph contains invocation nodes
- flow graph belongs to run if inferable
- graph edges represented as relation-like topology

Actions:

- inspect
- open topology
- open related run
- open failed node

Sections:

- Topology tree
- Nodes
- Edges
- Failed/blocked critical path

---

## 4.10 Attention item projection

Source:

- derived attention projection
- optionally persisted acknowledgment state

Relations:

- attention item points to affected object refs

Actions:

- inspect affected object
- acknowledge
- resolve
- audit
- retry/rerun if relevant

---

# 5. Attention model

## 5.1 Type

Add:

```ts
export interface AttentionItem {
  itemId: Id;
  severity: "info" | "warn" | "error" | "critical";
  status: "open" | "acknowledged" | "resolved";
  kind:
    | "run-failed"
    | "policy-blocked"
    | "approval-required"
    | "output-invalid"
    | "retry-storm"
    | "stale-running"
    | "orphaned-flow"
    | "manifest-replayable"
    | "audit-gap";
  title: string;
  summary: string;
  objectRefs: PamObjectRef[];
  createdAt: string;
  updatedAt: string;
  dedupeKey: string;

  acknowledgedBy?: string;
  acknowledgedInSessionPath?: string;
  acknowledgedAt?: string;
  resolvedBy?: string;
  resolvedInSessionPath?: string;
  resolvedAt?: string;
}
```

Attention is derived operational state plus persisted global status/provenance. MVP should persist acknowledgements/resolutions globally, with operator/session metadata attached. Later multi-operator views can add scoped status such as `operatorStatus?: Record<string, "seen" | "acknowledged" | "muted">`.

## 5.2 Derived attention rules

Implement in `attentionProjectionService()`:

| Rule | Severity | Object refs |
|---|---:|---|
| failed task/run | error | run/task/invocation |
| blocked policy decision | critical/error | decision target, policy |
| draft revision pending | warn | revision/agent |
| structured output invalid | error | invocation/manifest |
| running task older than threshold | warn | run/task |
| outbox non-empty for too long | warn | task/run |
| repeated failures same agent | warn/error | agent/runs |
| manifest replayable after failure | info/warn | manifest/invocation |

## 5.3 UI behavior

`/pam` default view is attention-first:

```text
PAM Attention
✗ run failed          implement-with-review failed at reviewer
⚠ approval required  draft revision repo-reviewer
⚠ output invalid     repo-summarizer missing pam_final_output
```

If no attention items:

```text
PAM is quiet.
Recent:
  run run-abc succeeded
  agent repo-summarizer active
```

## 5.4 Replace dashboard noise

Update `refreshPamUi()`:

- footer status should summarize highest attention severity
- widget should show only:
  - critical/warn attention
  - active long-running execution
  - pending approvals

Avoid permanent telemetry unless `/pam dashboard` is enabled.

---

# 6. UI architecture

## 6.1 New UI files

Create:

```text
agent/extensions/pam/src/ui/components.ts
agent/extensions/pam/src/ui/objectShell.ts
agent/extensions/pam/src/ui/inspectView.ts
agent/extensions/pam/src/ui/objectList.ts
agent/extensions/pam/src/ui/attentionView.ts
agent/extensions/pam/src/ui/topologyView.ts
agent/extensions/pam/src/ui/timelineView.ts
agent/extensions/pam/src/ui/lineageView.ts
agent/extensions/pam/src/ui/manifestView.ts
agent/extensions/pam/src/ui/runWizard.ts
agent/extensions/pam/src/ui/actionRunner.ts
agent/extensions/pam/src/ui/completions.ts
agent/extensions/pam/src/ui/renderers.ts
```

Use Pi-supported components:

- `ctx.ui.custom()`
- `SelectList`
- `SettingsList`
- `Text`
- `Box`
- `Container`
- `Markdown`
- `DynamicBorder`
- `BorderedLoader`

Do not use unsupported UI primitives.

---

## 6.2 Universal inspect view

Command:

```text
/pam inspect <ref>
```

Behavior:

1. Parse ref.
2. Call `inspectPamObject()`.
3. In interactive mode, open a modal/object inspector with `ctx.ui.custom()`.
4. Also emit a compact transcript message with `customType: "pam-object-projection"` after inspection or action completion.
5. In non-interactive/no-UI modes, emit the transcript/custom message only.
6. Let users navigate relations/actions in the modal inspector.

Default output mode is `both` in interactive mode and `message` otherwise. Add flags later if useful:

```text
/pam inspect run:abc --message
/pam inspect run:abc --modal
/pam inspect run:abc --both
```

Layout:

```text
[PAM] Run run-abc
failed · 3 tasks · 1 blocked

Summary
  implement-with-review failed because reviewer output was invalid.

Relations
  Tasks
    task:task-1 planner ✓
    task:task-2 implementer ✓
    task:task-3 reviewer ✗
  Invocations
    invocation:inv-1 ...
  Manifests
    manifest:inv-3

Timeline
  12:01 task enqueued
  12:02 invocation started
  12:03 policy allowed
  12:05 output_invalid

Actions
  [enter] inspect selected relation/action
  [a] audit
  [t] timeline
  [l] lineage
  [g] topology
  [esc] close
```

Keyboard:

- up/down: move selection
- enter: activate selected relation/action
- tab: cycle sections
- `a`: actions section
- `r`: relations section
- `t`: timeline
- `l`: lineage
- `g`: topology if available
- esc: close

---

## 6.3 Object shell

`/pam` opens an attention-first object shell implemented as a temporary modal command palette, not a permanent replacement for Pi's editor/transcript.

MVP behavior is a single attention-first palette that lists attention items first, then recent/searchable objects, and hands the selected object to the universal inspector while preserving transcript output. This is accepted for the validation pass because the canonical subcommands already cover the planned tabs:

```text
Attention -> /pam and /pam attention
Recent    -> /pam and /pam browse
Browse    -> /pam browse <type>
Search    -> /pam search [query]
Actions   -> /pam inspect <ref> actions section
```

A later refinement can add visible in-modal tabs when it improves discoverability, but it must keep the palette lightweight and attention-first.

Browse types:

```text
Runs
Agents
Revisions
Policies
Manifests
Artifacts
Flow graphs
```

The shell should preserve the current focused object while it is open. Actions are contextual. Closing the shell should not lose important inspection results; durable results should also appear as compact transcript messages where appropriate.

---

## 6.4 Search view

Command:

```text
/pam search
/pam search <query>
```

Search dimensions:

- object ID
- title/status
- agent id
- run id
- task id
- invocation id
- policy id
- revision id
- artifact path
- event type
- structured output failure kind
- tool name
- source path

Examples:

```text
failed agent:reviewer
policy:read-only blocked
output_invalid
file:src/foo.ts
revision:agent-rev-...
tool:bash
```

MVP can be substring search across projections and events.

---

# 7. Commands

## 7.1 New canonical commands

Expose through `src/registerUi.ts` using Pi's documented command model: register one canonical `pam` slash command and parse subcommands from its argument string. Keep optional single-token shortcuts such as `pam:status` where useful. Do not rely on undocumented multi-word command registration.

```text
/pam
/pam browse [type]
/pam inspect <ref>
/pam attention
/pam search [query]
/pam run [agentId]
/pam monitor [runId]
/pam topology <ref>
/pam timeline <ref>
/pam lineage <ref>
/pam manifest <manifestId>
/pam replay <manifestId>
/pam diff <refA> <refB>
/pam explain-policy <ref>
```

These are user-facing command forms. Internally they are subcommands of `registerCommand("pam", ...)`, not separately registered commands with spaces in their names.

## 7.2 Compatibility commands

Keep existing commands:

```text
/pam status
/pam queue
/pam run --run id
/pam dispatch
/pam artifact
/pam schema
/pam dashboard
/pam audit
/pam annotate
/pam session-find
/pam improve
/pam protocol
/pam think
```

But internally route where possible to the object shell/projection services.

Example:

- `/pam status` becomes a compact attention/status projection.
- `/pam run --run id` should redirect to `/pam inspect run:<id>` or run projection.
- `/pam dashboard` toggles widget.

---

# 8. Action derivation and execution

## 8.1 Action derivation service

Create:

```text
agent/extensions/pam/src/services/actions.ts
```

Export:

```ts
export async function deriveActionsForObject(
  ctx: ServiceContext,
  ref: PamObjectRef
): Promise<PamObjectAction[]>;

export async function executePamObjectAction(
  ctx: ServiceContext,
  action: PamObjectAction,
  options?: Record<string, unknown>
): Promise<PamObjectProjection | { ok: true; message: string; ref?: PamObjectRef }>;
```

Add to `services/index.ts`.

## 8.2 Action execution mapping

| Action | Service |
|---|---|
| inspect | `inspectPamObject()` |
| approve | `approveAgentRevisionService()` |
| audit run | `auditRunService()` |
| audit session | `auditSessionService()` |
| explain-policy | policy trace projection |
| open-manifest | inspect manifest ref |
| replay | replay service, if enabled |
| retry/rerun | rerun service, if replayable |
| acknowledge | update attention item status |
| resolve-attention | update attention item status |
| open-session | session-path projection/action result |
| diff | diff projection service |

## 8.3 Risk handling

Keep action derivation and service execution pure. UI confirmation belongs in `src/ui/actionRunner.ts`, because it needs the Pi command/UI context rather than only `ServiceContext`.

If action has:

```ts
requiresConfirmation: true
```

use `ctx.ui.confirm(title, body)` before calling the service-layer executor.

Risk display:

- safe: no prompt unless destructive
- review: confirm
- dangerous: confirm with explicit warning

Approval and replay should be at least `review`.

## 8.4 Session actions

Add session-related action kinds, but enable only the safe MVP action initially:

```ts
| "open-session"
| "switch-session"
| "fork-session"
| "new-session-from-invocation"
```

MVP behavior:

| Action | Risk | MVP |
|---|---:|---|
| `open-session` / show session path | safe | yes |
| set editor with `pi --session <path>` hint | safe | yes |
| `switch-session` using `ctx.switchSession(sessionPath)` | review | later |
| `fork-session` using `ctx.fork(entryId)` | review/dangerous | later |
| create handoff from invocation output | review | yes-ish |

Enable session actions only when `AgentSessionRef.interactable === true` and `sessionPath` exists. Do not promise true fork until PAM records Pi session entry IDs; current `target=fork` remains deferred.

---

# 9. Manifest replay and rerun

## 9.1 Add replay input snapshots

In `createInvocationManifest()`:

File:

```text
agent/extensions/pam/src/core/runtime/manifest.ts
```

Persist replay input for typed invocations:

```ts
replayInputRef?: {
  path: string;
  sha256: string;
  redactionPolicy: "PAM-REPLAY-INPUT-0";
}
```

Path:

```text
~/.pi/agent/pam/invocations/replay-inputs/<invocationId>.json
```

Content:

```json
{
  "schemaVersion": "1.0.0",
  "artifactType": "pamReplayInput",
  "invocationId": "...",
  "agent": "...",
  "input": {},
  "context": "...",
  "artifacts": [],
  "policy": "...",
  "model": "...",
  "createdAt": "..."
}
```

Set mode `0600`.

Old manifests without this field are not replayable.

## 9.2 Replay action

Command:

```text
/pam replay <manifestId>
```

Behavior:

1. Load manifest.
2. Verify manifest hash if possible.
3. Load replay input snapshot.
4. Show replay summary.
5. Confirm.
6. Run same agent/input/policy/model.
7. Record relation:

```ts
newManifest replayed-from oldManifest
newRun rerun-of oldRun
```

If user changes policy/model/input, relation reason should record override.

---

# 10. Policy explanation

## 10.1 Projection

Create policy trace projection:

```ts
export interface PolicyDecisionTrace {
  ref: PamObjectRef;
  invocationId?: string;
  taskId?: string;
  runId?: string;
  policyId: string;
  declared: unknown;
  enforcedTools: unknown;
  runtimeGuards: unknown[];
  matchedRule?: string;
  decision?: "allow" | "block" | "warn";
  reason?: string;
  manifestRef?: PamObjectRef;
}
```

## 10.2 Command

```text
/pam explain-policy <ref>
```

Accepted refs:

- run
- task
- invocation
- manifest
- policy

For invocation/manifest:

- show manifest policy snapshot
- show available tools
- show runtime guard rules
- show matching policy decisions from events/gate decisions

For run:

- aggregate child invocation policies and decisions

---

# 11. Topology, timeline, lineage

## 11.1 Topology

Command:

```text
/pam topology <run|flowGraph|invocation>
```

View should prefer tree rendering over logs.

For flow graphs:

```text
flowGraph flow-graph-abc failed

root
├─ planner ✓
├─ implementer ✓
└─ reviewer ✗ output_invalid
```

For run without graph:

- infer topology from parent invocation IDs and tasks.

## 11.2 Timeline

Command:

```text
/pam timeline <ref>
```

Timeline is chronological and reconstructive.

Example:

```text
12:00 run created
12:01 task queued task-1
12:01 invocation created inv-1
12:01 manifest created manifest:inv-1
12:02 policy allowed read-only
12:04 structured output invalid
12:04 invocation failed
```

## 11.3 Lineage

Command:

```text
/pam lineage <ref>
```

Lineage uses `PamRelationEdge`.

Show generic relation graph:

```text
run:def
└─ rerun-of run:abc
   └─ contains invocation:inv-old
      └─ produced manifest:inv-old
```

---

# 12. Tool/message rendering

## 12.1 Fix existing custom renderer

Current `registerMessageRenderer("pam-status-snapshot")` must not return a raw string. It should return a documented Pi TUI `Component` implementation. Prefer built-in `Box + Text` when the runtime package is available; package-local component-shaped objects are also allowed when they implement the documented `render(width): string[]`, `invalidate()`, and optional `handleInput()` interface and keep every line within width.

File:

```text
agent/extensions/pam/src/registerUi.ts
```

Use the documented component contract; avoid raw strings.

## 12.2 Add PAM object message renderer

Custom type:

```text
pam-object-projection
```

Renderer:

- collapsed: title, status, summary
- expanded: sections + relations + actions

Use:

```ts
pi.registerMessageRenderer("pam-object-projection", ...)
```

## 12.3 Tool renderers

Add compact renderers to:

```text
src/registerCoreTools.ts
src/registerOpsTools.ts
src/registerUi.ts feedback command branches
```

Priority tools:

- `pam_run_typed`
- `pam_run_composite`
- `pam_call_agent`
- `pam_registry`
- `pam_status`
- `pam_run_show`
- `pam_create_agent`
- `pam_edit_agent`
- `pam_approve_agent_revision`
- `pam_audit`
- `pam_artifact`
- `pam_schema_validate`

Collapsed output must show:

- status
- run/task/invocation IDs
- manifest ID if present
- failure kind if present

Expanded output shows JSON/Markdown details.

---

# 13. Autocomplete

Implement in `src/ui/completions.ts`.

Use two Pi-supported completion paths:

1. `registerCommand("pam", { getArgumentCompletions })` for fast synchronous completions from an in-memory cache while parsing the whole `/pam ...` argument string.
2. `ctx.ui.addAutocompleteProvider()` for richer editor-level completion if subcommand-aware async suggestions are needed.

Complete refs/agents for these user-facing forms:

```text
/pam inspect <ref>
/pam run <agent>
/pam manifest <manifest>
/pam lineage <ref>
/pam topology <ref>
/pam timeline <ref>
/pam explain-policy <ref>
/pam replay <manifest>
```

Cache IDs on:

- `session_start`
- registry reload
- after run creation
- after revision creation/approval

Completion item format:

```ts
{
  value: "run:run-abc",
  label: "run:run-abc",
  description: "failed · implement-with-review · 3 tasks"
}
```

---

# 14. PAM skill and prompt resources

Ship model-facing PAM guidance as Pi resources instead of bloating the default system prompt or the UI code.

Add:

```text
agent/extensions/pam/resources/skills/pam-orchestration/SKILL.md
agent/extensions/pam/resources/prompts/pam-run.md
agent/extensions/pam/resources/prompts/pam-debug.md
agent/extensions/pam/resources/prompts/pam-design-agent.md
```

Expose them from the extension with Pi's documented `resources_discover` event:

```ts
pi.on("resources_discover", () => ({
  skillPaths: [join(extensionDir, "resources", "skills")],
  promptPaths: [join(extensionDir, "resources", "prompts")],
}));
```

The `pam-orchestration` skill should teach the model to:

- prefer `pam_run_typed` / typed flow APIs for typed agents;
- inspect agents, policies, and manifests before acting;
- use manifests for debugging/replay evidence;
- use `pam_status` / projections before dispatching;
- use durable feedback tools such as `feedback_record` when available;
- avoid inventing agent IDs;
- run `pam_reload_registry` before relying on new `.pi/pam` definitions;
- treat draft revisions as non-executable until approved.

---

