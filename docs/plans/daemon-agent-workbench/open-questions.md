# Open questions

## Product / scope

1. Prototype location: new repo or this repo experimental packages? New repo remains preferred, but not final.
2. Which curated extension bundle(s) are required for first dogfood?
3. Should `abort-takeover` require extra confirmation every time?

## Protocol / daemon

1. Exact app-owned metadata/token file path and locking behavior? Use `WORKBENCH_HOME` placeholder for now; do not default to Pi's private `~/.pi` tree.
2. Event replay retention details after v0: ring buffer only, persisted event log, or snapshot-only fallback?
3. Should controller lease takeover be immediate, requested, or policy-gated per runtime/profile?

## Storage / identity

1. Which SQLite library and migration tooling should v0 use?
2. How aggressive should project alias auto-linking be?
3. Should path/git-root matches auto-link while remote/worktree matches create review candidates?
4. What transcript-derived summaries may be stored under default privacy policy?

## UI / frontend

1. Minimum terminal baseline for dogfooding?
2. Required v0 screen size support?
3. Exact submit/newline keybindings for OpenTUI/Solid textarea?
4. Exact v1 UX and ownership model for brokered `input`/`editor` requests?

## Agent orchestration / context-artifact preparation

1. Agent orchestration v1 scope: status-only jobs/runs panel, or actual daemon-backed orchestration launch from session tools?
2. If legacy compatibility is needed, should `pam_run` remain only as a compatibility adapter name while the daemon API uses neutral orchestration names?
3. Context/artifact preparation v1 scope: artifact panels only, or generation jobs too?
4. Should artifact generation use direct daemon model calls or scratch daemon-owned compiler sessions?
5. How should trusted local TS registries/workflows be isolated in a global daemon?
