# PAM User Manual

PAM (Persistent Agent Mesh) is Pi’s durable orchestration layer for typed agents, composite flows, long-running loops, and replayable/debuggable agent work. Use PAM when you want to:

- run a typed agent with schema-validated input and output;
- inspect what happened in a run, task, invocation, or durable program;
- debug failures using manifests, topology, timeline, lineage, and policy traces;
- audit a session or run;
- approve draft agent revisions before they become executable;
- replay eligible invocations from recorded manifest input snapshots.

PAM is not a separate chat transcript system. It records durable orchestration metadata, events, object refs, manifests, runtime control events, artifacts, and session bindings around normal Pi activity.

---

## Quick start

```text
/pam status                 # health and counts
/pam attention              # what needs action
/pam browse run             # list runs
/pam inspect run:<id>       # inspect any object by ref
/pam timeline run:<id>      # chronological event view
/pam topology run:<id>      # tree/graph view
/pam lineage manifest:<id>  # relation graph
/pam policy explain i:<id> # policy/tool-surface evidence
/pam run <agent-id>         # guided typed-agent run
/pam run program <id>       # run a durable PAM program
/pam registry reload        # reload typed agents/prompts/policies/programs
/pam latest run             # open the latest run
/pam failures               # recent failed/blocked/output-invalid objects
/pam inbox                  # unread PAM agent messages
/pam interrupt run:<id>     # request interruption of background work
/pam resume run:<id> msg    # follow up to a stored agent session
/pam doctor                 # check extension/store/registry health
/pam fb note <text>         # record PAM feedback/improvement note
```

Agents and tools can use the typed tools directly, especially `pam_status`, `pam_registry`, `pam_run_typed`, `pam_call_agent`, `pam_run_show`, and `pam_audit`.

---

## Core object model

PAM’s UI is object-centric. Most commands either list objects, inspect one object, or traverse relations between objects.

| Object | What it represents | Common refs |
|---|---|---|
| Run | A PAM run containing tasks, invocations, gate decisions, artifacts, and status. | `run:<id>`, `r:<id>` |
| Task | A queued/running/completed unit in a run, usually targeting an agent. | `task:<id>`, `t:<id>` |
| Invocation | A concrete call to a typed/durable agent, with session, manifest, usage, output, and error metadata. | `invocation:<id>`, `i:<id>` |
| Manifest | Execution witness for an invocation: rendered prompts, input hash, policy/tool/model config, revision hash, and optional replay input. Current manifest IDs are invocation IDs. | `manifest:<invocation-id>`, `m:<id>` |
| Agent | Durable or typed agent definition/record. | `agent:<id>`, `a:<id>` |
| Revision | A typed agent revision. Draft revisions must be approved before execution. | `revision:<id>`, `rev:<id>` |
| Policy | Built-in or registry policy controlling tools, filesystem declarations, and limits. | `policy:<id>`, `p:<id>` |
| Artifact | Linked output/input file metadata or bounded excerpt surface. | `artifact:<id>`, `art:<id>` |
| Flow graph | Graph snapshot for composite/flow execution. | `flowGraph:<id>`, `fg:<id>` |
| Attention item | Derived/persisted operational issue: failed run, policy block, draft approval, stale work, invalid output, etc. | `attentionItem:<id>`, `attn:<id>` |

### Durable runtime objects

Long-running standard behaviors and low-level durable programs also project as PAM objects:

| Object | Meaning | Refs |
|---|---|---|
| ProgramRun | Durable program execution, such as Ralph-like loop or RLM workspace. | `programRun:<id>`, `pr:<id>` |
| NodeRun | Step/node execution inside a ProgramRun. | `nodeRun:<id>`, `nr:<id>` |
| Checkpoint | Durable safe-boundary state snapshot. | `checkpoint:<id>`, `cp:<id>` |
| Budget ledger | Budget allocation/usage state. | `budgetLedger:<id>`, `budget:<id>` |
| Context handle | Durable handle for context operations. | `contextHandle:<id>`, `ch:<id>` |
| Observation | Durable observation envelope and model-visible summary refs. | `observation:<id>`, `obs:<id>` |
| Agent session binding | Recorded session choice/path metadata. | `agentSessionBinding:<id>`, `asb:<id>` |

