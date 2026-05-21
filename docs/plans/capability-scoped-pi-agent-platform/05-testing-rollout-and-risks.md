# 05 — Testing, rollout, migration, observability, rollback, and risks

## Testing strategy

### Shared package

Focus: contracts remain reusable and dependency-clean.

Recommended tests:

- `packages/shared/test/pi-session-index.test.ts`
  - registration with capability labels;
  - query by `namespace`, `ownerId`, `purpose`, labels;
  - rebuild preserves annotations.
- `packages/shared/test/structured-output.test.ts`
  - adapter resolution;
  - Codex payload hook;
  - unsupported provider diagnostics;
  - resolver strict/tolerant behavior.
- `packages/shared/test/prompt-artifacts.test.ts`
  - strict validation vs sanitizer behavior;
  - malformed optional fields dropped;
  - valid siblings preserved.
- Existing forms tests for Zod-only behavior.

Commands:

```bash
bun run typecheck:shared
bun run typecheck:test:shared
bun run test:shared
```

### PAM

Focus: profile resolution, session launch enforcement, durable records.

Recommended tests:

- Unit:
  - profile catalog and merge order;
  - policy/profile conflict diagnostics;
  - profile → Pi SDK args;
  - active tool verification;
  - session-index label registration.
- Facade:
  - `pam_run` uses selected profile;
  - `pam_flow` preserves natural preview/run gate;
  - `pam_jobs` returns session/profile/index refs;
  - `pam_doctor` reports profile drift.
- Runtime:
  - readonly child has only read tools;
  - edit child has edit/write but not bash;
  - shell child has bash only under policy;
  - reviewer child can include Hunk tools only when profile/extension allowlist permits;
  - structured final output remains strict.

Commands:

```bash
bun run typecheck:pam
bun run typecheck:test:pam
cd packages/pam && bun test test/session-profile-*.test.ts
cd packages/pam && bun test test/facade-*.test.ts test/doctor-*.test.ts
cd packages/pam && PAM_FAKE_SDK_DISPATCH=1 bun test test/compact-api-e2e.test.ts
```

Use exact working commands as implemented; the examples above show intended coverage.

### Prompt Workbench

Focus: explicit prompt/artifact → PAM draft/export boundary.

Recommended tests:

- Structured-output Codex path still uses shared adapter.
- Sanitized artifact draft preserves valid fields.
- PAM export/materialization produces a draft payload, not an approved active revision.
- Missing approval blocks activation/execution.

Commands:

```bash
bun run typecheck:prompt-workbench
bun run typecheck:test:prompt-workbench
bun run test:prompt-workbench
```

### Hunkdiff

Focus: Hunk tools remain thin and can annotate sessions without PAM coupling.

Recommended tests:

- Existing Hunk tool schema/build-arg tests.
- Mock `ctx.sessionManager` registration into shared session index.
- Labels/links include Hunk live-session data when available.

Commands:

```bash
bun run typecheck:hunkdiff
bun run typecheck:test:hunkdiff
bun run test:hunkdiff
```

### Dummy Model / e2e

Focus: deterministic capability-profile validation.

Recommended tests:

- Dummy model emits allowed tool call and succeeds.
- Dummy model emits forbidden tool call and PAM blocks it.
- Dummy model emits `pam_final_output` and PAM captures strict output.
- Dummy model tests session indexing with persistent `SessionManager` where feasible.

Commands:

```bash
bun run typecheck:dummy-model
bun run test:dummy-model
bun run test:dummy-model:cli   # opt-in when pi is on PATH
```

## Rollout plan

### Stage 1 — Observability-only

- Define profiles and labels.
- Record profile metadata in PAM details/manifests/session index.
- Do not block on profile mismatch yet except obvious unsafe tool calls already covered by existing policy.

Success criteria:

- Doctor can report expected vs actual tools.
- Session index can query PAM sessions by profile.
- No behavior regression in existing compact/full modes.

### Stage 2 — Enforce child-session tool envelopes

- Apply `tools`/`customTools` selection in SDK dispatch from resolved profiles.
- Keep parent/coordinator sessions in `PAM_TOOL_SURFACE=both` by default.
- Child sessions default to `pam-worker-readonly.v1` unless policy/agent requires edit/shell.

