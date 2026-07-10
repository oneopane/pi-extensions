# PAM scratchpads

PAM scratchpads are the preferred ad hoc orchestration surface for one-off multi-step work. They are explicit constrained TypeScript authoring syntax, not a new durable workflow object.

```ts
export default async function run(ctx) {
  await ctx.phase("Gather evidence");
  await ctx.defineAgent("doc-scout", {
    instructions: "You are a careful read-only documentation scout.",
    mode: "read",
  });
  const scout = await ctx.agent("doc-scout", { task: ctx.input.task }, { label: "scout" });
  const reviews = await ctx.parallel({
    api: () => ctx.agent("api-reviewer", { summary: scout.output?.summary }),
    docs: () => ctx.agent("docs-reviewer", { summary: scout.output?.summary }),
  }, { maxConcurrency: 2, mode: "settled" });
  await ctx.evidence({ summary: "Review refs", refs: ctx.evidenceRefs() });
  return { status: "succeeded", scout, reviews };
}
```

## Tool contract

Use `pam_scratchpad({ action: "preview" | "run" | "show", source?, sourcePath?, programRunId?, input?, name?, mode?, policy?, timeoutMs?, previewHash? })`.

- `preview` validates and extracts operations without executing source. Pass inline `source` or `sourcePath`; relative `sourcePath` values resolve from the PAM store cwd. Its text includes `sourceHash` and the matching `previewHash` hint.
- `run` revalidates inline `source` or `sourcePath`, checks literal agent IDs against the registry, optionally enforces `previewHash`, and then executes the default function under one external-terminal `ProgramRun`.
- `show` reads a scratchpad `programRunId` directly and renders the same workflow-like snapshot as live run updates. It hydrates from the durable result ref when available and falls back to `pam.observation.created` scratchpad metadata for older result refs.
- The result contract is `pam.scratchpad.v1` and includes `sourceHash`, `preview`, `programRunId`, bounded `finalOutputPreview`, `resultRef`/`finalOutputRefs`, `observationRefs`, `evidenceRefs`, `childInvocationRefs`, `inlineAgentRefs`, `phases`, `logs`, `issues`, and next-step hints. The durable result ref persists the same phase/log/child/inline-agent state used by `run` and `show`.

## Slash commands

- `/pam scratchpad preview --source-file scratch.ts [--mode read|verify|write] [--policy read-only]`
- `/pam scratchpad run --source-file scratch.ts [--input '{"task":"x"}'] [--mode read|verify|write] [--preview-hash <hash>] [--timeout-ms 60000]`
- `/pam scratchpad show <programRunId|programRun:<id>> [--max-bytes 4000]`
- `/pam sp ...` is the compact alias for the same command group.

`mode` is a scratchpad policy alias: `read` resolves to `read-only`, `verify` resolves to `verify`, and `write` resolves to `repo-edit`. An explicit `policy` still wins when both are provided.

Packaged scaffolds are available through `pam_registry_compact({ action: "install-starter-pack", packId: "scratchpads" })`. They install into `.pi/pam/scratchpads/` and can be run with `pam_scratchpad({ action: "preview", sourcePath: ".pi/pam/scratchpads/scout-synthesize.ts" })` or the matching slash command.

## Context API

- `ctx.input` is the tool input.
- `ctx.defineAgent(id, { instructions, policy?, mode?, model?, outputSchema? })` creates a scratchpad-local inline agent backed by a durable PAM agent record. Inline IDs are scoped by the scratchpad source hash and show up in `inlineAgentRefs`; instructions become the agent system prompt, not a loose workflow prompt string.
- `ctx.agent(agentId, input?, options?)` calls an existing PAM typed, composite, durable freeform, or previously defined inline target through `FlowRuntime.call`. The default policy is the tool-level `policy`/`mode` or `read-only`; inline defaults and call-level `options.policy`/`options.mode` are still enforced by PAM policy machinery. Passing a whole child result object into another child emits a warning; prefer `child.output` or `ctx.outputOnly(child)`.
- `ctx.agent({ id, instructions, policy?, mode?, model?, outputSchema? }, input?, options?)` is the one-shot form for creating and calling an inline agent in a single expression. `outputSchema` enables `pam_final_output` structured capture for that inline invocation.
- `ctx.parallel(recordOrArray, options?)` accepts `ctx.agent` builders or callback thunks. Builder records lower through `flow.parallel`; raw generic promises are intentionally out of scope.
- `ctx.pipeline(items, ...stages)` runs each item through stages sequentially and items concurrently with a small bound. Item failures become observations and `null` outputs instead of aborting the whole scratchpad.
- `ctx.phase`, `ctx.log`, and `ctx.evidence` lower to `pam.observation.created` events with `metadata.pamScratchpad.kind` and current phase metadata. Store summaries and refs only; raw output bodies must be artifacts/context/rawOutput refs. A new phase starts as `running`; starting the next phase marks the previous running phase `succeeded`; the current phase is marked with the scratchpad terminal status on completion.
- Terminal scratchpad statuses are `succeeded`, `failed`, `blocked`, `timeout`, `cancelled`, and `output_invalid`.
- Each child invocation records a best-effort `worktreeScope` snapshot when possible: dirty state before/after, introduced/cleared paths, and whether the VCS summary changed. It is accountability metadata, not ownership proof; parallel child edits and pre-existing/unrelated dirty paths can make attribution ambiguous.
- `ctx.evidenceRefs()` returns accumulated refs from evidence and child invocations.
- `ctx.outputOnly(value)` converts a child `ctx.agent` result, or an object/array containing child results, into just its `.output` payload for safer handoff.

## Boundaries and promotion path

Scratchpad scripts are authoring syntax only. Durable truth remains PAM `ProgramRun`/`NodeRun`, inline agent records, invocation, manifest, session, and observation events. Scratchpads do not modify `packages/workflows` and do not provide natural-language compilation. Inline agents are PAM-backed scratchpad-local capabilities; they are not global starter roles or workflow-package anonymous subagents.

The dedicated `verify` policy currently allows `bash` plus read-oriented repository tools and denies `edit`/`write`; shell writes are blocked by PAM's path/write heuristics for common redirection and file commands. This is not a sandbox and will not catch every possible write hidden inside arbitrary interpreters or tools. Use it for validation/check agents, not as a hard security boundary.

Promote repeated scratchpad logic into typed composite agents, trusted programs, or future Flow IR once the orchestration contract becomes reusable.
