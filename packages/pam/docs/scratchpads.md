# PAM scratchpads

PAM scratchpads are the preferred ad hoc orchestration surface for one-off multi-step work. They are explicit constrained TypeScript authoring syntax, not a new durable workflow object.

```ts
export default async function run(ctx) {
  await ctx.phase("Gather evidence");
  await ctx.defineAgent("doc-scout", {
    instructions: "You are a careful read-only documentation scout.",
    policy: "read-only",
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

Use `pam_scratchpad({ action: "preview" | "run", source, input?, name?, policy?, timeoutMs?, previewHash? })`.

- `preview` validates and extracts operations without executing source.
- `run` revalidates, checks literal agent IDs against the registry, optionally enforces `previewHash`, and then executes the default function under one external-terminal `ProgramRun`.
- The result contract is `pam.scratchpad.v1` and includes `sourceHash`, `preview`, `programRunId`, `observationRefs`, `evidenceRefs`, `childInvocationRefs`, `inlineAgentRefs`, `phases`, and `logs`.

## Context API

- `ctx.input` is the tool input.
- `ctx.defineAgent(id, { instructions, policy?, model?, outputSchema? })` creates a scratchpad-local inline agent backed by a durable PAM agent record. Inline IDs are scoped by the scratchpad source hash and show up in `inlineAgentRefs`; instructions become the agent system prompt, not a loose workflow prompt string.
- `ctx.agent(agentId, input?, options?)` calls an existing PAM typed, composite, durable freeform, or previously defined inline target through `FlowRuntime.call`. The default policy is the tool-level `policy` or `read-only`; inline defaults and call-level `options.policy` are still enforced by PAM policy machinery.
- `ctx.agent({ id, instructions, policy?, model?, outputSchema? }, input?, options?)` is the one-shot form for creating and calling an inline agent in a single expression. `outputSchema` enables `pam_final_output` structured capture for that inline invocation.
- `ctx.parallel(recordOrArray, options?)` accepts `ctx.agent` builders or callback thunks. Builder records lower through `flow.parallel`; raw generic promises are intentionally out of scope.
- `ctx.pipeline(items, ...stages)` runs each item through stages sequentially and items concurrently with a small bound. Item failures become observations and `null` outputs instead of aborting the whole scratchpad.
- `ctx.phase`, `ctx.log`, and `ctx.evidence` lower to `pam.observation.created` events with `metadata.pamScratchpad.kind` and current phase metadata. Store summaries and refs only; raw output bodies must be artifacts/context/rawOutput refs.
- `ctx.evidenceRefs()` returns accumulated refs from evidence and child invocations.

## Boundaries and promotion path

Scratchpad scripts are authoring syntax only. Durable truth remains PAM `ProgramRun`/`NodeRun`, inline agent records, invocation, manifest, session, and observation events. Scratchpads do not modify `packages/workflows` and do not provide natural-language compilation. Inline agents are PAM-backed scratchpad-local capabilities; they are not global starter roles or workflow-package anonymous subagents.

Promote repeated scratchpad logic into typed composite agents, trusted programs, or future Flow IR once the orchestration contract becomes reusable.