Success criteria:

- Negative tests prove forbidden tools are not active and are blocked if attempted.
- Manifests record profile and active tools.

### Stage 3 — Enforce extension/resource-loader envelopes

- Use restricted/custom `ResourceLoader` for profile `extensions: none|allowlist`.
- Verify extension event hooks and tools are not loaded for worker profiles unless allowed.

Success criteria:

- Worker sessions do not load Prompt Workbench/Hunkdiff/Improvement Kit hooks unless profile allows them.
- Doctor detects extension drift.

### Stage 4 — Product integration

- Prompt Workbench explicit export/materialization into PAM draft/artifact paths.
- Hunkdiff optional session-index annotations.
- Dummy Model e2e coverage for profile catalog.

Success criteria:

- Workbench exports require explicit PAM approval.
- Hunk sessions are discoverable by relation/labels.
- Deterministic e2e tests run without external APIs.

### Stage 5 — Documentation and default guidance

- Update PAM skill/docs to say compact/coordinator by default.
- Document profile catalog and expected child-session tool envelopes.
- Keep granular tools available in full/advanced mode.

## Migration plan

- Existing PAM invocations without profile metadata should be treated as legacy `profileId: legacy-unscoped` in reports only.
- Existing session-index records remain valid; new profile labels are additive.
- Existing Prompt Workbench prompt artifacts remain valid; export/materialization is a new explicit action.
- Existing Hunkdiff tools remain usable even if session-index annotations are absent.
- Existing `PAM_TOOL_SURFACE` values remain compatible.

## Observability

Record profile evidence in at least three places:

1. Shared Pi session index record:
   - labels/profile metadata;
   - owner/run/task/invocation links;
   - `purpose`.
2. PAM durable records/manifests:
   - expected tool/custom-tool set;
   - extension mode/allowlist;
   - active-tool verification result;
   - policy ID/hash;
   - session-index summary.
3. Doctor reports:
   - profile resolution diagnostics;
   - profile vs actual tool drift;
   - extension-loader drift;
   - stale/missing session-index records.

## Rollback plan

If capability enforcement causes regressions:

1. Set `PAM_TOOL_SURFACE=both` or `full` for parent sessions.
2. Configure PAM to use a compatibility profile equivalent to current behavior.
3. Disable extension-loader restrictions while keeping tool-call policy gate active.
4. Keep session-index annotations enabled because they are additive and useful for diagnosis.
5. Re-run focused failing tests and profile doctor before re-enabling enforcement.

Rollback should not require deleting session-index records or reverting shared contracts.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Session index becomes stale. | Query/discovery confusion. | Rebuildable index, mark missing records, store exact session paths in PAM records. |
| Tool filtering misses extension side effects. | Capability leak through event hooks. | Restrict ResourceLoader/extension allowlist, not only active tools. Doctor verifies. |
| Profiles become too complex. | Hard-to-use UX. | Keep compact parent defaults and small built-in profile catalog. Advanced profiles opt-in. |
| Prompt Workbench export blurs approval boundary. | Accidental registry mutation/execution. | Export only draft/artifact payloads; PAM owns draft creation and approval. |
| Hunkdiff indexing couples Hunk to PAM. | Product boundary erosion. | Store labels/links in shared session index; do not import PAM runtime into Hunkdiff. |
| Provider adapter assumptions drift. | Structured-output failures. | Keep adapters small, tested, and centralized; consumer allowlists remain explicit. |
| Existing tests rely on broad tools. | Test churn. | Add compatibility profile and migrate tests incrementally. |
| Natural workflow compiler produces unsafe TS. | Runtime/security risk. | Keep existing validator/preview/approval gates; do not expand allowed subset casually. |
| Manifests omit actual active tools. | Audit gap. | Add post-session active-tool verification and store result. |

## Known unknowns

- Exact custom `ResourceLoader` implementation detail for extension allowlists should be prototyped in PAM with Pi SDK tests.
- Whether shared needs a formal `PiSessionCapabilityAnnotation` type or labels are sufficient after v1 usage.
- Whether Prompt Workbench export should call a PAM compact tool, emit a file/artifact for the user to import, or both.
- Whether Hunkdiff annotations should be written on every tool call or only when a review session is selected/created.
