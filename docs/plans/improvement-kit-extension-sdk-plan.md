## 1. Executive summary

Build `extensions/improvement-kit` as a reusable **Pi extension + SDK** with four internal modules:

```text
kit.feedback       extension-scoped notes, decisions, annotations, protocol/design feedback
kit.improvements   generic candidates/proposals with approval-gated lifecycle
kit.evidence       bounded session search/excerpt and evidence refs
kit.forms          schema-driven data-entry UI usable independently of feedback
```

Key recommendations:

- Use a **hybrid registration model**:
  - auto-create generic domains for discovered/active extensions where possible;
  - allow explicit `registerDomain()` for rich schemas, categories, target refs, hooks, and policies.
- Keep PAM-specific runtime/orchestration in PAM.
- Move/genericize PAM’s feedback, learning, and `schemaForm.ts` logic.
- Preserve all PAM commands/tools through wrappers:
  - `/pam fb ...`
  - `/pam improve`
  - `/pam annotate`
  - `/pam protocol`
  - `/pam session-find`
  - `/pam think`
  - `pam_record_insight`
- Keep Ralph/RLM in PAM or a future orchestration extension. `improvement-kit` should expose hooks/action-runner interfaces only.

The final shape should let another extension author do this:

```ts
import { getImprovementKit } from "../improvement-kit/src/sdk";

export default function (pi: ExtensionAPI) {
  const kit = getImprovementKit(pi);

  kit.feedback.registerDomain({
    id: "websearch",
    displayName: "Web Search",
    categories: [
      { id: "freshness", label: "Freshness" },
      { id: "relevance", label: "Relevance" }
    ]
  });
}
```

And use forms independently:

```ts
const result = await kit.forms.collect(ctx, {
  title: "Configure search",
  schema: searchConfigSchema,
  mode: "auto"
});
```

---

## 2. Proposed package / extension structure

Create:

```text
extensions/improvement-kit/
  index.ts
  package.json
  README.md

  src/
    sdk.ts
    install.ts
    api.ts
    types.ts
    constants.ts

    commands/
      args.ts
      feedbackCommands.ts
      formCommands.ts
      proposalCommands.ts
      completions.ts

    tools/
      feedbackRecordTool.ts
      renderers.ts

    domains/
      registry.ts
      autodiscovery.ts

    feedback/
      service.ts
      records.ts
      think.ts

    improvements/
      service.ts
      candidates.ts
      proposals.ts

    evidence/
      sessionSearch.ts
      evidenceRefs.ts

    forms/
      schemaForm.ts
      schemaNormalize.ts
      validation.ts
      collect.ts
      wizard.ts
      widgets.ts
      types.ts

    storage/
      ids.ts
      paths.ts
      events.ts
      store.ts
      jsonBackend.ts
      importPam.ts

    ui/
      notify.ts
      listView.ts
      proposalView.ts
      schemaFormView.ts
      messageRenderers.ts
```

Tests:

```text
extensions/improvement-kit/test/
  schema-form.test.ts
  feedback-service.test.ts
  domain-registry.test.ts
  proposals.test.ts
  pam-import.test.ts
  commands.test.ts
```

PAM edits later:

```text
extensions/pam/src/integrations/improvementKit.ts
extensions/pam/src/services/improvement.ts
extensions/pam/src/services/sessions.ts
extensions/pam/src/registerGovernanceTools.ts
extensions/pam/src/registerUi.ts
extensions/pam/src/ui/schemaForm.ts
extensions/pam/src/learning.ts
extensions/pam/src/services/learning.ts
```

---

## 3. Responsibility split

### `improvement-kit`

Owns generic reusable concerns:

- feedback domain registry
- feedback records
- decisions, notes, annotations, protocol/design feedback
- model-facing `feedback_record`
- evidence refs and bounded session search
- generic candidate/proposal lifecycle
- approval-gated proposal state machine
- schema-driven form helpers
- generic `/fb ...` commands
- optional form/debug commands
- import/migration helpers from PAM legacy storage
- hook interfaces for future orchestration

Does **not** own:

- PAM refs as built-in concepts
- PAM agents/runs/tasks/invocations
- PAM MeshStore
- PAM audits except import adapters
- Ralph/RLM execution

### PAM

Keeps:

- durable runtime / MeshStore
- agents, tasks, runs, invocations, policies
- ProgramRun/NodeRun projections
- Ralph-like loops
- RLM workspaces
- PAM-specific audit extraction
- `/pam` namespace

Changes:

- registers `pam` feedback domain with `improvement-kit`
- forwards `/pam fb ...` to `improvement-kit`
- keeps old commands as compatibility wrappers
- keeps `pam_record_insight` as compatibility wrapper around `feedback_record`

### Other Pi extensions

Can:

- register domains
- define categories/schemas
- define target refs
- record feedback programmatically
- use schema forms independently
- optionally provide proposal hooks/action runners

### Future orchestration / iteration layer

Should own:

- long-running loops
- workspaces
- agent dispatch
- implementation/review cycles
- checkpoint/resume semantics

`improvement-kit` should only define integration points:

```ts
registerActionRunner()
onProposalApproved()
deriveCandidates()
```

---

## 4. Current PAM code inventory

