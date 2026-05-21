# Capability-scoped Pi agent platform RFC

Status: proposed RFC / implementation handoff  
Created: 2026-05-20  
Scope: repository-wide architecture across `packages/shared`, `packages/pam`, `packages/prompt-workbench`, `packages/hunkdiff`, `packages/improvement-kit`, and `packages/dummy-model`.

## Executive summary

Build the platform around a simple split:

```text
@oneopane/shared  = reusable contracts, adapters, validation, prompt/session vocabulary
PAM               = typed durable orchestration/control plane and policy enforcement
Pi sessions       = capability-scoped runtime nodes with only the required tools/extensions/model/config
Product packages  = thin UX/tool layers over shared contracts and PAM-owned runtime boundaries
```

The target slogan is:

> Natural, ergonomic interfaces at the edge; typed, durable, auditable contracts underneath.

This should be a new umbrella plan under repo-root `docs/plans/capability-scoped-pi-agent-platform/`, not an edit to the PAM-only `packages/pam/docs/plans/pam-pi-subagents-upgrade/` plan. The PAM plan remains the detailed compact-API/workflow-compiler plan; this RFC connects that work to shared contracts, Prompt Workbench, Hunkdiff, Improvement Kit, Dummy Model, and Pi session capability profiles.

## High-level recommendation

1. Treat `@oneopane/shared` as the cross-extension substrate for:
   - Zod-backed forms (`@oneopane/shared/forms`);
   - prompt artifacts, recipes, target profiles, and materialization (`@oneopane/shared/prompt`);
   - structured-output resolution plus provider adapters (`@oneopane/shared/structured-output`);
   - Pi session indexing (`@oneopane/shared/pi/session-index`).
2. Treat PAM as the only durable typed orchestration/control plane:
   - typed agents/composites, runs/tasks/invocations/events;
   - policy, manifests, lineage, audit, structured final output;
   - TypeScript workflow compiler/runtime;
   - compact LLM-facing tools;
   - enforcement of tool/session capability profiles.
3. Treat each Pi session as a capability-scoped runtime node:
   - a declared purpose/profile;
   - selected built-in/custom tools;
   - selected extensions/resource loader;
   - selected model/config/thinking level;
   - indexed ownership/relationship metadata in the shared Pi session index.
4. Keep product extensions thin:
   - Prompt Workbench prepares prompt/artifact outputs and can explicitly export/materialize drafts for PAM review;
   - Hunkdiff exposes live review tooling and should annotate/index relevant Pi sessions;
   - Improvement Kit remains generic feedback/forms/governance substrate;
   - Dummy Model remains deterministic provider infrastructure for tests/e2e.

## Navigation

| Document | Purpose |
|---|---|
| [01-context-and-existing-system.md](01-context-and-existing-system.md) | Current architecture, constraints, verified evidence. |
| [02-proposed-architecture.md](02-proposed-architecture.md) | Target architecture, diagrams, ownership split, alternatives. |
| [03-file-level-change-plan.md](03-file-level-change-plan.md) | File inventory and expected implementation changes. |
| [04-implementation-plan.md](04-implementation-plan.md) | Atomic dependency-aware implementation plan for coding agents. |
| [05-testing-rollout-and-risks.md](05-testing-rollout-and-risks.md) | Testing, rollout, migration, observability, rollback, risks. |
| [evidence.md](evidence.md) | Concrete evidence from docs, source files, and repo/tool output. |
| [open-questions.md](open-questions.md) | Blocking/non-blocking questions and proposed resolution paths. |
| [decision-log.md](decision-log.md) | Confirmed decisions, inferred recommendations, rejected alternatives. |

## Acceptance criteria for the eventual implementation

- Shared package exposes stable contract/adapters only; it does not import PAM or product packages.
- PAM can launch model-backed runtime sessions with explicit capability profiles and persists the selected profile in manifests/session bindings.
- PAM passes selected tools/custom tools/resource-loader constraints into Pi SDK session creation and verifies active tool exposure.
- Every PAM-created/resumed Pi session is registered in `@oneopane/shared/pi/session-index` with `namespace`, owner, purpose, labels, and links.
- Prompt Workbench can produce approved/exportable prompt artifacts or PAM draft inputs without directly mutating active PAM registries.
- Hunkdiff can participate in shared session indexing without making the Hunk daemon model dependent on PAM.
- Dummy Model covers deterministic provider/tool/session/e2e scenarios for capability profiles.
- Existing compact PAM API, workflow compiler, structured-output, and session-index plans remain valid sub-plans referenced by this umbrella RFC.