Compatibility aliases also exist for `loopRun:<id>`/`lr:<id>` and `recursiveWorkspace:<id>`/`rw:<id>`, which project to ProgramRun-style views.

---

## Object refs

Use refs anywhere a `/pam` command asks for `<ref>`.

```text
/pam inspect run:run-abc
/pam inspect r:run-abc
/pam inspect invocation:inv-123
/pam inspect i:inv-123
/pam inspect manifest:inv-123
/pam inspect programRun:example-rlm-program
/pam timeline obs:obs-42
```

Refs must have `type:id` form. A bare ID is only accepted by a few convenience commands, such as `/pam manifest <id>` and `/pam monitor <run-id>`.

---

## Main `/pam` commands

PAM registers a single `/pam` command namespace and parses subcommands from the rest of the line. Some `pam:*` shortcuts exist for compatibility and fast autocomplete, but the canonical user form is `/pam ...`. Feedback/self-improvement workflows are grouped under `/pam fb ...` (also exposed as selected `/pam:fb:*` shortcuts); older `/pam annotate`, `/pam improve`, `/pam protocol`, `/pam session-find`, and `/pam think` forms remain supported aliases.

| Command | Use | Typical output |
|---|---|---|
| `/pam` | Opens an attention-first object palette in interactive Pi. Without UI, lists attention or recent objects. | selectable object list |
| `/pam status` | Shows counts, queue/run state, attention summary, and emits a compact status snapshot. | `PAM status: agents=… runs=… queued=…` |
| `/pam attention` | Lists actionable issues, or opens a picker. | `severity/status attentionItem:<id> title` |
| `/pam browse [type]` | Browse objects of a type. Type is required in current implementation. | list of `ref · title · status` |
| `/pam search [query]` | Substring search across projections and recent events. Empty query lists recent inspectable objects. | matching projections |
| `/pam inspect <ref>` | Universal inspector: overview, relations, timeline, actions, sections. | modal + `pam-object-projection` summary |
| `/pam run [agent]` | Guided typed-agent runner. Selects/generates input, validates schema, runs, then opens resulting run. | run/invocation status |
| `/pam run program <id|--path path>` | Guided program runner for standard programs, Flow IR, or explicitly trusted local TypeScript. | programRun inspector |
| `/pam monitor [run]` | Opens current/latest run or a specified run/invocation projection. Not true background monitoring. | object inspector |
| `/pam topology <ref>` | Tree/graph view for run, invocation, flow graph, ProgramRun, or NodeRun. | topology tree with status marks |
| `/pam timeline <ref>` | Chronological event timeline for an object. | timestamped events |
| `/pam lineage <ref>` | Relation graph around an object. | nodes and relation edges |
| `/pam manifest <id>` | Inspect an invocation manifest. Accepts `manifest:<id>` or raw manifest/invocation ID. | manifest projection |
| `/pam replay <manifest>` | Replay a manifest if it has replay input and is not deferred. | confirmation, then new run projection |
| `/pam diff <refA> <refB>` | Diff supported object pairs. Current support: manifest↔manifest and revision↔revision. | compact field diff |
| `/pam policy explain <ref>` | Show declared policy, enforced tools, guards, gate decisions, and manifest policy snapshots. Legacy alias: `/pam explain-policy <ref>`. | policy trace view |
| `/pam registry reload|agents|programs|prompts|policies|show|approve ...` | Reload and browse typed PAM definitions/programs, or approve reviewed agent revisions. | registry counts/list/detail |
| `/pam fb note|decision|annotate|find-session|think|protocol ...` | Record PAM feedback, improvement notes, decisions, annotations, protocol notes, and session evidence. | durable feedback records/search results |
| `/pam artifact link|excerpt ...` | Link artifact metadata or read a safe bounded excerpt. | artifact id or excerpt |
| `/pam audit ...` | Generate/inspect audit artifacts. Supports `session`, `run`, `gates`, `report`, `live`. | artifact path or audit summary |
| `/pam latest [run|invocation|manifest]` | Open the latest object of a common type. Defaults to latest run. | inspector or manifest view |
| `/pam failures` | List recent failed, blocked, cancelled, or output-invalid objects; select to inspect in UI. | failure list/inspector |
| `/pam inbox [read <id>|ack <id>]` | List unread/unacked PAM messages, read a message, or acknowledge it. | message list/body/status |
| `/pam interrupt <ref> [--mode soft|hard]` | Request soft/hard interruption for background work by run/invocation/background id. | interrupt result summary |
| `/pam resume <ref> <message...>` | Send a follow-up to a stored normal Pi session for invocation, agentSessionBinding, or terminal ProgramRun refs; active steering remains deferred. | resumed invocation result |
| `/pam doctor` | Check store access, registry counts, completion cache, backend env, and session log availability. | diagnostic summary |

