# Decision log

## Confirmed decisions from user handoff

### D1 — Provider-specific adapters are allowed and centralized

Decision: provider-specific structured-output behavior belongs in a shared adapter directory used by consumers.

Implementation target:

- `packages/shared/src/structured-output/adapters/`

Current evidence:

- `types.ts`, `registry.ts`, and `codex-responses.ts` already exist.

### D2 — Prompt Workbench partially feeds PAM

Decision: Prompt Workbench can produce artifacts/prompts/drafts that flow into PAM, but should not automatically mutate or activate PAM registry entries.

Implementation stance:

- Prompt Workbench exports/materializes explicit draft/artifact payloads.
- PAM owns draft creation, approval, policy, manifests, and execution.

### D3 — Default user-facing PAM surface should be compact

Decision: prefer compact tools such as `pam_run`, `pam_flow`, `pam_jobs`, `pam_registry_compact`, `pam_doctor`, and `pam_artifacts` for normal LLM guidance.

Implementation stance:

- Keep granular tools available in `full`/`both` modes.
- Child sessions should not inherit every parent/coordinator tool by default.

### D4 — Tool availability should vary per session

Decision: sessions should receive only the tools/extensions/model/config needed for their purpose.

Implementation stance:

- PAM owns capability-profile enforcement.
- Pi SDK `tools`, `customTools`, resource loaders, and `pi.setActiveTools()` are enforcement mechanisms.

### D5 — Shared Pi session index is the cross-extension source for session ownership/relationships

Decision: use shared session index to answer which session belongs to which run/agent/task/purpose.

Implementation stance:

- Pi JSONL files remain canonical.
- Index annotations are sidecars.

## Inferred recommendations accepted by this RFC

### R1 — PAM is the durable orchestration/control plane

Reasoning:

- Existing PAM docs define PAM as typed durable runtime with policy/manifests/audit.
- Product packages already avoid owning PAM runtime semantics.

### R2 — Shared owns minimal vocabulary; PAM owns enforcement

Reasoning:

- Shared already owns records/adapters/data contracts.
- Enforcement depends on PAM policy/manifests/runtime records and should not move into shared.

### R3 — Capability profile metadata should initially use session-index labels

Reasoning:

- Current `PiSessionIndexRecord` is flexible enough.
- Avoids premature shared schema churn.

### R4 — Restrict resource loaders, not only active tools

Reasoning:

- Pi active tool filtering is necessary but extension event hooks can run if loaded.
- Capability-scoped child sessions need both tool and extension isolation.

## Rejected alternatives

### X1 — Clone or replace PAM with `pi-subagents`

Rejected because PAM and `pi-subagents` serve different layers: durable typed runtime vs ergonomic delegation UX.

### X2 — Scatter provider-specific structured-output logic across packages

Rejected because user prefers one shared adapter directory and current code already supports it.

### X3 — Expose every PAM/granular tool in every session

Rejected because it violates capability-scoped session design and user preference.

### X4 — Let Prompt Workbench directly mutate active PAM registries

Rejected because it bypasses explicit draft/approval lifecycle.

### X5 — Make session directory layout the core abstraction

Rejected because Pi JSONL files remain canonical and index annotations are sufficient for discovery/relationships.

### X6 — Treat natural language as TypeScript without compiler/validation

Rejected because existing PAM compiler docs and implementation require explicit compiler availability, preview/approval, and validation.
