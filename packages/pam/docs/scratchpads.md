# PAM scratchpads

PAM scratchpads are the preferred ad hoc orchestration surface for one-off multi-step work. They are explicit constrained TypeScript authoring syntax, not a new durable workflow object.

```ts
export default async function run(ctx) {
  await ctx.phase("Gather evidence");
  const scout = await ctx.agent("repo-summarizer", { task: ctx.input.task }, { label: "scout" });
  const reviews = await ctx.parallel({
    api: () => ctx.agent("api-reviewer", { summary: scout.output?.summary }),
    docs: () => ctx.agent("docs-reviewer", { summary: scout.output?.summary }),
  }, { maxConcurrency: 2, mode: "settled" });
  await ctx.evidence({ summary: "Review refs", refs: ctx.evidenceRefs() });
  return { status: "succeeded", scout, reviews };
}
```

## Tool contract

Use `pam_scratchpad({ action: "preview" | "run", source, input?, name?, policy?, timeoutMs?, previewHash? })`.

- `preview` validates and extracts operations without executing source.
- `run` revalidates, checks literal agent IDs against the registry, optionally enforces `previewHash`, and then executes the default function under one external-terminal `ProgramRun`.
- The result contract is `pam.scratchpad.v1` and includes `sourceHash`, `preview`, `programRunId`, `observationRefs`, `evidenceRefs`, `childInvocationRefs`, `phases`, and `logs`.

## Context API

- `ctx.input` is the tool input.
- `ctx.agent(agentId, input?, options?)` calls an existing PAM typed, composite, or durable freeform target through `FlowRuntime.call`. The default policy is the tool-level `policy` or `read-only`; call-level `options.policy` overrides it and is still enforced by PAM policy machinery.
- `ctx.parallel(recordOrArray, options?)` accepts `ctx.agent` builders or callback thunks. Builder records lower through `flow.parallel`; raw generic promises are intentionally out of scope.
- `ctx.pipeline(items, ...stages)` runs each item through stages sequentially and items concurrently with a small bound. Item failures become observations and `null` outputs instead of aborting the whole scratchpad.
- `ctx.phase`, `ctx.log`, and `ctx.evidence` lower to `pam.observation.created` events with `metadata.pamScratchpad.kind` and current phase metadata. Store summaries and refs only; raw output bodies must be artifacts/context/rawOutput refs.
- `ctx.evidenceRefs()` returns accumulated refs from evidence and child invocations.

## Boundaries and promotion path

Scratchpad scripts are authoring syntax only. Durable truth remains PAM `ProgramRun`/`NodeRun`, invocation, manifest, session, and observation events. Scratchpads do not modify `packages/workflows`, do not provide natural-language compilation, and do not create anonymous inline synthetic agents.

Promote repeated scratchpad logic into typed composite agents, trusted programs, or future Flow IR once the orchestration contract becomes reusable.