| PAM file | Action | Why |
|---|---:|---|
| `extensions/pam/src/ui/schemaForm.ts` | **Copy with minor modifications** | Generic already. Rename/expand return types, move to `improvement-kit/src/forms/schemaForm.ts`. |
| `extensions/pam/src/services/improvement.ts` | **Heavily refactor/generalize** | Current note/decision/protocol service is useful but PAM-shaped and JSONL-path-specific. Convert to domain-scoped `FeedbackService`. |
| `extensions/pam/src/services/sessions.ts` | **Copy with minor modifications + split** | `appendJsonlFile`, `tailJsonlFile`, `nowIso` move to storage utils; session search service moves to evidence module. |
| `extensions/pam/src/registerGovernanceTools.ts` | **Replace with compatibility wrapper** | Generic tool should be `feedback_record`; PAM keeps `pam_record_insight` wrapper. Existing `annotation` behavior is misleading. |
| `extensions/pam/src/learning.ts` | **Heavily refactor/generalize** | Candidate/proposal lifecycle is valuable but audit/PAM artifact assumptions need generic domain/evidence model. |
| `extensions/pam/src/services/learning.ts` | **Heavily refactor/generalize** | Thin wrappers can become `improvement-kit/src/improvements/service.ts`. |
| `extensions/pam/src/core/storage/governanceRepo.ts` | **Partially copy concepts, not implementation** | Annotation/candidate/proposal semantics useful, but repo tied to PAM `MeshStore`. |
| `extensions/pam/src/core/types/governance.ts` | **Copy with modifications** | Types become generic `FeedbackRecord`, `ImprovementCandidate`, `ImprovementProposal`. |
| `extensions/pam/src/store.ts` | **Leave in PAM** | PAM runtime store remains PAM-specific. `improvement-kit` gets its own smaller store. |
| `extensions/pam/src/registerUi.ts` | **Replace feedback parts with wrappers** | Keep PAM UI behavior but delegate feedback/proposal/session-find/think to `improvement-kit`. |
| `extensions/pam/src/ui/commandMetadata.ts` | **Copy selected metadata with modifications** | Generic `/fb` metadata moves to kit; PAM metadata remains aliases/wrappers. |
| `extensions/pam/src/std/autonomousLoop.ts` | **Leave in PAM** | Durable iteration runtime should not move. |
| `extensions/pam/src/std/rlmWorkspace.ts` | **Leave in PAM** | RLM workspace is orchestration/runtime, not generic feedback SDK. |

---

## 5. Full SDK / API design

### SDK entrypoint

```ts
// extensions/improvement-kit/src/sdk.ts
export function getImprovementKit(pi: ExtensionAPI): ImprovementKitApi;
export function installImprovementKit(pi: ExtensionAPI, options?: InstallOptions): ImprovementKitApi;
```

Use a shared singleton:

```ts
const KEY = Symbol.for("pi.improvementKit.v1");
```

This avoids duplicate state when multiple extensions import the SDK.

### Main API

```ts
interface ImprovementKitApi {
  feedback: FeedbackApi;
  evidence: EvidenceApi;
  improvements: ImprovementsApi;
  forms: FormsApi;
  domains: DomainRegistryApi;
}
```

### Domain registration API

```ts
interface FeedbackDomainRegistration {
  id: string;
  displayName: string;
  description?: string;

  categories?: FeedbackCategory[];
  targetTypes?: FeedbackTargetType[];

  defaultCategory?: string;
  defaultSeverity?: FeedbackSeverity;

  reviewPolicy?: ReviewPolicy;

  hooks?: {
    onFeedbackRecorded?(record: FeedbackRecord): Promise<void> | void;
    deriveCandidates?(record: FeedbackRecord): Promise<ImprovementCandidateInput[]> | ImprovementCandidateInput[];
    resolveTargetLabel?(target: FeedbackTargetRef): Promise<string | undefined> | string | undefined;
  };
}

interface FeedbackCategory {
  id: string;
  label: string;
  description?: string;
  kind?: FeedbackKind;
  schema?: unknown;
  uiSchema?: FormUiSchema;
}

interface FeedbackTargetType {
  type: string;
  label: string;
  refPattern?: string;
  description?: string;
}
```

Usage from PAM:

```ts
kit.feedback.registerDomain({
  id: "pam",
  displayName: "Persistent Agent Mesh",
  targetTypes: [
    { type: "run", label: "Run" },
    { type: "task", label: "Task" },
    { type: "invocation", label: "Invocation" },
    { type: "programRun", label: "Program Run" }
  ],
  categories: [
    { id: "note", label: "Note", kind: "note" },
    { id: "decision", label: "Decision", kind: "decision" },
    { id: "protocol", label: "Protocol/design feedback", kind: "protocol" },
    {
      id: "iteration-control",
      label: "Iteration control",
      kind: "protocol",
      schema: {
        type: "object",
        properties: {
          workerIterations: { type: "integer", default: 0 },
          validatorIterations: { type: "integer", default: 0 },
          reason: { type: "string" }
        }
      }
    }
  ],
  reviewPolicy: {
    approvalRequiredBeforeMutation: true,
    proposalRequiredFor: ["protocol", "iteration-control"]
  }
});
```

### Record feedback API

