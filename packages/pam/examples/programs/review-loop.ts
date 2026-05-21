import { defineProgram, pamLoop, z } from "../../src/sdk";

export default defineProgram({
  id: "example.review-loop",
  description: "Trusted-local TypeScript program example using ctx.flow and pamLoop.",
  input: z.object({
    task: z.string(),
    maxIterations: z.optional(z.integer())
  }),
  output: z.object({
    status: z.string(),
    summary: z.string(),
    iterations: z.number()
  }),
  async run(ctx) {
    const loop = await pamLoop({
      flow: ctx.flow,
      input: { task: ctx.input.task },
      maxIterations: ctx.input.maxIterations ?? 2,
      checkpoint: "each-iteration",
      observation: "summary",
      initialState: () => ({ iteration: 0, summaries: [] as string[] }),
      next: ({ state }) => ({ kind: "item", item: state.iteration, itemId: `review-${state.iteration}`, summary: `Review pass ${state.iteration}` }),
      map: ({ input, item }) => ({ task: input.task, iteration: item }),
      run: ({ programInput }) => ({ status: "succeeded", output: { summary: `Reviewed ${programInput.task} at pass ${programInput.iteration}` } }),
      reduce: ({ state, result }) => ({
        state: { iteration: state.iteration + 1, summaries: [...state.summaries, result.output!.summary] },
        summary: result.output!.summary,
        done: state.iteration + 1 >= (ctx.input.maxIterations ?? 2)
      }),
      finalize: ({ state }) => ({
        status: "succeeded",
        summary: state.summaries.at(-1) ?? `No review iterations for ${ctx.input.task}.`,
        iterations: state.iteration
      })
    });

    return loop.output;
  }
});
