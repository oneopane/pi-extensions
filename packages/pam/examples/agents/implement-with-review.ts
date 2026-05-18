import { defineCompositeAgent, z } from "../../src/sdk";

export default defineCompositeAgent({
  id: "implement-with-review",
  description: "Runs implementation and review as a first-class composite agent.",
  input: z.object({ task: z.string() }),
  output: z.object({ approved: z.boolean(), summary: z.string(), iterations: z.number() }),
  defaults: { policy: "no-tools" },
  async run(ctx: any) {
    const loop = await ctx.flow.loop({
      maxIterations: 2,
      body: ({ previous }) => ctx.flow.chain()
        .step("implementation", () => ctx.flow.call("implementer", {
          task: ctx.input.task,
          previousReview: previous?.steps?.review?.output,
        }))
        .step("review", s => ctx.flow.call("reviewer", {
          task: ctx.input.task,
          implementation: s.implementation.output,
        }))
        .run(),
      until: r => r.steps.review.output?.approved === true,
    });
    return {
      approved: loop.status === "succeeded",
      summary: loop.last?.steps?.review?.output?.summary ?? "Review did not complete.",
      iterations: loop.iterations,
    };
  },
});