### Browse types

```text
run task invocation manifest agent revision policy program artifact flowGraph attentionItem
programRun nodeRun checkpoint budgetLedger contextHandle observation agentSessionBinding loopRun recursiveWorkspace
```

### Detailed command reference

Use `/pam help [command]` for command-specific help. Examples: `/pam help fb note`, `/pam help registry reload`, `/pam help audit gates`, `/pam help artifact excerpt`, `/pam help inbox read`, and `/pam help refs`.

#### Registry commands

| Canonical | Aliases | Main flags/args |
|---|---|---|
| `/pam registry reload` | `/pam reg reload`, `/pam:reg:reload` | `--cwd`, `--project-root`, `--global-root` |
| `/pam registry agents [query]` | `/pam agents`, `/pam:agents` | optional query |
| `/pam registry programs [query]` | `/pam program list` | optional query |
| `/pam registry show agent <id>` | `/pam agent <id>` | typed agent id |
| `/pam registry show program <id>` | `/pam program <id>` | program id |
| `/pam registry show prompt <id>` | — | prompt id |
| `/pam registry show policy <id>` | `/pam policy list` for browsing | policy id |
| `/pam registry prompts [query]` | `/pam prompts`, `/pam:prompts` | optional query |
| `/pam registry policies [query]` | `/pam policies`, `/pam policy list`, `/pam:policies` | optional query |
| `/pam registry approve <revision-id>` | `/pam approve <revision-id>`, `/pam:approve` | revision id; UI may confirm |

#### Feedback/self-improvement commands

Canonical feedback commands live under `/pam fb ...`. Legacy `/pam improve ...`, `/pam annotate`, `/pam protocol ...`, `/pam session-find`, and `/pam think` remain supported aliases. These surfaces are backed by the generic Improvement Kit store; PAM keeps compatibility command names while generic feedback records, bounded session-search records, learning candidates, and learning proposals live outside PAM MeshStore runtime state.

PAM MeshStore no longer contains `annotations`, `learningCandidates`, or `learningProposals`; use `/pam fb list`, generic `/fb list --domain pam`, and Improvement Kit proposal commands to inspect records. `PAM_FEEDBACK_LEGACY_MIRROR=1` is limited to old feedback JSONL compatibility paths where still present and does not recreate MeshStore mirrors. No improvement proposal mutates prompts, skills, schemas, gates, runbooks, or source files before explicit operator approval/action.

