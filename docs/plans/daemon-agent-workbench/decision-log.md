# Decision log

## Confirmed

1. Build toward a global Pi session daemon plus OpenTUI/Solid workbench.
2. All live sessions, including the main user chat, are daemon-owned.
3. The frontend is a reconnectable client/controller, not a runtime owner.
4. Use `runtimeId` for live control-plane identity; `sessionId/sessionFile` are transcript identities.
5. Use local HTTP + WebSocket with transport-agnostic JSON envelopes.
6. Enforce one controller lease per runtime; allow many observers.
7. Keep Pi JSONL canonical for v0 transcript content and Pi tree semantics.
8. Store daemon identity/lifecycle/links/projections/service objects in daemon SQLite.
9. Use graph-shaped daemon tables/events from the start to avoid a dead-end sidecar store.
10. Durable agent orchestration belongs daemon-side; session tools become thin adapters.
11. Context/artifact preparation records—captures, recipes, context bundles, preparations, artifacts, exports, and generation jobs—belong daemon/workbench-side, not inside one selected Pi session.
12. Curated extension bundles are acceptable; arbitrary third-party compatibility is not a v0 goal.
13. The old `opentui-pi-frontend` RFC is historical context and should be superseded, not patched.
14. v0 daemon crash semantics are honest loss of live runtime handles: persisted session files remain recoverable, and the UI marks prior runtimes `lost`.
15. Use loopback HTTP + WebSocket with an app-owned bearer token file as the v0 transport/auth baseline; Unix domain socket support can be a later hardening option.
16. The OpenTUI/Solid frontend should be redesigned as an OpenTUI-native daemon client, not a mechanical port of current Pi overlays.
17. Brokered extension UI is declarative and schema-validated; arbitrary daemon-provided Solid/OpenTUI components are not part of the daemon protocol.
18. v0.5 brokered UI request kinds are `notify`, `status`, `confirm`, and `select`; `input` and `editor` are v1/later unless a spike changes that decision.

## Normalization decisions

1. Standardize live runtime endpoints on `/v0/runtimes`, not `/v0/sessions`.
2. Reserve session APIs for transcript/session-file resources.
3. Split acceptance criteria into v0 core, v0.5 structured UI broker, and v1 service integrations.
4. Use “agent orchestration” as the product/domain term. Reserve “PAM” for references to the existing `packages/pam` implementation or research artifacts, not for future daemon surfaces.
5. Use “context/artifact preparation” as the product/domain term. Reserve “Prompt Workbench” for references to the existing `packages/prompt-workbench` implementation or research artifacts, not for future daemon surfaces.
6. Daemon discovery/control/state files belong under the workbench application's own data directory, not Pi's private `~/.pi` tree by default.