```ts
interface RecordFeedbackInput {
  domain?: string;
  category?: string;
  kind?: FeedbackKind;
  title?: string;
  body: string;
  payload?: unknown;

  severity?: FeedbackSeverity;
  labels?: string[];

  target?: FeedbackTargetRef;
  evidence?: EvidenceRef[];

  source?: FeedbackSource;
  sessionPath?: string;
}

interface FeedbackApi {
  registerDomain(registration: FeedbackDomainRegistration): void;
  listDomains(): FeedbackDomain[];
  getDomain(id: string): FeedbackDomain | undefined;

  record(input: RecordFeedbackInput): Promise<FeedbackRecord>;
  list(filter?: FeedbackFilter): Promise<FeedbackRecord[]>;
  get(id: string): Promise<FeedbackRecord | undefined>;
  update(id: string, patch: Partial<FeedbackRecord>): Promise<FeedbackRecord>;
  resolve(id: string, options?: { note?: string }): Promise<FeedbackRecord>;
}
```

### Evidence/session search API

```ts
interface EvidenceApi {
  searchSessions(params: SessionSearchParams & {
    record?: boolean;
    domain?: string;
    feedbackId?: string;
  }): Promise<SessionSearchResponse>;

  excerptSession(params: SessionExcerptParams): Promise<SessionExcerptResponse>;

  linkEvidence(input: {
    feedbackId?: string;
    proposalId?: string;
    evidence: EvidenceRef[];
  }): Promise<void>;
}
```

`SessionSearchParams` can be copied from PAM’s `session-search.ts` with small changes.

### Improvement candidate/proposal API

```ts
interface ImprovementsApi {
  upsertCandidate(input: ImprovementCandidateInput): Promise<ImprovementCandidate>;
  listCandidates(filter?: CandidateFilter): Promise<ImprovementCandidate[]>;
  createProposal(candidateId: string, options?: CreateProposalOptions): Promise<ImprovementProposal>;

  transitionProposal(
    proposalId: string,
    action: "approve" | "reject" | "record-action" | "verify" | "rollback",
    options: TransitionProposalOptions
  ): Promise<ImprovementProposal>;

  supersedeProposal(oldProposalId: string, newProposalId: string, note?: string): Promise<void>;

  registerActionRunner(runner: ImprovementActionRunner): void;
  listActionRunners(filter?: { domain?: string }): ImprovementActionRunner[];
}
```

No automatic mutation:

```ts
mutationPolicy: "no-mutation-before-approval"
```

### Schema form API

```ts
interface FormsApi {
  skeleton(schema: unknown): unknown;
  usesJsonFallback(schema: unknown): boolean;
  validate(schema: unknown, value: unknown): FormValidationResult;

  collect<T = unknown>(
    ctx: unknown,
    options: SchemaFormOptions
  ): Promise<FormResult<T>>;

  wizard<TStepIds extends string>(
    ctx: unknown,
    options: WizardOptions<TStepIds>
  ): Promise<WizardResult<TStepIds>>;
}

interface SchemaFormOptions {
  title: string;
  schema?: unknown;
  uiSchema?: FormUiSchema;
  initial?: unknown;
  submitLabel?: string;
  mode?: "auto" | "json" | "form";
  fallbackJson?: boolean;
  returnSkeletonWithoutUi?: boolean;
}

type FormResult<T> =
  | { status: "submitted"; value: T }
  | { status: "cancelled" }
  | { status: "invalid"; issues: FormIssue[] };
```

Initial implementation can use PAM’s JSON editor fallback. Later add real TUI form components.

### Optional orchestration hooks

```ts
interface ImprovementActionRunner {
  id: string;
  domain?: string;
  label: string;
  description?: string;
  canRun(proposal: ImprovementProposal): boolean | Promise<boolean>;
  run(proposal: ImprovementProposal, ctx: unknown): Promise<ImprovementActionResult>;
}
```

These hooks are integration points only; no Ralph/RLM movement.

---

## 6. CLI / tool design

### Generic commands

```text
/fb note <text...> [--domain <id>] [--category <id>] [--target type:id]
/fb decision --domain <id> --topic <id> --decision <text> --reason <text>
/fb annotate --domain <id> --target <type:id> --note <text> --severity warn
/fb protocol --domain <id> <topic> <notes...>
/fb list [--domain <id>] [--category <id>] [--n 20]
/fb find-session <query...> [--domain <id>] [--record]
/fb think --domain <id> <freeform>
/fb propose --from feedback:<id>
/fb candidates list [--domain <id>]
/fb proposals list [--domain <id>]
/fb proposals approve <id> --reviewer <name> --note <text>
/fb proposals reject <id> --reviewer <name> --note <text>
/fb proposals verify <id> --commands "bun test"
/fb proposals rollback <id> --note <text>
```

### Developer/debug form commands

```text
/form skeleton --schema <path>
/form collect --schema <path>
/form validate --schema <path> --input <json>
```

Could also register namespaced commands to avoid collisions:

```text
/improvement form skeleton ...
/improvement domains
/improvement doctor
```

### Generic model-facing tool

```text
feedback_record
```

Parameters:

```ts
{
  domain?: string;
  category?: string;
  kind?: "note" | "decision" | "issue" | "annotation" | "protocol" | "question";
  title?: string;
  text: string;
  reason?: string;
  severity?: "info" | "warn" | "error" | "critical";
  target?: { type: string; id: string };
  labels?: string[];
  evidence?: string[];
  sessionPath?: string;
}
```