| Canonical | Aliases | Main flags/args |
|---|---|---|
| `/pam fb note <text...>` | `/pam improve note`, `/pam:fb:note` | `--note`, `--topic`, `--evidence`, `--session` |
| `/pam fb decision` | `/pam improve decision`, `/pam:fb:decision` | `--topic`, `--decision`, `--reason`, `--evidence`, `--session` |
| `/pam fb list` | `/pam improve list`, `/pam:fb:list` | `--n`, `--topic` |
| `/pam fb annotate` | `/pam annotate`, `/pam:annotate`, `/pam:fb:annotate` | trailing note or `--note`; `--labels`, `--severity`, `--classification`, `--run`, `--task`, `--agent`, `--artifacts`, `--session` |
| `/pam fb protocol <topic> <notes...>` | `/pam protocol [discuss]`, `/pam:protocol`, `/pam:fb:protocol` | `--topic`, `--notes`, `--evidence`, `--session` |
| `/pam fb iteration` | `/pam protocol iteration`, `/pam:fb:iteration` | `--worker`, `--validator`, `--reason` |
| `/pam fb oracle` | `/pam protocol oracle`, `/pam:fb:oracle` | `--kind`, `--question`, `--evidence` |
| `/pam fb parallel` | `/pam protocol parallel`, `/pam:fb:parallel` | `--plan-id`, `--items` |
| `/pam fb find-session <query...>` | `/pam session-find`, `/pam:session-find`, `/pam:fb:find` | `--query`, `--root`, `--since`, `--limit`, `--record` |
| `/pam fb think <freeform>` | `/pam think`, `/pam:think`, `/pam:fb:think` | freeform feedback/request |

#### Audit, artifact, schema, and lifecycle commands

| Canonical | Aliases | Main flags/args |
|---|---|---|
| `/pam audit session` | `/pam:audit session` | `--session`, `--out-dir` |
| `/pam audit run` | `/pam:audit run` | `--run`, `--out-dir` |
| `/pam audit gates` | `/pam:audit gates` | `--artifact` |
| `/pam audit report` | `/pam:audit report` | `--out-dir` |
| `/pam audit live` | `/pam run live <id>` | `--run` |
| `/pam artifact link` | `/pam:artifact` | `--path`, `--id`, `--type`, `--mime` |
| `/pam artifact excerpt` | `/pam:artifact:excerpt` | `--path` or `--id`, `--max-bytes`, `--sha256` |
| `/pam schema validate` | `/pam:schema` | `--schema`, `--artifact`, `--definition` |
| `/pam latest [run|invocation|manifest]` | `/pam:latest` | optional type |
| `/pam failures` | `/pam:failures` | none |
| `/pam inbox [read|ack]` | `/pam:inbox` | message id for read/ack |
| `/pam interrupt <ref>` | `/pam:interrupt` | `--mode soft|hard`, `--reason` |
| `/pam resume <ref> <message...>` | `/pam:resume` | `--timeout-ms`; active steering remains deferred |
| `/pam doctor` | `/pam:doctor` | none |

### Status example

```text
/pam status
```

Expected shape:

```text
PAM status: agents=4 runs=12 queued=0 running=1
PAM Attention: 2 open
run:run-abc failed
revision:agent-rev-123 draft approval required
```

### Inspect example

```text
/pam inspect invocation:inv-123
```

Expected shape:

```text
invocation:inv-123  Invocation inv-123
failed · repo-reviewer · error
structured output invalid: missing pam_final_output

Relations:
  produced → manifest:inv-123
  governed-by → policy:read-only

Timeline:
  2026-05-16T12:01:00Z info invocation started
  2026-05-16T12:01:01Z info manifest created
  2026-05-16T12:02:30Z error structured output invalid

Actions:
  ✓ Open manifest
  ✓ Explain policy
  × Retry (Replay input is not available)
  × Show session path (No interactable session path recorded)
```

### Topology example

```text
/pam topology run:run-abc
```

Expected shape:

```text
Topology · Run run-abc
run:run-abc · failed

Topology tree:
  run run-abc [failed]
  ✓ task:task-plan planner [succeeded]
    ✓ invocation:inv-plan planner [succeeded]
  ! task:task-review reviewer [failed]
    ! invocation:inv-review reviewer [failed]

Legend: ! failed/blocked · ~ active/review · ✓ completed/normal
```

### Timeline example

```text
/pam timeline manifest:inv-review
```

Expected shape:

```text
PAM Timeline · manifest:inv-review
5 event(s)

  · 2026-05-16T12:01:01Z manifest created (manifest:inv-review, invocation:inv-review, run:run-abc)
  · 2026-05-16T12:01:01Z policy gate allow: read-only
  ! 2026-05-16T12:02:30Z structured output invalid
```

### Lineage example

```text
/pam lineage manifest:inv-new
```

Expected shape:

