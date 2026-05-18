# Agent concurrency deferred/hardening items

> Canonical path. The older `docs/plans/agent-concurrency-deffered.md` path is misspelled and kept for compatibility.

## Implemented public semantics

- `pam_call_agent` with `queuePolicy: "enqueue"` is implemented as blocking-after-queue-admission: dispatch admits work through the background queue/spawn executor and then awaits the final result for the direct response API. Coverage includes `test/invocation-runner.test.ts`.
- `target: "fork"` is implemented at the PAM durable metadata/provenance layer: it requires `parentInvocationId`, records fork lineage, creates a distinct fork session ref, and does not reuse the parent `sessionPath`.
- Callback `flow.send()` is implemented as durable inbox messaging and does not create child invocations.
- Flow IR `send` now routes through a separate `executeSend` hook rather than `executeCall`; integrations should back this hook with `sendMessageService()` when they need durable inbox persistence.

## Remaining hardening

- Adapter-level Pi SDK fork entry/leaf APIs remain future work; the current fork implementation is durable PAM lineage plus distinct session refs.
- Daemon live interrupt/resume is claim-routed, not true SDK control injection. Soft interrupt can record/route intent and report effective when a live claim exists, but SDK `abort()` delivery is not yet implemented at the worker seam. Resume starts a linked blocking reuse invocation; live `followUp`/`steer` injection remains future work.
- One-live-writer safety currently uses the JSON active-session registry (`src/core/executor/activeSessionRegistry.ts`). It is best-effort read/modify/write protection, not a transactional lock. SQLite/locked writes remain future robustness work.
