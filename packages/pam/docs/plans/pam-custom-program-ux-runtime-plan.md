## 0. Final decisions

- Use **program** as the first-class durable orchestration artifact.
- Do **not** introduce a separate first-class “workflow” concept.
- Canonical execution command:

```text
/pam run program <program-id|path>
```

- Canonical discovery commands:

```text
/pam registry programs
/pam registry show program <id>
/pam browse program
```

- Generic monitor:

```text
/pam monitor [ref]
```

including:

```text
/pam monitor programRun:<id>
```

- Resume conversation:

```text
/pam resume <ref> <message>
```

- Defer active steering.
- Support **explicit trusted TypeScript program execution**.
- Build reusable UI primitives so this can power an ergonomic future command/action modal:

```text
/pam action
```

---

# 1. Proposed UX/API design

## 1.1 Program commands

Canonical:

```text
/pam run program <program-id>
/pam run program --path .pi/pam/programs/foo.ts
/pam run program --path .pi/pam/programs/foo.flow.json
```

Aliases:

```text
/pam program run <id-or-path>
```

Discovery:

```text
/pam registry programs
/pam registry show program <id>
/pam browse program
/pam open program:<id>
```

Inspection/runtime:

```text
/pam open programRun:<id>
/pam inspect programRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam monitor programRun:<id>
```

## 1.2 Program source locations

Canonical userspace location:

```text
.pi/pam/programs/
```

Supported file types:

```text
.pi/pam/programs/*.ts
.pi/pam/programs/*.flow.json
.pi/pam/programs/*.flow.yaml
.pi/pam/programs/*.flow.yml
```

Global equivalent:

```text
~/.pi/agent/pam/programs/
```

No `.pi/pam/workflows/` for now.

## 1.3 Program kinds

```ts
type ProgramKind =
  | "standard-behavior"
  | "flow-ir"
  | "trusted-typescript";
```

Examples:

```text
std.ralph.loop              standard-behavior
std.rlm.workspace           standard-behavior
project.review-loop         trusted-typescript
project.map-reduce.flow     flow-ir
```

## 1.4 Trusted TypeScript execution confirmation

Before executing `.ts` programs, show:

```text
About to execute trusted local TypeScript program.

Program: project.review-loop
Path: .pi/pam/programs/review-loop.ts
Hash: sha256:...
Trust origin: project-local
Runtime: trusted-typescript
Policy: repo-edit

Loading this program is equivalent to running project code.

Continue?
```

Agent-created program files should require explicit approval before normal execution.

---

# 2. Program definition model

Create a first-class program registry record.

```ts
export interface PamProgramDefinition {
  id: string;
  description?: string;
  kind: "standard-behavior" | "flow-ir" | "trusted-typescript";

  sourcePath?: string;
  sourceHash?: string;
  trustOrigin:
    | "builtin"
    | "project-local"
    | "global-local"
    | "agent-created"
    | "imported";

  status: "available" | "draft" | "blocked" | "deprecated";

  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;

  defaultPolicy?: string;
  defaultModel?: string;

  labels?: string[];

  createdAt?: string;
  updatedAt?: string;
}
```

Show record should include recent runs:

```ts
export interface PamProgramSummary extends PamProgramDefinition {
  recentRuns: Array<{
    programRunId: string;
    status: string;
    startedAt: string;
    completedAt?: string;
  }>;
}
```

---

# 3. Runtime design

## 3.1 Program execution request

```ts
export interface RunProgramRequest {
  program?: string;
  path?: string;
  input?: unknown;
  policy?: string;
  model?: string;
  mode?: "normal" | "dry-run" | "shadow";
  timeoutMs?: number;
  context?: string;
  artifacts?: string[];
}
```

## 3.2 Program execution result

```ts
export interface RunProgramResult {
  status:
    | "succeeded"
    | "failed"
    | "blocked"
    | "cancelled"
    | "output_invalid"
    | "exhausted";

  programId: string;
  programRunId: string;
  runId?: string;
  output?: unknown;
  error?: string;
}
```

## 3.3 Execution backends

### `standard-behavior`

Dispatch to wrappers around:

```ts
runRalphLikeLoop
runRlmWorkspace
```

### `flow-ir`

Load/validate Flow IR and execute through:

```ts
executeFlowProgramIR()
```

