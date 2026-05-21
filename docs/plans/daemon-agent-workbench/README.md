# Daemon Agent Workbench RFC

This plan supersedes `docs/plans/opentui-pi-frontend/`.

The old OpenTUI Pi frontend RFC remains useful historical context, but its central premise is obsolete: the OpenTUI frontend should not own an in-process `AgentSessionRuntime`. The target architecture is a global Pi session daemon that owns live runtimes, plus a reconnectable OpenTUI/Solid workbench client.

## Source research

This RFC is seeded from the independent research prompts and reports in this directory:

- `prompts/` — original handoff prompts for specialist research agents.
- `reports/` — completed specialist reports and integrated synthesis.

Especially:

- `reports/07-integrated-architecture-synthesis.md`
- `reports/01-pi-sdk-session-lifecycle-report.md`
- `reports/03-daemon-protocol-api-report.md`
- `reports/04-opentui-solid-workbench-report.md`
- `reports/05-storage-graph-substrate-report.md`
- `reports/08-opentui-opencode-ui-research.md`

## Documents

- `00-executive-summary.md` — architecture direction and product thesis.
- `01-normalization-and-scope.md` — terminology, API naming, v0/v0.5/v1 cuts, and spike plan.
- `02-system-architecture.md` — target component model, responsibilities, flows, and invariants.
- `03-daemon-runtime-lifecycle.md` — daemon-owned runtime lifecycle, replacement, subscriptions, broker binding, and lost-runtime semantics.
- `04-daemon-protocol-http-ws.md` — HTTP/WebSocket protocol, discovery, auth, runtime endpoints, leases, events, replay, and protocol cuts.
- `05-storage-and-graph-model.md` — app-owned storage, Pi JSONL transcript policy, SQLite schema sketch, graph model, indexing, privacy, and migration path.
- `06-opentui-solid-workbench.md` — reconnectable OpenTUI/Solid daemon client architecture, provider stack, normalized stores, component vocabulary, input/keymap model, attention projection, reconnect/replay UX, and UI spikes.
- `07-extension-ui-broker-and-attention.md` — daemon-side UI broker, structured UI requests, attention routing, safe defaults, persistence, protocol touchpoints, and v0.5 acceptance criteria.
- `08-v0-implementation-plan.md` — ordered v0/v0.5 implementation plan covering tooling, protocol/fake daemon, daemon shell, runtime registry, event fan-out, leases/input modes, OpenTUI vertical slice, persistence/reconnect, hardening, and brokered UI follow-up.
- `09-testing-and-spikes.md` — deterministic test strategy and required spikes for daemon runtimes, protocol/replay, storage, OpenTUI fake-daemon tests, input/focus, streaming scale, and renderer smoke coverage.
- `decision-log.md` — confirmed decisions.
- `review-log.md` — design-review notes to revisit before freezing the RFC.
- `open-questions.md` — user/product/technical questions still requiring decisions.
- `prompts/` — research handoff prompts used to generate the reports.
- `reports/` — source research reports.

## Current status

Normalization accepted. `02-system-architecture.md` through `09-testing-and-spikes.md` are substantive RFC drafts. The remaining work is review with the v0 implementation plan in hand, spike execution, and implementation follow-ups.