```text
PAM Lineage · manifest:inv-new
4 node(s), 3 edge(s)

Nodes:
  ✓ manifest:inv-new Manifest inv-new [replayable]
  ✓ manifest:inv-old Manifest inv-old [replayable]
  ✓ run:run-new Run run-new [succeeded]
  ! run:run-old Run run-old [failed]

Edges:
  ✓ manifest:inv-new -replayed-from-> manifest:inv-old
  ✓ run:run-new -rerun-of-> run:run-old
```

---

## Common workflows

### 1. Check PAM health/status

```text
/pam status
```

For agents/tools:

```json
pam_status({ "includeEvents": true })
```

Use this before dispatching work if you need to know whether there are running jobs, queued tasks, or attention items.

### 2. Find what needs attention

```text
/pam attention
```

If the answer is clear:

```text
PAM attention is clear.
```

If not, pick an item in the UI or inspect it directly:

```text
/pam inspect attn:attn-run-failed-run-abc
```

Attention commonly points to affected refs in its relations, such as a failed run, blocked policy, draft revision, or invalid invocation.

### 3. Inspect a failed run

```text
/pam browse run failed
/pam inspect run:run-abc
/pam topology run:run-abc
/pam timeline run:run-abc
/pam audit run --run run-abc
```

Look for:

- failed/blocked tasks;
- invocation errors or `output_invalid`;
- an associated manifest;
- policy gate decisions;
- replay eligibility actions.

### 4. Follow run → task → invocation → manifest

Start at the run:

```text
/pam inspect r:run-abc
```

In the inspector, select related `task:<id>` or `invocation:<id>`. Or use explicit commands:

```text
/pam inspect task:task-review
/pam inspect invocation:inv-review
/pam manifest inv-review
```

The manifest is the main evidence surface for a model-backed typed invocation: rendered prompts, policy/tool surface, model config, hashes, and replay status.

### 5. View topology, timeline, and lineage

```text
/pam topology run:run-abc
/pam timeline run:run-abc
/pam lineage run:run-abc
```

Use topology to understand structure, timeline to reconstruct order, and lineage to understand semantic relations such as `rerun-of`, `replayed-from`, `derived-from`, and `approved-by`.

### 6. Explain a policy block

```text
/pam policy explain invocation:inv-review
```

Expected sections:

```text
Declared policy:
  policyIds=["read-only"] ...
Enforced tools:
  mode=allowlist readOnly=true
  allowlist=read, grep, find, ls
Runtime guards:
  error filesystem-deny — write outside allowed root
Matched gate decisions:
  block/error read-only ...
Manifest policy snapshots:
  manifest:inv-review policy=read-only tools=read,grep,find,ls
```

Use this when an invocation says “Policy blocked” or when you need to prove which tools were actually exposed.

### 7. Run a typed agent

First ensure the typed registry is current when new definitions were added:

```json
pam_registry({ "action": "reload" })
```

Then run from Pi:

```text
/pam run repo-summarizer --input '{"task":"Summarize this repository","focus":"tests"}' --policy read-only
```

Or use the interactive wizard:

```text
/pam run repo-summarizer
```

For agents/tools, prefer:

```json
pam_run_typed({
  "agent": "repo-summarizer",
  "input": { "task": "Summarize this repository", "focus": "tests" },
  "policy": "read-only",
  "timeoutMs": 600000
})
```

Expected result shape:

```json
{
  "agent": "repo-summarizer",
  "status": "succeeded",
  "output": { "summary": "...", "importantFiles": ["..."], "uncertainties": [] },
  "invocationId": "inv-...",
  "runId": "run-...",
  "taskId": "task-..."
}
```

### 8. Inspect and replay a manifest

```text
/pam manifest inv-123
```

Check `Replay eligibility`. If replayable:

```text
/pam replay manifest:inv-123
```

Replay creates a new run/invocation and records lineage such as:

```text
manifest:new-inv -replayed-from-> manifest:inv-123
run:new-run -rerun-of-> run:old-run
```

Old manifests with only `inputHash` and no replay input snapshot are inspectable but not replayable.