### `trusted-typescript`

Load trusted local TS module.

Expected module format:

```ts
import { defineProgram, z } from "@pam/sdk";

export default defineProgram({
  id: "project.review-loop",
  description: "Runs implementation/review loop as a durable ProgramRun.",

  input: z.object({
    task: z.string(),
    maxIterations: z.number().default(3),
  }),

  output: z.object({
    status: z.string(),
    summary: z.string(),
  }),

  async run(ctx) {
    // durable program code
  },
});
```

---

# 4. Reusable UI/action design

## 4.1 Schema form abstraction

Create a reusable schema form renderer.

```ts
collectSchemaInput(ctx, {
  title,
  schema,
  initial,
  submitLabel,
  fallbackJson,
})
```

Used by:

- `/pam run <agent>`
- `/pam run program <program>`
- `/pam resume <ref>`
- future `/pam action`

Supported MVP:

- string
- long string / textarea
- number/integer
- boolean
- enum
- arrays
- nested objects
- optional fields
- defaults
- descriptions/help text

Fallback:

- JSON editor for complex schemas.

## 4.2 Ref picker

Generic picker now, specialized later.

```ts
pickPamRef(ctx, serviceCtx, {
  allowedTypes,
  query,
  title,
})
```

MVP:

- uses existing object search/projection system.

Later:

- `programRun`: active/recent first
- `invocation`: resumable/session-bound first
- `manifest`: replayable first
- `revision`: drafts first
- `program`: built-in/userspace grouping

## 4.3 Action runner modal

Add:

```text
/pam action
```

Initial actions:

- Run agent
- Run program
- Resume conversation
- Monitor object
- Inspect/open object
- Replay manifest
- Approve revision
- Explain policy
- Artifact excerpt

Action metadata shape:

```ts
export interface PamUiActionDefinition {
  id: string;
  label: string;
  description?: string;

  refTypes?: PamObjectType[];

  inputSchema?: JsonSchema;

  confirm?: boolean | {
    title: string;
    message: string;
    risk?: "safe" | "review" | "dangerous";
  };

  run(args: {
    ctx: unknown;
    serviceCtx: ServiceContext;
    ref?: PamObjectRef;
    input?: unknown;
  }): Promise<unknown>;
}
```

---

# 5. Resume design

Canonical:

```text
/pam resume <ref> <message>
```

Supported refs:

```text
invocation:<id>
agentSessionBinding:<id>
programRun:<id>
```

Semantics:

- `invocation:<id>`: use stored normal Pi session binding if safe.
- `agentSessionBinding:<id>`: resume bound session directly if safe.
- `programRun:<id>`:
  - find active/latest resumable child session binding
  - if one: resume it
  - if multiple: prompt user
  - if none: explain unavailable or offer linked fresh invocation later

Deferred:

```text
/pam steer ...
```

---

# 6. Generic monitor design

Canonical:

```text
/pam monitor
/pam monitor <ref>
```

Supported refs after implementation:

```text
run:<id>
invocation:<id>
programRun:<id>
agentSessionBinding:<id>
```

ProgramRun monitor should show:

- Program status
- Program ID
- Source path/hash
- Active node
- Active child invocation/session
- Current/last loop iteration
- Latest checkpoint
- Recent observations
- Recent outputs
- Recent durable events
- Actions:
  - open
  - topology
  - timeline
  - checkpoint
  - pause
  - cancel
  - resume conversation where available

MVP can refresh projections; no streaming required yet.

---

# 7. Files to create

## Program registry/runtime

### `src/programs/types.ts`

Program definition/request/result types.

### `src/programs/define.ts`

SDK helper:

```ts
defineProgram(...)
```

### `src/programs/loader.ts`

Loads:

- trusted TS programs
- Flow IR manifests
- built-in standard behavior definitions

### `src/programs/registry.ts`

Discovery/list/show API for programs.

### `src/programs/runner.ts`

Executes program definitions.

### `src/programs/standardPrograms.ts`

Registers wrappers for built-ins:

```text
std.ralph.loop
std.rlm.workspace
```

### `src/programs/index.ts`

Barrel export.

---

## Services

### `src/services/programs.ts`

Service-layer functions:

```ts
reloadProgramRegistryService
listProgramsService
showProgramService
runProgramService
```

