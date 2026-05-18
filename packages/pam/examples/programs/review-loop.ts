import { defineProgram, z } from "../../src/sdk";

export default defineProgram({
  id: "example.review-loop",
  description: "Trusted-local TypeScript program example.",
  input: z.object({
    task: z.string(),
    maxIterations: z.optional(z.integer())
  }),
  output: z.object({
    status: z.string(),
    summary: z.string()
  }),
  async run(ctx) {
    return {
      status: "succeeded",
      summary: `Reviewed ${ctx.input.task} for ${ctx.input.maxIterations ?? 1} iteration(s).`
    };
  }
});
