# PAM programs

PAM **programs** are first-class durable orchestration artifacts. They produce `ProgramRun` and `NodeRun` projections; PAM does not introduce a separate workflow object.

For one-off multi-agent scratch work, prefer `pam_scratchpad` with explicit constrained TypeScript. Scratchpads run under one durable ProgramRun and call existing PAM targets via `ctx.agent`; they are not reusable program definitions. Use `pam_flow` when natural-language compilation, generated TypeScript preview/run, or draft composite promotion is desired. Natural-language flow specs require a configured compiler adapter and should be previewed before any run; direct natural runs require explicit ephemeral approval or a matching preview hash. See `docs/scratchpads.md` and `docs/typescript-workflow-compiler.md`. Durable reusable workflows are saved as draft composite-agent revisions and approved through the normal revision lifecycle.

## Discover

```text
/pam registry programs
/pam registry show program <id>
/pam browse program
/pam open program:<id>
```

Programs are discovered from built-ins plus:

```text
.pi/pam/programs/*.ts
.pi/pam/programs/*.flow.json
.pi/pam/programs/*.flow.yaml
.pi/pam/programs/*.flow.yml
~/.pi/agent/pam/programs/*
```

Flow IR is the safer declarative path. Trusted TypeScript is explicit trusted-local code execution. Trusted TypeScript programs receive `ctx.flow`, a program-bound `FlowRuntime` that records child `NodeRun`s in the same `ProgramRun` without emitting duplicate terminal events.

## Run

```text
/pam run program std.ralph.loop
/pam run program --path .pi/pam/programs/simple.flow.json
/pam run program --path .pi/pam/programs/review-loop.ts
```

TypeScript programs require an interactive trust confirmation showing path, hash, trust origin, and runtime. Loading a TypeScript program is equivalent to running local project code.

## Trusted TypeScript pamLoop example

```ts
import { defineProgram, pamLoop, z } from "../src/sdk";

export default defineProgram({
  id: "project.review-loop",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  async run(ctx) {
    const loop = await pamLoop({
      flow: ctx.flow,
      input: ctx.input,
      maxIterations: 2,
      initialState: () => ({ iteration: 0, summaries: [] as string[] }),
      next: ({ state }) => ({ kind: "item", item: state.iteration }),
      map: ({ input, item }) => ({ task: input.task, iteration: item }),
      run: ({ programInput }) => ({ status: "succeeded", output: { summary: `Reviewed ${programInput.task}` } }),
      reduce: ({ state, result }) => ({
        state: { iteration: state.iteration + 1, summaries: [...state.summaries, result.output!.summary] },
        done: true
      }),
      finalize: ({ state }) => ({ summary: state.summaries.at(-1) ?? "No review" })
    });
    return loop.output;
  }
});
```

`pamLoop(...)` is a trusted TypeScript callback API: reducers and `run` callbacks execute as local code. Use Flow IR or constrained generated TypeScript previews for model-authored workflows.

## Inspect and monitor

```text
/pam inspect programRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam monitor programRun:<id>
```

`ProgramRun`/`NodeRun` projections remain the source of truth. Normal Pi session bindings remain the conversation substrate for agent calls inside programs.

## Resume conversation

```text
/pam resume invocation:<id> <message>
/pam resume agentSessionBinding:<id> <message>
/pam resume programRun:<id> <message>
```

Resume resolves a stored normal Pi session when safe. Active steering remains deferred.