### `src/services/resume.ts`

Slash-command/service wrapper for resume conversation:

```ts
resumePamRefService
resolveResumableSessionForRef
```

---

## UI

### `src/ui/schemaForm.ts`

Reusable schema-driven form renderer.

### `src/ui/refPicker.ts`

Generic PAM object/ref picker.

### `src/ui/programWizard.ts`

Program run wizard using schema form.

### `src/ui/programMonitorView.ts`

ProgramRun-specific monitor projection/view.

### `src/ui/actionDefinitions.ts`

Reusable action metadata definitions.

### `src/ui/actionRunnerModal.ts`

Implementation of `/pam action`.

---

## Schemas/examples/docs

### `schemas/pam-program.schema.json`

Program manifest/schema validation.

### `examples/programs/review-loop.ts`

Trusted TS program example.

### `examples/programs/simple-flow.flow.json`

Flow IR program example.

### `docs/programs.md`

User-facing program docs.

### `docs/pam-command-ux.md`

Command/action modal and slash-command design docs.

---

# 8. Files to modify

## Command registration

### `src/registerUi.ts`

Modify to add:

```text
/pam run program ...
/pam run show ...
/pam registry programs
/pam registry show program ...
/pam monitor programRun:<id>
/pam resume <ref> <message>
/pam action
/pam program ... aliases
```

Also route:

```text
/pam open <ref>
```

as alias for inspect.

---

### `src/registerSupport.ts`

Update usage/help strings:

- add program run usage
- add resume usage
- add action usage
- add registry programs usage
- align all help text with newer command taxonomy

---

### `src/ui/completions.ts`

Add completions for:

```text
run program
registry programs
registry show program
monitor programRun:<id>
resume
action
program aliases
```

Add object type:

```text
program
```

---

## Object model/projections

### `src/core/objects/types.ts`

Add object type:

```ts
"program"
```

Add action kinds as needed:

```ts
"run-program"
"resume-ref"
"monitor-ref"
```

---

### `src/core/objects/ref.ts`

Parse/format:

```text
program:<id>
```

---

### `src/services/projections.ts`

Add projection for:

```text
program:<id>
```

Enhance ProgramRun projection for monitor-relevant sections if needed.

Add browse/search support for program objects.

---

### `src/ui/objectList.ts`

Add:

```ts
"program"
```

to object types.

---

### `src/ui/renderers.ts`

Add rendering support for program projections.

---

## SDK exports

### `src/sdk/index.ts`

Export:

```ts
defineProgram
```

Possibly export program types.

---

### `src/sdk/types.ts`

Add public program-related types if SDK-facing.

---

## Kernel/Flow IR

### `src/kernel/flow-ir/executor.ts`

Likely minor changes only:

- ensure clean integration from program runner
- validate output handling
- surface ProgramRun result consistently

---

### `src/kernel/flow-ir/index.ts`

Export any missing Flow IR types needed by program loader.

---

## Standard behaviors

### `src/std/index.ts`

Ensure standard behavior wrappers are exportable for program registry.

---

## Docs/skills

### `docs/durable-behaviors.md`

Update deferral text: program UX no longer deferred after implementation.

### `docs/typed-runtime-design.md`

Clarify agents vs programs and trusted TS program path.

### `resources/skills/pam-orchestration/SKILL.md`

Update command guidance:

```text
/pam run program
/pam registry programs
/pam monitor programRun:<id>
/pam resume
/pam action
```

### `docs/pam-user-manual.md`

If present, update command reference.

---

## Tests

Likely create/modify:

### `test/program-registry.test.ts`

Program discovery/list/show.

### `test/program-run.test.ts`

Run standard behavior / Flow IR / trusted TS fixture.

### `test/schema-form.test.ts`

Schema form skeleton/render behavior.

### `test/ref-picker.test.ts`

Generic ref picker filtering/search behavior.

### `test/command-routing.test.ts`

Slash-command routing.

### `test/program-monitor.test.ts`

ProgramRun monitor projection.

### `test/resume-ref.test.ts`

Resume ref resolution.

### `src/selftest.ts`

Add smoke checks for new commands/registry.

---

# 9. Detailed implementation plan

## Phase 1 — Program model and registry

### Goals