### PAM compatibility

PAM keeps:

```text
/pam fb ...
/pam improve ...
/pam annotate
/pam protocol
/pam session-find
/pam think
pam_record_insight
```

All delegate to `improvement-kit` with `domain: "pam"`.

---

## 7. Storage / event model

### Storage paths

Default global:

```text
~/.pi/agent/improvement-kit/events.jsonl
~/.pi/agent/improvement-kit/state.json
```

Project-local optional:

```text
<cwd>/.pi/improvement-kit/events.jsonl
<cwd>/.pi/improvement-kit/state.json
```

Environment override:

```text
IMPROVEMENT_KIT_STORE_DIR
IMPROVEMENT_KIT_STORE_SCOPE=global|project
```

### Event types

```ts
domain.registered

feedback.record.created
feedback.record.updated
feedback.record.resolved
feedback.evidence.linked
feedback.session_search.recorded

improvement.candidate.upserted
improvement.proposal.created
improvement.proposal.approved
improvement.proposal.rejected
improvement.proposal.action_recorded
improvement.proposal.verified
improvement.proposal.rolled_back
improvement.proposal.superseded
```

### Core interfaces

```ts
interface FeedbackRecord {
  id: string;
  domain: string;
  category: string;
  kind: FeedbackKind;
  title?: string;
  body: string;
  payload?: unknown;
  severity: FeedbackSeverity;
  status: "recorded" | "triaged" | "accepted" | "rejected" | "resolved";
  target?: FeedbackTargetRef;
  labels: string[];
  evidence: EvidenceRef[];
  source: FeedbackSource;
  sessionPath?: string;
  createdAt: string;
  updatedAt: string;
}

interface EvidenceRef {
  kind: "session" | "file" | "artifact" | "url" | "ref" | "text";
  ref?: string;
  path?: string;
  lineStart?: number;
  lineEnd?: number;
  url?: string;
  text?: string;
  sha256?: string;
}

interface ImprovementCandidate {
  id: string;
  domain: string;
  dedupeKey: string;
  status: "queued" | "proposed" | "approved" | "rejected" | "verified" | "rolledBack";
  priority: number;
  frequency: number;
  severity: string;
  evidence: EvidenceRef[];
  proposedChange: {
    targetType: string;
    summary: string;
    mutationAllowedBeforeApproval: false;
  };
  createdAt: string;
  updatedAt: string;
}

interface ImprovementProposal {
  id: string;
  domain: string;
  candidateId: string;
  lifecycle: "proposed" | "approved" | "rejected" | "verified" | "rolledBack";
  proposedChange: {
    targetType: string;
    summary: string;
    mutationPolicy: "no-mutation-before-approval";
  };
  reviewerGate: {
    required: true;
    status: "pending" | "approved" | "rejected";
    reviewer?: string;
    decidedAt?: string;
    evidence: EvidenceRef[];
  };
  acceptedAction?: {
    actionType: string;
    summary: string;
    targetPaths: string[];
    evidence: EvidenceRef[];
    recordedAt: string;
  };
  verification: {
    status: "pending" | "passed" | "failed";
    commands: string[];
    evidence?: EvidenceRef[];
    verifiedAt?: string;
  };
  rollback: {
    required: true;
    pointer: string;
    status: "pending" | "completed";
    evidence?: EvidenceRef[];
    rolledBackAt?: string;
  };
}
```

### Migration/import strategy

Add importer:

```text
extensions/improvement-kit/src/storage/importPam.ts
```

Imports:

```text
extensions/pam/docs/plans/persistent-agent-mesh-audit-learning/logs/self-improvement.jsonl
extensions/pam/docs/plans/persistent-agent-mesh-audit-learning/logs/protocol-design.jsonl
extensions/pam/docs/plans/persistent-agent-mesh-audit-learning/logs/session-search.jsonl
PAM MeshStore state.annotations
PAM MeshStore state.learningCandidates
PAM MeshStore state.learningProposals
```

Mapping:

```text
self-improvement note       -> FeedbackRecord domain=pam kind=note
self-improvement decision   -> FeedbackRecord domain=pam kind=decision
protocol discussion         -> FeedbackRecord domain=pam kind=protocol category=protocol
iteration-control           -> FeedbackRecord domain=pam category=iteration-control
annotation                  -> FeedbackRecord domain=pam kind=annotation
learning candidate          -> ImprovementCandidate domain=pam
learning proposal           -> ImprovementProposal domain=pam
```

---

## 8. Detailed linear implementation plan

### 1. Create extension package skeleton

**Goal:** Add empty loadable extension and public SDK placeholders.

**Files created:**

```text
extensions/improvement-kit/index.ts
extensions/improvement-kit/package.json
extensions/improvement-kit/README.md
extensions/improvement-kit/src/constants.ts
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/sdk.ts
extensions/improvement-kit/src/install.ts
```

**Files edited:** none.

**Instructions:**

- `index.ts` should export default `installImprovementKit`.
- `sdk.ts` should expose `getImprovementKit(pi)` and use `Symbol.for("pi.improvementKit.v1")`.
- `api.ts` should define `ImprovementKitApi` with placeholder modules.
- No commands/tools yet.