### 9. Approve a draft revision

Find pending approvals:

```text
/pam attention
/pam browse revision draft
/pam inspect revision:agent-rev-123
```

Approve through the inspector action, or with the tool:

```json
pam_approve_agent_revision({ "revisionId": "agent-rev-123" })
```

Approval is a review-risk action and requires explicit confirmation in the UI action path.

### 10. Runtime lifecycle helpers

```text
/pam latest run
/pam failures
/pam inbox
/pam inbox read agent-message-123
/pam inbox ack agent-message-123
/pam interrupt run:run-abc --mode soft --reason superseded
/pam interrupt invocation:inv-123 --mode hard
/pam resume run:run-abc "Continue with the corrected input" --mode followUp
/pam doctor
```

`/pam interrupt` and `/pam resume` resolve background work from `run:<id>`, `invocation:<id>`, `background:<id>`, `bg:<id>`, or a bare background id.

### 11. Audit a session or run

From `/pam`:

```text
/pam audit session --session /path/to/session.jsonl --out-dir docs/artifacts
/pam audit run --run run-abc --out-dir docs/artifacts
/pam audit report --out-dir docs/artifacts
/pam audit live --run run-abc
```

With the tool:

```json
pam_audit({ "action": "run", "runId": "run-abc", "outDir": "docs/artifacts" })
```

Audit output is usually an artifact path plus details in the tool result.

---

## Manifests as evidence

Every invocation manifest is intended to answer: “What exactly did PAM ask the model/runtime to do?” A manifest can include:

- invocation/run/task/agent IDs;
- agent revision ID and definition hash;
- rendered system/task prompt snapshot refs and hashes;
- prompt fragment refs and hashes;
- available tools and enforced tool config;
- rendered policy config and policy hash;
- model provider/id/config;
- input hash;
- optional replay input snapshot ref.

Use manifests for debugging, auditing, policy explanation, and replay eligibility. Treat them as evidence/debugging surfaces, not as full private transcripts.

---

## Safety and limitations

- **Trusted code boundary:** Loading PAM TypeScript definitions is equivalent to running project code. Only load definitions from trusted `.pi/pam/**` or `~/.pi/agent/pam/**` locations.
- **Drafts do not execute:** Agent-created or edited definitions are draft revisions until explicitly approved.
- **Replay requires replay input:** Old manifests without `replayInputRef` are inspectable but not replayable.
- **Composite replay is deferred:** Composite replay input can be captured, but replay is disabled/deferred where composite definition rehydration is not implemented.
- **Resume is event/control-state only:** ProgramRun resume records durable control-state and checkpoint/frontier metadata. It does **not** reconstruct and continue a suspended JavaScript, Ralph, or RLM stack.
- **Cross-session stitching is deferred:** Session binding metadata is recorded and projected, but there is no full multi-session scanner/reconciler that stitches coordinator/worker/reviewer/tester sessions.
- **Some behavior APIs are trusted TypeScript callbacks:** Current standard Ralph/RLM behaviors are trusted callback APIs, not model-authored code execution surfaces.
- **Cancellation is best-effort:** PAM marks active durable records cancelled and prevents future child invocations where possible. It does not roll back file/tool side effects already completed by Pi.
- **Monitor is object-centric:** `/pam monitor` opens a run/invocation projection; it does not promise true background execution or live streaming.

---

## Troubleshooting