- Introduce first-class program definitions.
- Support built-in and userspace discovery.
- No execution yet.

### Work

1. Create `src/programs/types.ts`.
2. Create `src/programs/standardPrograms.ts`.
3. Create `src/programs/registry.ts`.
4. Create `src/programs/loader.ts`.
5. Create `src/programs/index.ts`.
6. Add `src/services/programs.ts`.
7. Add `program` object type to:
   - `src/core/objects/types.ts`
   - `src/core/objects/ref.ts`
   - `src/ui/objectList.ts`
   - `src/ui/completions.ts`
8. Add projection support in `src/services/projections.ts`.

### Commands

```text
/pam registry programs
/pam registry show program <id>
/pam browse program
/pam open program:<id>
```

### Verification

- Built-ins appear.
- `.pi/pam/programs/*.flow.json` appears.
- `.pi/pam/programs/*.ts` appears.
- Program projection shows source path/hash/trust/kind/schema.
- Search/browse can find programs.

---

## Phase 2 — Program SDK and trusted TS loading

### Goals

- Add explicit trusted TypeScript program format.
- Load and validate default export.

### Work

1. Create `src/programs/define.ts`.
2. Export `defineProgram` from:
   - `src/programs/index.ts`
   - `src/sdk/index.ts`
3. Implement trusted TS import in `src/programs/loader.ts`.
4. Validate shape:
   - id
   - kind inferred as `trusted-typescript`
   - input/output schemas
   - run function
5. Compute source hash.
6. Record trust origin.

### Verification

- Valid TS program loads.
- Invalid TS program fails validation.
- Source hash changes after edit.
- Agent-created/draft programs are not executable without approval, if approval metadata exists in this phase.

---

## Phase 3 — Program execution

### Goals

- Run programs from registry or path.
- Start durable ProgramRun.
- Open ProgramRun inspector after execution/start.

### Work

1. Create `src/programs/runner.ts`.
2. Implement `runProgramService` in `src/services/programs.ts`.
3. Add `src/ui/programWizard.ts`.
4. Modify `src/registerUi.ts`:
   - `/pam run program <id>`
   - `/pam run program --path <path>`
   - alias `/pam program run`
5. Program runner dispatch:
   - `standard-behavior`
   - `flow-ir`
   - `trusted-typescript`
6. Add trust confirmation for TS execution.
7. Persist execution metadata/manifest where appropriate.

### Verification

- Run built-in standard behavior fixture.
- Run Flow IR fixture.
- Run trusted TS fixture.
- Invalid input rejected.
- ProgramRun appears in inspect/topology/timeline.
- TS execution requires visible confirmation in UI contexts.

---

## Phase 4 — Reusable schema forms

### Goals

- Replace raw JSON for common inputs.
- Support agents and programs.

### Work

1. Create `src/ui/schemaForm.ts`.
2. Move/adapt `jsonSkeletonFromSchema` from `src/ui/runWizard.ts`.
3. Add field rendering for:
   - string
   - number
   - boolean
   - enum
   - array
   - object
   - default
   - optional
   - descriptions
4. Modify `src/ui/runWizard.ts` to use schema form.
5. Modify `src/ui/programWizard.ts` to use schema form.
6. Keep JSON editor fallback.

### Verification

- Agent run still works.
- Program run with schema works.
- Defaults applied.
- Optional fields can be omitted.
- Complex schemas fall back to JSON editor.

---

## Phase 5 — Generic ref picker

### Goals

- Build reusable ref selection for future command modal.
- Initially generic search; later specialized.

### Work

1. Create `src/ui/refPicker.ts`.
2. Use existing projection/search services.
3. Support allowed type filtering.
4. Return `PamObjectRef`.
5. Use in:
   - action modal later
   - resume ambiguous programRun session selection
   - optional monitor/open flows

### Verification

- Can pick run/programRun/invocation/manifest.
- Filters by allowed type.
- Handles no matches and cancel.

---

## Phase 6 — Generic monitor

### Goals

- `/pam monitor [ref]` supports ProgramRun and session refs.

### Work

1. Create `src/ui/programMonitorView.ts`.
2. Modify `handleMonitor` in `src/registerUi.ts`.
3. Accept refs:
   - `run`
   - `invocation`
   - `programRun`
   - `agentSessionBinding`