**Acceptance criteria:**

- Pi can load `extensions/improvement-kit/index.ts`.
- Importing `getImprovementKit` from another extension does not throw.

**Tests/manual verification:**

```bash
pi -e extensions/improvement-kit/index.ts -p "hello"
```

---

### 2. Add basic storage utilities

**Goal:** Create generic JSONL event store.

**Files created:**

```text
extensions/improvement-kit/src/storage/ids.ts
extensions/improvement-kit/src/storage/paths.ts
extensions/improvement-kit/src/storage/events.ts
extensions/improvement-kit/src/storage/jsonBackend.ts
extensions/improvement-kit/src/storage/store.ts
extensions/improvement-kit/test/storage.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Implement `nowIso()`, `id(prefix)`, `appendJsonl`, `readJsonl`.
- Store writes `events.jsonl` and projects to `state.json`.
- Keep schema minimal: domains, feedbackRecords, candidates, proposals.

**Acceptance criteria:**

- Can append and replay events.
- Missing store directories are created automatically.

**Tests:**

- Create temp store.
- Append event.
- Reload store.
- Verify state projection.

---

### 3. Add domain registry

**Goal:** Support explicit domain registration.

**Files created:**

```text
extensions/improvement-kit/src/domains/registry.ts
extensions/improvement-kit/test/domain-registry.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Define `FeedbackDomainRegistration`.
- Register domains in memory and persist `domain.registered`.
- Re-registering same domain merges categories/target types by ID.

**Acceptance criteria:**

- `kit.feedback.registerDomain()` works.
- `kit.domains.list()` returns registered domains.
- Re-registration is deterministic.

**Tests:**

- Register minimal domain.
- Register enriched domain.
- Verify merge behavior.

---

### 4. Add auto-created generic domains

**Goal:** Implement hybrid registration baseline.

**Files created:**

```text
extensions/improvement-kit/src/domains/autodiscovery.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/install.ts
extensions/improvement-kit/src/domains/registry.ts
```

**Instructions:**

- On `session_start`, inspect `pi.getCommands()` and `pi.getAllTools()` if available.
- Create placeholder domains for extension `sourceInfo.source` where plausible.
- Mark them `autoDiscovered: true`.
- Explicit registration overrides display/category details.

**Acceptance criteria:**

- Generic domains appear for loaded extensions.
- Explicit domains override placeholders.

**Manual verification:**

- Load `improvement-kit` with another extension.
- Run future `/fb domains` after command is implemented or inspect store.

---

### 5. Port schema skeleton logic

**Goal:** Move PAM `schemaForm.ts` skeleton/fallback utilities.

**Files created:**

```text
extensions/improvement-kit/src/forms/types.ts
extensions/improvement-kit/src/forms/schemaForm.ts
extensions/improvement-kit/test/schema-form.test.ts
```

**Files copied with minor modifications:**

```text
extensions/pam/src/ui/schemaForm.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Copy `jsonSkeletonFromSchema()` and `schemaFormUsesFallback()`.
- Rename exported functions if desired:
  - `jsonSkeletonFromSchema`
  - `schemaFormUsesFallback`
- Add tests for objects, arrays, enums, defaults, `anyOf`.

**Acceptance criteria:**

- Behavior matches PAM’s current helper.
- No PAM imports.

**Tests:**

```bash
bun test extensions/improvement-kit/test/schema-form.test.ts
```

---

### 6. Add basic schema validation and collect API

**Goal:** Provide independent form collection with JSON editor fallback.

**Files created:**

```text
extensions/improvement-kit/src/forms/validation.ts
extensions/improvement-kit/src/forms/collect.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/forms/types.ts
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Implement `forms.collect(ctx, options)`.
- If no UI, return skeleton as `{ status: "submitted", value }` only when `returnSkeletonWithoutUi !== false`.
- If UI editor exists, open JSON editor with skeleton.
- Return structured `FormResult`, not raw `undefined`.

**Acceptance criteria:**

- Usable outside feedback.
- Distinguishes cancelled from invalid JSON.

**Tests:**

- Mock `ctx.ui.editor`.
- Test submit/cancel/invalid JSON.

---

### 7. Add feedback record service

**Goal:** Implement generic record/list/get/update/resolve.

**Files created:**

```text
extensions/improvement-kit/src/feedback/records.ts
extensions/improvement-kit/src/feedback/service.ts
extensions/improvement-kit/test/feedback-service.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/storage/events.ts
extensions/improvement-kit/src/storage/store.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Define `FeedbackRecord`.
- Validate domain/category when registered.
- Apply defaults.
- Persist `feedback.record.created`.
- Invoke domain `onFeedbackRecorded`.

**Acceptance criteria:**

- Records are domain-scoped.
- Unknown domain auto-creates generic domain or falls back to `general`.
- Records survive reload.

**Tests:**

- Record note.
- Record domain-specific category.
- List by domain/category.

---

### 8. Add evidence refs

**Goal:** Add generic evidence linking.

**Files created:**

```text
extensions/improvement-kit/src/evidence/evidenceRefs.ts
extensions/improvement-kit/test/evidence.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/feedback/service.ts
extensions/improvement-kit/src/storage/store.ts
```

**Instructions:**

- Define `EvidenceRef`.
- Add `feedback.evidence.linked`.
- Add helper to parse string refs into `EvidenceRef`.

**Acceptance criteria:**

- Feedback records can include and later receive evidence refs.

**Tests:**

- Link file evidence to feedback.
- Verify dedupe.

---

### 9. Port bounded session search

**Goal:** Move generic session search into `improvement-kit`.

**Files created:**

```text
extensions/improvement-kit/src/evidence/sessionSearch.ts
extensions/improvement-kit/test/session-search.test.ts
```

**Files copied with minor modifications:**

```text
extensions/pam/src/session-search.ts
extensions/pam/src/services/sessions.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Copy `searchSessions`, `sessionExcerpt`, redaction/root guards.
- Preserve security constraints.
- If `record: true`, persist `feedback.session_search.recorded`.