| Symptom | Meaning | What to do |
|---|---|---|
| `Unknown ref` or usage error | Ref string did not parse as `type:id`, or the type alias is unsupported. | Use refs like `run:<id>`, `i:<id>`, `manifest:<id>`. Check `/pam browse <type>`. |
| `Unknown run/task/invocation/...` | The ref parsed, but no matching object exists in current PAM state/event projections. | Browse/search first; check active vs all branch if available with `--branch all`; ensure the right PAM store/session is active. |
| `No manifest recorded` | Invocation exists but no manifest file/ref is available. | Inspect the invocation and run timeline; older or non-typed paths may lack manifests. |
| `Replay disabled` / `Manifest has no replay input snapshot` | Manifest is evidence-only. | Inspect it, but rerun manually or create a new typed run. Newer typed invocations should record replay input when supported. |
| `Composite input replay is captured but deferred...` | Composite replay was recorded but intentionally disabled. | Inspect manifest/topology and rerun the composite manually with `/pam run` or `pam_run_typed`. |
| `Policy blocked` | A policy/gate prevented a tool, filesystem operation, or invocation. | Run `/pam policy explain <ref>` and inspect matched gate decisions and enforced tools. |
| `No interactable session path` | PAM has no safe session path for open-session actions. | Inspect session binding metadata. True switch/fork actions are deferred unless a concrete interactable path is recorded. |
| `PAM attention is clear` | No open attention items are currently derived. | Use `/pam status`, `/pam browse run`, or `/pam search <query>` for normal exploration. |
| `Action requires interactive confirmation` | A review/dangerous action was requested without UI confirmation support. | Run the command interactively in Pi, or use the explicit tool with operator approval where appropriate. |

---

## Tool reference

Use tools when an agent/model or developer needs programmatic access rather than slash-command UI.

| Tool | Purpose | Important inputs | Notes |
|---|---|---|---|
| `pam_status` | Return PAM status, queue, run counts, optional recent events. | `includeEvents?: boolean` | First check before dispatch/debug. |
| `pam_run_typed` | Run a typed or composite PAM agent with schema-validated input/output. | `agent`, `input`, optional `policy`, `model`, `timeoutMs`, `mode`, `context`, `artifacts` | Preferred typed subagent path. Model-backed agents must finish with `pam_final_output`. |
| `pam_call_agent` | Call a durable PAM agent through normal Pi sessions and return final response. | agent/target parameters, prompt/input, timeout/session options | Records invocation/session/call-graph metadata. `target=fork` and enqueue-style flows remain deferred. |
| `pam_run_show` | Show a run projection by ID. | `runId`, `live?: boolean` | Good for agents summarizing run status. |
| `pam_registry` | Reload/list/show/validate typed agents, prompts, and policies. | `action`, optional `id`, `sourcePath`, roots | Use `action:"reload"` after adding `.pi/pam` definitions. |
| `pam_create_agent` | Create a draft typed TypeScript agent revision. | agent metadata/source/schema fields | Draft only; not executable until approved. |
| `pam_edit_agent` | Create a draft revision for an existing typed agent. | `agentId`, edit/source fields | Produces a new revision record. |
| `pam_approve_agent_revision` | Approve and activate a draft revision. | `revisionId` | Review-risk operation. |
| `pam_audit` | Generate session/run/report audit artifacts or tail durable events. | `action: "session"|"run"|"report"|"tail"`, `sessionPath`, `runId`, `outDir`, `n` | Returns artifact path or event list. |
| `pam_artifact` | Link artifact metadata or read bounded excerpts. | `action: "link"|"excerpt"`, `path`, `artifactId`, `maxBytes`, `verifySha256` | Prefer refs/metadata over pasting sensitive contents. |
| `pam_schema_validate` | Validate PAM JSON schemas/artifacts and orchestration documents. | `schemaPath`, `artifactPath`, `definition` | Use before handoff/audit where structured artifacts matter. |

Related useful tools include `pam_reload_registry`, `pam_list_agents`, `pam_show_agent`, `pam_list_policies`, `pam_show_policy`, `pam_run_composite`, `pam_queue`, `pam_dispatch_task`, `pam_session_search`, and `pam_session_excerpt`.

---

## Practical operating advice for agents

1. Do not invent agent IDs. Use `pam_registry({"action":"list-agents"})` or `/pam browse agent`.
2. Reload the registry after new local `.pi/pam` definitions are created.
3. Inspect policies/manifests before claiming why a run failed.
4. Prefer `pam_run_typed` for typed subagent calls and structured results.
5. Use `/pam inspect`, `/pam timeline`, `/pam topology`, and `/pam lineage` to build evidence before summarizing.
6. Treat draft revisions as non-executable until approved.
7. If replay is disabled, say why and use a manual rerun path instead of implying deterministic continuation.