4. For `programRun`, show:
   - status
   - active nodes
   - child sessions
   - observations
   - checkpoints
   - recent events
5. No arg chooses latest active object.

### Verification

- `/pam monitor` still works.
- `/pam monitor run:<id>` works.
- `/pam monitor invocation:<id>` works.
- `/pam monitor programRun:<id>` works.
- Terminal ProgramRuns render cleanly.
- Running ProgramRuns render active state when present.

---

## Phase 7 — Resume conversation

### Goals

- Resume/follow-up to normal Pi sessions safely.
- No steering yet.

### Work

1. Create `src/services/resume.ts`.
2. Add `/pam resume <ref> <message>` in `src/registerUi.ts`.
3. For `invocation:<id>`:
   - find session ref
   - call existing resume machinery
4. For `agentSessionBinding:<id>`:
   - resolve session path
   - resume if safe
5. For `programRun:<id>`:
   - find latest active/resumable child session binding
   - if multiple, use `refPicker`/selection UI
6. Enforce one-live-writer checks as much as current infrastructure allows.
7. If unsafe/ambiguous, explain rather than forcing write.

### Verification

- Resume invocation with session path.
- Resume agentSessionBinding with session path.
- ProgramRun with one child binding resumes.
- ProgramRun with multiple bindings prompts.
- ProgramRun with none gives clear error.
- No active steering command exposed.

---

## Phase 8 — Action runner modal

### Goals

- Build foundation for ergonomic UI over slash commands/actions.

### Work

1. Create `src/ui/actionDefinitions.ts`.
2. Create `src/ui/actionRunnerModal.ts`.
3. Add `/pam action` in `src/registerUi.ts`.
4. Initial actions:
   - Run agent
   - Run program
   - Resume conversation
   - Monitor
   - Open/inspect
   - Replay manifest
   - Approve revision
   - Explain policy
   - Artifact excerpt
5. Use:
   - `schemaForm`
   - `refPicker`
   - action metadata
6. Show confirmation for risky actions.

### Verification

- `/pam action` opens modal.
- Can choose action.
- Can choose ref type.
- Can select concrete ref.
- Can fill schema input.
- Dispatches underlying service.
- Opens result where appropriate.

---

## Phase 9 — Docs, skills, command help

### Goals

- Make UX discoverable and consistent with command taxonomy.

### Work

1. Update `resources/skills/pam-orchestration/SKILL.md`.
2. Update `docs/durable-behaviors.md`.
3. Update `docs/typed-runtime-design.md`.
4. Add `docs/programs.md`.
5. Add/update command manual.
6. Update `src/registerSupport.ts` usage strings.
7. Update `src/ui/completions.ts` descriptions.

### Verification

- `rg` for stale “workflow” as first-class term.
- Command help shows new canonical commands.
- Old aliases still work.
- Docs clearly explain trusted TS execution.

---

# 10. Acceptance criteria

## Program registry

- `/pam registry programs` lists:
  - built-in standard programs
  - userspace Flow IR programs
  - trusted TS programs
- `/pam registry show program <id>` shows:
  - source path
  - hash
  - trust origin
  - kind
  - input/output schema
  - description
  - recent runs

## Program execution

- `/pam run program <id>` works.
- `/pam run program --path <path>` works.
- Trusted TS execution requires explicit confirmation.
- ProgramRun is durable and inspectable.
- ProgramRun appears in topology/timeline.

## Forms

- Common schemas render as forms.
- Agents and programs both use the same form system.
- Complex schemas fall back to JSON editor.

## Monitor

- `/pam monitor programRun:<id>` shows useful live/projection state.
- `/pam monitor` chooses latest active relevant object.
- Existing run/invocation monitor behavior remains compatible.

## Resume

- `/pam resume invocation:<id> <message>` works when session binding exists.
- `/pam resume agentSessionBinding:<id> <message>` works when safe.
- `/pam resume programRun:<id> <message>` resolves child session or prompts.
- Steering remains deferred and not advertised as supported.

## Action modal

- `/pam action` provides ergonomic UI for common actions.
- It uses reusable schema forms and ref picker.
- It can later absorb more slash commands without bespoke UI per command.

---

# 11. Durable PAM record created

Created for this finalized plan:

- `protocol-1779065918555` — finalized custom program UX implementation plan.