**Acceptance criteria:**

- No PAM imports.
- Root restrictions still apply.
- Search result can be linked as evidence.

**Tests:**

- Temp session root.
- Search query.
- Excerpt around line.
- Refuse outside root.

---

### 10. Add improvement candidates

**Goal:** Implement generic upsert/list candidates.

**Files created:**

```text
extensions/improvement-kit/src/improvements/candidates.ts
extensions/improvement-kit/src/improvements/service.ts
extensions/improvement-kit/test/candidates.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/storage/store.ts
```

**Instructions:**

- Generalize PAM `LearningCandidate`.
- Dedupe by `domain + dedupeKey`.
- Compute severity/frequency/priority similarly to PAM.

**Acceptance criteria:**

- Repeated candidates merge evidence and increase frequency.
- No mutation action occurs.

**Tests:**

- Upsert same dedupe key twice.
- Verify frequency/priority.

---

### 11. Add proposal lifecycle

**Goal:** Implement approval-gated proposals.

**Files created:**

```text
extensions/improvement-kit/src/improvements/proposals.ts
extensions/improvement-kit/test/proposals.test.ts
```

**Files copied/refactored from:**

```text
extensions/pam/src/learning.ts
extensions/pam/src/core/types/governance.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/improvements/service.ts
extensions/improvement-kit/src/types.ts
extensions/improvement-kit/src/storage/store.ts
```

**Instructions:**

- Implement create, approve, reject, record-action, verify, rollback, supersede.
- Preserve `no-mutation-before-approval`.
- Require reviewer/note/evidence for approve/reject.
- Require approved proposal before action/verify.

**Acceptance criteria:**

- Lifecycle rules match PAM safety model.
- Proposal API never edits target files.

**Tests:**

- Create proposal.
- Approve without reviewer fails.
- Verify before action fails.
- Full approve/action/verify succeeds.

---

### 12. Add action-runner registry

**Goal:** Provide future orchestration integration without implementing orchestration.

**Files created:**

```text
extensions/improvement-kit/src/improvements/actionRunners.ts
extensions/improvement-kit/test/action-runners.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/api.ts
extensions/improvement-kit/src/improvements/service.ts
```

**Instructions:**

- Add `registerActionRunner`, `listActionRunners`.
- Do not auto-run anything.
- Optional command integration comes later.

**Acceptance criteria:**

- Runners are registered and discoverable.
- No runner executes during proposal approval automatically.

**Tests:**

- Register runner.
- Filter by domain.
- Verify no side effects.

---

### 13. Add generic `feedback_record` tool

**Goal:** Provide model-facing structured feedback capture.

**Files created:**

```text
extensions/improvement-kit/src/tools/feedbackRecordTool.ts
extensions/improvement-kit/src/tools/renderers.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Use `pi.registerTool`.
- Use TypeBox schema.
- Tool calls `kit.feedback.record`.
- Guidelines must explicitly name `feedback_record`.
- Keep output concise.

**Acceptance criteria:**

- Tool appears and records feedback.
- Details include feedback ID.
- No PAM naming.

**Manual verification:**

Ask model to call `feedback_record` for a test note.

---

### 14. Add generic command parser utilities

**Goal:** Provide small reusable args parser for commands.

**Files created:**

```text
extensions/improvement-kit/src/commands/args.ts
extensions/improvement-kit/test/commands-args.test.ts
```

**Files edited:** none.

**Instructions:**

- Copy/generalize `commandParts`, `value`, `nonFlags` from PAM `registerSupport.ts`.
- No PAM imports.

**Acceptance criteria:**

- Handles quotes, flags, trailing text.

**Tests:**

- Quoted strings.
- `--key value`.
- non-flags.

---

### 15. Add generic `/fb` commands

**Goal:** Expose feedback UX.

**Files created:**

```text
extensions/improvement-kit/src/commands/feedbackCommands.ts
extensions/improvement-kit/src/ui/notify.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Register `/fb`.
- Implement `note`, `decision`, `annotate`, `protocol`, `list`, `find-session`, `think`.
- Use `ctx.ui.notify`.
- `think` should use `pi.sendUserMessage` with `deliverAs` logic like PAM.

**Acceptance criteria:**

- `/fb note hello --domain general` records.
- `/fb list` displays records.
- `/fb find-session` works.
- `/fb think` injects a generic improvement prompt.

**Manual verification:**

Run each command in interactive Pi.

