# Decision log

## D1 — Put the API in `packages/shared/src/prompt/context/`

Status: recommended.

Reason: the functionality is prompt-context materialization, not extension orchestration. This location keeps it near existing prompt artifacts, fragments, materializer, hashes, and manifests.

## D2 — Keep shared headless

Status: required.

Reason: `AGENTS.md` and `packages/shared/AGENTS.md` require no command/tool registration, generic APIs, and no Pi runtime side effects.

## D3 — Use `prompt.contextBundle.v1`

Status: recommended.

Reason: matches existing prompt schema naming style while distinguishing bundles from Prompt Workbench's local `prompt-workbench.contextBundle.v1`.

## D4 — Export through both barrel and subpath

Status: recommended.

Reason: `@oneopane/shared/prompt` keeps existing prompt API ergonomics; `@oneopane/shared/prompt/context` gives SDK callers a focused import.

## D5 — Do not add a new fragment kind in v1

Status: recommended.

Reason: `PromptArtifactRefType` already includes `context`, and `PromptArtifactFragment` already supports content/metadata with resolver services. Avoid materializer churn until proven necessary.

## D6 — Default per-task evidence to custom/user-message context

Status: recommended.

Reason: exact research excerpts are task-local evidence, not startup/project instructions. Pi docs show `pi.sendMessage()`, `pi.sendUserMessage()`, and custom messages as appropriate context mechanisms.

## D7 — Keep `agentsFilesOverride` as optional adapter only

Status: recommended.

Reason: documented context files are startup context; useful for intentional persistent/project context but not the default for research evidence.

## D8 — Treat rendered source content as untrusted evidence

Status: required for safety.

Reason: file excerpts can contain prompt injection or instructions from arbitrary code/comments/docs. Renderers must mark semantics as evidence-not-instruction.