---

### 16. Add proposal commands

**Goal:** Expose candidate/proposal lifecycle.

**Files created:**

```text
extensions/improvement-kit/src/commands/proposalCommands.ts
extensions/improvement-kit/src/ui/proposalView.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Add `/fb candidates list`.
- Add `/fb proposals list|approve|reject|action|verify|rollback`.
- Keep actions manual; no auto-runner execution.

**Acceptance criteria:**

- Candidate/proposal lifecycle can be operated from CLI.
- Approval requires reviewer and note/evidence.

**Manual verification:**

Create candidate via API/test command, proposal, approve.

---

### 17. Add developer form commands

**Goal:** Make forms inspectable/debuggable.

**Files created:**

```text
extensions/improvement-kit/src/commands/formCommands.ts
extensions/improvement-kit/src/ui/schemaFormView.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/install.ts
```

**Instructions:**

- Register `/form skeleton`, `/form collect`, `/form validate`.
- Read schema JSON from path.
- Use `kit.forms`.

**Acceptance criteria:**

- `/form skeleton --schema x.json` prints skeleton.
- `/form collect --schema x.json` opens editor UI.

**Manual verification:**

Create temp schema and run commands.

---

### 18. Add minimal generated form view placeholder

**Goal:** Prepare path for richer TUI forms without blocking migration.

**Files created:**

```text
extensions/improvement-kit/src/forms/widgets.ts
extensions/improvement-kit/src/forms/wizard.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/forms/collect.ts
```

**Instructions:**

- Keep implementation simple.
- `mode: "form"` can still fall back to JSON editor initially with warning.
- Add `wizard()` that sequentially calls `collect()`.

**Acceptance criteria:**

- API exists.
- Does not promise unsupported rich widgets yet.

**Tests:**

- Wizard with two schemas returns step values.

---

### 19. Add PAM legacy importer

**Goal:** Import old PAM records into `improvement-kit`.

**Files created:**

```text
extensions/improvement-kit/src/storage/importPam.ts
extensions/improvement-kit/test/pam-import.test.ts
```

**Files edited:**

```text
extensions/improvement-kit/src/commands/feedbackCommands.ts
```

**Instructions:**

- Implement `importPamFeedback({ pamRoot, storeDir })`.
- Read legacy JSONL logs if present.
- Optionally read PAM `state.json` for annotations/candidates/proposals.
- Add `/fb import-pam --path extensions/pam`.

**Acceptance criteria:**

- Import is idempotent using stable legacy IDs/dedupe keys.
- Missing files do not fail.

**Tests:**

- Fixture JSONL import.
- Re-import no duplicates.

---

### 20. Add PAM registration adapter

**Goal:** Let PAM register its domain cleanly.

**Files created:**

```text
extensions/pam/src/integrations/improvementKit.ts
```

**Files edited:**

```text
extensions/pam/index.ts
```

**Instructions:**

- Import `getImprovementKit` from `../../improvement-kit/src/sdk`.
- Register `pam` domain, categories, target types.
- Do not change PAM command behavior yet.

**Acceptance criteria:**

- PAM loads with improvement-kit present.
- PAM domain appears in kit registry.
- PAM can still load without kit only if import path exists; since this repo ships both, okay.

**Manual verification:**

Start Pi with both extensions.

---

### 21. Replace PAM `schemaForm.ts` with wrapper

**Goal:** Avoid duplicated form logic.

**Files edited:**

```text
extensions/pam/src/ui/schemaForm.ts
```

**Instructions:**

- Re-export from `extensions/improvement-kit/src/forms/schemaForm.ts` or adapt old API to new `forms.collect`.
- Preserve old `collectSchemaInput()` return behavior for callers.

**Acceptance criteria:**

- Existing PAM program wizard/tests pass.
- No behavior regression.

**Tests:**

Run PAM schema form / run wizard tests if present.

---

### 22. Wrap PAM improvement services

**Goal:** Preserve old PAM service API while delegating to kit.

**Files edited:**

```text
extensions/pam/src/services/improvement.ts
```

**Instructions:**

- Keep exported `improveService`, `protocolService`, `buildThinkMessage`.
- Internally call kit APIs with `domain: "pam"`.
- Preserve returned shape `{ ok: true, record }` where possible.

**Acceptance criteria:**

- PAM callers do not need immediate changes.
- New records land in improvement-kit store.

**Tests:**

- Existing PAM `improveService` tests if any.
- Manual `/pam fb note`.

---

### 23. Wrap PAM session-find service

**Goal:** Preserve PAM `sessionFindService` behavior.

**Files edited:**

```text
extensions/pam/src/services/sessions.ts
```

**Instructions:**

- Keep helper exports used elsewhere if needed.
- Delegate search/excerpt to `kit.evidence`.
- Preserve old response shape.

**Acceptance criteria:**

- `/pam fb find-session` works.
- Recorded searches go to improvement-kit.

---

### 24. Replace PAM governance tool with wrapper

**Goal:** Preserve `pam_record_insight`.

**Files edited:**

```text
extensions/pam/src/registerGovernanceTools.ts
```

**Instructions:**

- Keep tool name `pam_record_insight`.
- Call generic kit `feedback.record` with `domain: "pam"`.
- Fix prior annotation behavior: either map `kind: "annotation"` to category `annotation`, or document as feedback annotation. Do not claim it creates PAM `AnnotationRecord` unless it does.

**Acceptance criteria:**

- Existing tool name still works.
- Generic `feedback_record` also works.
- No misleading output.

---

### 25. Update PAM UI feedback commands to delegate

**Goal:** Ensure `/pam fb ...` uses kit through wrappers.

**Files edited:**

```text
extensions/pam/src/registerUi.ts
```

**Instructions:**

- Keep command names and usage.
- Replace direct JSONL/PAM storage logic with calls to service wrappers.
- Do not alter non-feedback PAM commands.

**Acceptance criteria:**

- `/pam fb note`, `decision`, `annotate`, `protocol`, `iteration`, `oracle`, `parallel`, `find-session`, `think`, `list` still work.
- Outputs are compatible.

---

### 26. Update PAM command metadata/completions

**Goal:** Keep help accurate after delegation.

**Files edited:**

```text
extensions/pam/src/ui/commandMetadata.ts
extensions/pam/src/ui/completions.ts
```

**Instructions:**

- Mark feedback commands as compatibility aliases backed by ImprovementKit.
- Do not remove old aliases.

**Acceptance criteria:**

- `/pam help fb` still documents all current commands.
- Autocomplete still suggests feedback actions.

---

### 27. Wrap PAM learning services

**Goal:** Preserve PAM learning API while moving generic lifecycle.

**Files edited:**

```text
extensions/pam/src/learning.ts
extensions/pam/src/services/learning.ts
```

**Instructions:**

- Keep PAM audit extraction in PAM.
- Convert extracted audit findings to kit `ImprovementCandidateInput`.
- Delegate candidate/proposal lifecycle to kit.
- Preserve old CLI/service outputs as much as possible.

**Acceptance criteria:**

- Existing `learn enqueue/list/proposal/approve/...` CLI paths still work.
- New candidates/proposals live in kit store.

---

### 28. Add docs

**Goal:** Document extension author usage and PAM migration.

**Files created/edited:**

```text
extensions/improvement-kit/README.md
extensions/pam/README.md
extensions/pam/docs/pam-user-manual.md
```

**Instructions:**

- Include basic registration example.
- Include schema form example.
- Document PAM compatibility.
- Document no automatic mutation before approval.
- Document Ralph/RLM staying in PAM.

**Acceptance criteria:**

- A new extension author can copy/paste minimal setup.
- PAM users know `/pam fb` still works.

---

### 29. Add integration smoke tests

**Goal:** Verify kit + PAM compatibility.

**Files created:**

```text
extensions/improvement-kit/test/integration-pam-compat.test.ts
```

**Files edited:** maybe test config only if needed.

**Instructions:**

- Instantiate kit store.
- Register PAM domain.
- Call PAM wrapper service.
- Verify kit record exists.

**Acceptance criteria:**

- Demonstrates backward-compatible service path.

---

### 30. Final cleanup and deprecation notes

**Goal:** Remove direct legacy writes where safe and leave shims.

**Files edited:**

```text
extensions/pam/src/services/improvement.ts
extensions/pam/src/services/sessions.ts
extensions/pam/src/registerUi.ts
extensions/pam/docs/pam-user-manual.md
```

**Instructions:**

- Ensure no new direct writes to legacy feedback JSONL unless a compatibility mirror is intentionally enabled.
- Add optional env var if mirror desired:

```text
PAM_FEEDBACK_LEGACY_MIRROR=1
```

**Acceptance criteria:**

- New source of truth is improvement-kit.
- Legacy commands work.
- Legacy import remains available.

---

## 9. Risks and open questions

### Risks

- Extension load order may make direct SDK registration tricky.
- Multiple versions of `improvement-kit` could be loaded; use `Symbol.for` and version checks.
- Rich schema forms can become a large project; start with JSON editor fallback.
- PAM MeshStore and kit store can duplicate data during migration.
- Auto-discovery may create noisy domains.
- Tool names could clutter model prompt.
- Proposal lifecycle might be misunderstood as “auto-fix”; docs must say no mutation before approval.

### Open questions

- Should the default store be global or project-local?
- Should `/fb` be globally registered, or should command name avoid collision with other extensions?
- Should form widgets support custom extension-provided widgets in v1?
- How should domain target refs be resolved/displayed generically?
- Should proposal artifacts be written as standalone JSON files like PAM currently does?
- Should session search remain in kit or eventually become a separate session-librarian extension?

---

## 10. Final acceptance criteria

- `extensions/improvement-kit` loads as a Pi extension.
- Other extensions can import `getImprovementKit(pi)`.
- Extension authors can register feedback domains with custom categories/schemas.
- Generic `/fb` commands work.
- Generic `feedback_record` tool works.
- Schema forms are usable independently of feedback.
- PAM `/pam fb ...` and legacy feedback commands still work.
- `pam_record_insight` still works as compatibility wrapper.
- Existing PAM feedback/learning records can be imported.
- Improvement proposals require explicit approval before any accepted action/verification.
- PAM-specific runtime/orchestration remains in PAM.
- Ralph/RLM code is not moved into `improvement-kit`.
- Tests cover storage, domains, feedback records, forms, proposals, and PAM import compatibility.
